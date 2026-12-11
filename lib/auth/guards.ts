import { cache } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { getActiveWorkspaceId } from '@/lib/supabase/workspace'
import type { Database } from '@/types/supabase'

/**
 * Quem está agindo, em qual workspace e com qual papel.
 *
 * Regra de papéis do produto:
 *   Admin  → tudo no workspace.
 *   Membro → os próprios leads e negócios (e o que pende deles).
 * O banco aplica a mesma regra por RLS; estas guardas existem para responder
 * com uma mensagem clara antes de tentar a operação.
 */
export type SessionContext = {
  /** Cliente com a sessão do usuário (respeita RLS). */
  supabase: SupabaseClient<Database>
  userId: string
  email: string
  workspaceId: string
  role: 'admin' | 'member'
  isAdmin: boolean
}

export type Guard = { ok: true; ctx: SessionContext } | { ok: false; error: string }

export const NOT_AUTHENTICATED = 'Sua sessão expirou. Entre novamente.'
export const NO_WORKSPACE = 'Nenhum workspace encontrado para a sua conta.'
export const ADMIN_ONLY = 'Apenas administradores podem fazer isso.'

/** Contexto da sessão, resolvido uma vez por requisição. Devolve { error } sem sessão ou sem workspace. */
export const getSessionContext = cache(async (): Promise<SessionContext | { error: string }> => {
  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  const claims = claimsData?.claims
  const userId = typeof claims?.sub === 'string' ? claims.sub : null
  if (!userId) return { error: NOT_AUTHENTICATED }

  let workspaceId: string
  try {
    workspaceId = await getActiveWorkspaceId()
  } catch {
    return { error: NO_WORKSPACE }
  }

  // getActiveWorkspaceId já validou o vínculo; aqui só lemos o papel.
  const service = createServiceClient()
  const { data: member } = await service
    .from('workspace_members')
    .select('role')
    .eq('workspace_id', workspaceId)
    .eq('user_id', userId)
    .maybeSingle()

  if (!member) return { error: NO_WORKSPACE }

  const role = member.role === 'admin' ? 'admin' : 'member'
  return {
    supabase,
    userId,
    email: typeof claims?.email === 'string' ? claims.email : '',
    workspaceId,
    role,
    isAdmin: role === 'admin',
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

/** O usuário é admin do workspace informado? (para rotas que recebem o id) */
export async function isWorkspaceAdmin(workspaceId: string, userId: string): Promise<boolean> {
  const service = createServiceClient()
  const { data } = await service
    .from('workspace_members')
    .select('role')
    .eq('workspace_id', workspaceId)
    .eq('user_id', userId)
    .maybeSingle()
  return data?.role === 'admin'
}

/** O usuário é membro (qualquer papel) do workspace informado? */
export async function isWorkspaceMember(workspaceId: string, userId: string): Promise<boolean> {
  const service = createServiceClient()
  const { count } = await service
    .from('workspace_members')
    .select('*', { count: 'exact', head: true })
    .eq('workspace_id', workspaceId)
    .eq('user_id', userId)
  return (count ?? 0) > 0
}
