import { cache } from 'react'
import { cookies } from 'next/headers'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createServiceClient } from '@/lib/supabase/service'
import { loadPlatformAccess, MASTER_ENTRY_COOKIE, type PlatformAccess } from './rules'
import type { Database } from '@/types/supabase'

export type { PlatformAccess }

/** Acesso mestre do usuário. Memoizado por requisição; erro no banco = sem acesso mestre. */
export const getPlatformAccess: (userId: string) => Promise<PlatformAccess> = cache(async (userId: string) =>
  loadPlatformAccess(createServiceClient(), userId, (await cookies()).get(MASTER_ENTRY_COOKIE)?.value ?? null)
)

/**
 * Login mestre dentro da conta de um cliente: fecha a entrada antes de encerrar
 * a sessão (sair, trocar a senha, entrar com outra conta). Sem isso o registro
 * diria "ainda dentro" por até 12 horas e o próximo login cairia na conta desse
 * cliente. Precisa da sessão ainda aberta (quem fecha é o banco, pelo usuário
 * logado). Entrada aberta em outro aparelho continua aberta. Uma falha aqui nunca impede a pessoa de sair.
 */
export async function closeMasterEntry(supabase: SupabaseClient<Database>): Promise<void> {
  try {
    const { data } = await supabase.auth.getClaims()
    const userId = data?.claims?.sub
    if (!userId || !(await getPlatformAccess(userId)).activeWorkspaceId) return
    const { error } = await supabase.rpc('platform_exit')
    if (error) console.error('[auth] platform_exit', error.code)
  } catch (error) {
    console.error('[auth] platform_exit', error instanceof Error ? error.message : error)
  }
}

/**
 * Nome de quem já entrou nesta conta pelo login mestre, para os relatórios não
 * mostrarem "Ex-membro" no que ele fez. Quem chama já conferiu o workspace.
 * Sem o nome o relatório continua valendo: falha aqui vira lista vazia.
 */
export async function loadMasterNames(workspaceId: string): Promise<{ id: string; name: string }[]> {
  const service = createServiceClient()
  const { data: entries } = await service
    .from('platform_access_sessions')
    .select('admin_id')
    .eq('workspace_id', workspaceId)
    .not('admin_id', 'is', null)
  const ids = Array.from(new Set((entries ?? []).flatMap((e) => (e.admin_id ? [e.admin_id] : []))))
  if (ids.length === 0) return []
  const { data: profiles } = await service.from('profiles').select('id, full_name').in('id', ids)
  return (profiles ?? []).flatMap((p) => (p.full_name?.trim() ? [{ id: p.id, name: p.full_name.trim() }] : []))
}

/** Nome do login mestre para os scripts ([SEU NOME]): ele não está na equipe da conta. */
export async function loadMasterName(workspaceId: string, userId: string): Promise<string | null> {
  return (await loadMasterNames(workspaceId)).find((m) => m.id === userId)?.name ?? null
}
