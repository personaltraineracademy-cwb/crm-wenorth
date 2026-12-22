import { cache } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { resolveActiveWorkspace, ScreenOfAnotherWorkspaceError } from '@/lib/supabase/workspace'
import { getPlatformAccess } from '@/lib/platform/access'
import { pickDefaultOwner } from '@/lib/platform/rules'
import type { Database } from '@/types/supabase'

/**
 * Quem está agindo, em qual workspace e com qual papel.
 *
 * Regra de papéis do produto:
 *   Admin  → tudo no workspace.
 *   Membro → os próprios leads e negócios (e o que pende deles).
 * O banco aplica a mesma regra por RLS; estas guardas existem para responder
 * com uma mensagem clara antes de tentar a operação.
 *
 * Login mestre (equipe do CRM dentro da conta de um cliente): age como Admin,
 * mas não faz parte da equipe da conta. Por isso `userId` serve para autoria
 * (quem escreveu, quem mudou) e `defaultOwnerId` para responsável.
 */
export type SessionContext = {
  /** Cliente com a sessão do usuário (respeita RLS). */
  supabase: SupabaseClient<Database>
  userId: string
  email: string
  workspaceId: string
  role: 'admin' | 'member'
  isAdmin: boolean
  /** Está nesta conta pelo login mestre (e não como parte da equipe). */
  isPlatformAdmin: boolean
  /** Responsável padrão do que for criado: o próprio usuário; no login mestre, o dono da conta. */
  defaultOwnerId: string
}

export type Guard = { ok: true; ctx: SessionContext } | { ok: false; error: string }

export const NOT_AUTHENTICATED = 'Sua sessão expirou. Entre novamente.'
export const NO_WORKSPACE = 'Nenhum workspace encontrado para a sua conta.'
export const ADMIN_ONLY = 'Apenas administradores podem fazer isso.'
/** Login mestre fora de qualquer conta (a entrada venceu ou foi encerrada em outra aba). */
export const MASTER_ENTRY_CLOSED =
  'Seu acesso a esta conta terminou. Volte ao painel mestre e entre de novo.'

/** A conta foi trocada em outra aba e esta tela ainda é da anterior: nada pode ser gravado. */
export const SCREEN_OUTDATED =
  'Você trocou de conta em outra aba e esta tela é da anterior. Nada foi salvo: atualize a página.'

/** Dono da conta (se for da equipe) ou, na falta dele, o admin mais antigo. */
async function accountOwnerId(workspaceId: string, fallbackUserId: string): Promise<string> {
  const service = createServiceClient()
  const [{ data: workspace }, { data: members }] = await Promise.all([
    service.from('workspaces').select('owner_id').eq('id', workspaceId).maybeSingle(),
    service.from('workspace_members').select('user_id, role, joined_at').eq('workspace_id', workspaceId),
  ])
  const ownerId = workspace?.owner_id ?? null
  // Conta sem nenhum admin na equipe: fica o dono, e o banco responde se não aceitar.
  return pickDefaultOwner(ownerId, members ?? []) ?? ownerId ?? fallbackUserId
}

/**
 * Responsável padrão para o que o usuário criar neste workspace (para rotas que
 * recebem o id; nas ações use `ctx.defaultOwnerId`). Quem é da equipe responde
 * por si; pelo login mestre é o dono da conta, porque o banco só aceita como
 * responsável quem faz parte da equipe.
 */
export async function getDefaultOwnerId(workspaceId: string, userId: string): Promise<string> {
  return (await hasMasterEntry(workspaceId, userId)) ? accountOwnerId(workspaceId, userId) : userId
}

/** Contexto da sessão, resolvido uma vez por requisição. Devolve { error } sem sessão ou sem workspace. */
export const getSessionContext = cache(async (): Promise<SessionContext | { error: string }> => {
  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  const claims = claimsData?.claims
  const userId = typeof claims?.sub === 'string' ? claims.sub : null
  if (!userId) return { error: NOT_AUTHENTICATED }

  let active: Awaited<ReturnType<typeof resolveActiveWorkspace>>
  try {
    active = await resolveActiveWorkspace()
  } catch (error) {
    if (error instanceof ScreenOfAnotherWorkspaceError) return { error: SCREEN_OUTDATED }
    const access = await getPlatformAccess(userId)
    return { error: access.isPlatformAdmin ? MASTER_ENTRY_CLOSED : NO_WORKSPACE }
  }
  const { workspaceId, platform } = active

  const email = typeof claims?.email === 'string' ? claims.email : ''

  if (platform.activeWorkspaceId === workspaceId) {
    return {
      supabase,
      userId,
      email,
      workspaceId,
      role: 'admin',
      isAdmin: true,
      isPlatformAdmin: true,
      defaultOwnerId: await accountOwnerId(workspaceId, userId),
    }
  }

  // O vínculo já foi conferido acima; aqui só lemos o papel.
  const service = createServiceClient()
  const { data: member } = await service
    .from('workspace_members')
    .select('role')
    .eq('workspace_id', workspaceId)
    .eq('user_id', userId)
    .maybeSingle()

  if (!member) return { error: platform.isPlatformAdmin ? MASTER_ENTRY_CLOSED : NO_WORKSPACE }

  const role = member.role === 'admin' ? 'admin' : 'member'
  return {
    supabase,
    userId,
    email,
    workspaceId,
    role,
    isAdmin: role === 'admin',
    isPlatformAdmin: false,
    defaultOwnerId: userId,
  }
})

/** Exige usuário logado com workspace ativo. */
export async function requireMember(): Promise<Guard> {
  const ctx = await getSessionContext()
  if ('error' in ctx) return { ok: false, error: ctx.error }
  return { ok: true, ctx }
}

/** Exige que o usuário seja admin do workspace ativo. */
export async function requireAdmin(message: string = ADMIN_ONLY): Promise<Guard> {
  const ctx = await getSessionContext()
  if ('error' in ctx) return { ok: false, error: ctx.error }
  if (!ctx.isAdmin) return { ok: false, error: message }
  return { ok: true, ctx }
}

/** A entrada mestre do usuário está aberta nesta conta? */
async function hasMasterEntry(workspaceId: string, userId: string): Promise<boolean> {
  return (await getPlatformAccess(userId)).activeWorkspaceId === workspaceId
}

/** O usuário é admin do workspace informado, ou está nele pelo login mestre? (para rotas que recebem o id) */
export async function isWorkspaceAdmin(workspaceId: string, userId: string): Promise<boolean> {
  const service = createServiceClient()
  const { data } = await service
    .from('workspace_members')
    .select('role')
    .eq('workspace_id', workspaceId)
    .eq('user_id', userId)
    .maybeSingle()
  return data?.role === 'admin' || (await hasMasterEntry(workspaceId, userId))
}

/** O usuário é membro (qualquer papel) do workspace informado, ou está nele pelo login mestre? */
export async function isWorkspaceMember(workspaceId: string, userId: string): Promise<boolean> {
  const service = createServiceClient()
  const { count } = await service
    .from('workspace_members')
    .select('*', { count: 'exact', head: true })
    .eq('workspace_id', workspaceId)
    .eq('user_id', userId)
  return (count ?? 0) > 0 || (await hasMasterEntry(workspaceId, userId))
}
