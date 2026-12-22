'use server'

import { redirect } from 'next/navigation'
import { cookies } from 'next/headers'
import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { ACTIVE_WORKSPACE_COOKIE, ACTIVE_WORKSPACE_MAX_AGE } from '@/lib/supabase/workspace'
import { HAS_WORKSPACE_COOKIE, HAS_WORKSPACE_MAX_AGE } from '@/lib/supabase/middleware'
import { getPlatformAccess } from '@/lib/platform/access'
import { toUserMessage } from '@/lib/utils/errors'
import { workspaceNameSchema } from '@/app/auth/rules'

const CREATE_ERROR = 'Não foi possível criar o workspace. Tente de novo.'

/** Funil com que todo workspace nasce (contrato "Criar workspace"). */
const DEFAULT_PIPELINE_NAME = 'Funil Principal'
const DEFAULT_STAGES: { name: string; color: string; status_kind: 'open' | 'won' | 'lost' }[] = [
  { name: 'Novo Lead', color: 'blue', status_kind: 'open' },
  { name: 'Contato Realizado', color: 'cyan', status_kind: 'open' },
  { name: 'Proposta Enviada', color: 'amber', status_kind: 'open' },
  { name: 'Negociação', color: 'orange', status_kind: 'open' },
  { name: 'Ganho', color: 'emerald', status_kind: 'won' },
  { name: 'Perdido', color: 'rose', status_kind: 'lost' },
]

function toSlug(name: string): string {
  const slug = name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 40)
  return slug || 'workspace'
}

/**
 * Cria o workspace, o vínculo de Admin do criador e o funil padrão.
 * Tudo com service role (workspace_members só aceita inserção por service role).
 * Se qualquer etapa falhar, o workspace é apagado (o resto vai em cascata).
 * Devolve a mensagem de erro, ou redireciona para o dashboard em caso de sucesso.
 */
export async function createWorkspace(name: string): Promise<string | null> {
  const parsed = workspaceNameSchema.safeParse(typeof name === 'string' ? name : '')
  if (!parsed.success) return parsed.error.issues[0]?.message ?? 'Nome inválido.'
  const workspaceName = parsed.data

  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return 'Sua sessão expirou. Entre novamente.'

  // O login mestre só entra nas contas dos clientes; não tem empresa própria.
  if ((await getPlatformAccess(user.id)).isPlatformAdmin) {
    return 'O login mestre não cria workspace. Para isso, use um login comum.'
  }

  const service = createServiceClient()
  const slug = `${toSlug(workspaceName)}-${Math.random().toString(36).slice(2, 7)}`

  const { data: workspace, error: wsError } = await service
    .from('workspaces')
    .insert({ name: workspaceName, slug, owner_id: user.id, plan: 'free' })
    .select('id')
    .single()

  if (wsError || !workspace) {
    console.error('[createWorkspace] workspace', wsError?.code)
    return toUserMessage(wsError, CREATE_ERROR)
  }

  async function rollback(step: string, error: { code?: string | null; message?: string | null } | null) {
    console.error(`[createWorkspace] ${step}`, error?.code)
    const { error: delError } = await service.from('workspaces').delete().eq('id', workspace!.id)
    if (delError) console.error('[createWorkspace] rollback falhou', delError.code)
    return toUserMessage(error, CREATE_ERROR)
  }

  const { error: memberError } = await service
    .from('workspace_members')
    .insert({ workspace_id: workspace.id, user_id: user.id, role: 'admin' })
  if (memberError) return rollback('membro', memberError)

  const { data: pipeline, error: pipelineError } = await service
    .from('pipelines')
    .insert({ workspace_id: workspace.id, name: DEFAULT_PIPELINE_NAME })
    .select('id')
    .single()
  if (pipelineError || !pipeline) return rollback('funil', pipelineError)

  const { error: stagesError } = await service.from('pipeline_stages').insert(
    DEFAULT_STAGES.map((stage, index) => ({
      pipeline_id: pipeline.id,
      name: stage.name,
      color: stage.color,
      status_kind: stage.status_kind,
      order_index: index,
    }))
  )
  if (stagesError) return rollback('etapas', stagesError)

  const cookieStore = await cookies()
  cookieStore.set(ACTIVE_WORKSPACE_COOKIE, workspace.id, {
    maxAge: ACTIVE_WORKSPACE_MAX_AGE,
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
  })
  // Atalho para o middleware (não é autorização): guarda o id do usuário.
  cookieStore.set(HAS_WORKSPACE_COOKIE, user.id, {
    maxAge: HAS_WORKSPACE_MAX_AGE,
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
  })

  revalidatePath('/', 'layout')
  redirect('/dashboard')
}
