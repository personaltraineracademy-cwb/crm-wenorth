import { createServiceClient } from '@/lib/supabase/service'
import { getActiveWorkspaceId } from '@/lib/supabase/workspace'

/**
 * Limites do plano Free.
 *
 * A trava de verdade fica no banco (migração 20261208000003): os gatilhos
 * recusam o lead nº 51 e a 3ª pessoa em qualquer caminho (tela, API,
 * importação, webhook). Estas funções existem para avisar ANTES de tentar e
 * para traduzir o erro do banco numa mensagem clara.
 *
 * A contagem usa service role de propósito: um Membro só enxerga os próprios
 * leads por RLS, e o limite é do workspace inteiro.
 */
export const FREE_LEAD_LIMIT = 50
export const FREE_MEMBER_LIMIT = 2

/** Códigos de erro devolvidos pelos gatilhos do banco. */
export const PLAN_LIMIT_ERROR = {
  leads: 'PF001',
  members: 'PF002',
} as const

export const LEAD_LIMIT_MESSAGE =
  `Limite de ${FREE_LEAD_LIMIT} leads do plano Free atingido. Faça upgrade para o Pro para adicionar mais.`
export const MEMBER_LIMIT_MESSAGE =
  `O plano Free permite até ${FREE_MEMBER_LIMIT} pessoas (contando convites pendentes). Faça upgrade para o Pro para convidar mais.`

export type Quota = {
  plan: 'free' | 'pro'
  used: number
  /** null = sem limite (Pro). */
  limit: number | null
  /** null = sem limite (Pro). Nunca negativo. */
  remaining: number | null
}

async function resolveWorkspaceId(workspaceId?: string): Promise<string> {
  return workspaceId ?? (await getActiveWorkspaceId())
}

async function getPlan(workspaceId: string): Promise<'free' | 'pro'> {
  const service = createServiceClient()
  const { data } = await service.from('workspaces').select('plan').eq('id', workspaceId).maybeSingle()
  return data?.plan === 'pro' ? 'pro' : 'free'
}

/** Quantos leads o workspace tem e quantos ainda cabem. */
export async function getLeadQuota(workspaceId?: string): Promise<Quota> {
  const id = await resolveWorkspaceId(workspaceId)
  const service = createServiceClient()

  const [plan, { count }] = await Promise.all([
    getPlan(id),
    service.from('leads').select('*', { count: 'exact', head: true }).eq('workspace_id', id),
  ])

  const used = count ?? 0
  if (plan === 'pro') return { plan, used, limit: null, remaining: null }
  return { plan, used, limit: FREE_LEAD_LIMIT, remaining: Math.max(0, FREE_LEAD_LIMIT - used) }
}

/** Quantas pessoas (membros + convites pendentes) o workspace tem e quantas ainda cabem. */
export async function getMemberQuota(workspaceId?: string): Promise<Quota> {
  const id = await resolveWorkspaceId(workspaceId)
  const service = createServiceClient()

  const [plan, { count: memberCount }, { count: inviteCount }] = await Promise.all([
    getPlan(id),
    service.from('workspace_members').select('*', { count: 'exact', head: true }).eq('workspace_id', id),
    service
      .from('workspace_invites')
      .select('*', { count: 'exact', head: true })
      .eq('workspace_id', id)
      .is('accepted_at', null)
      .gt('expires_at', new Date().toISOString()),
  ])

  const used = (memberCount ?? 0) + (inviteCount ?? 0)
  if (plan === 'pro') return { plan, used, limit: null, remaining: null }
  return { plan, used, limit: FREE_MEMBER_LIMIT, remaining: Math.max(0, FREE_MEMBER_LIMIT - used) }
}

/** Cabe mais um lead? Sem argumento, usa o workspace ativo do usuário logado. */
export async function canAddLead(workspaceId?: string): Promise<boolean> {
  const quota = await getLeadQuota(workspaceId)
  return quota.remaining === null || quota.remaining > 0
}

/** Cabe mais uma pessoa? Sem argumento, usa o workspace ativo do usuário logado. */
export async function canAddMember(workspaceId?: string): Promise<boolean> {
  const quota = await getMemberQuota(workspaceId)
  return quota.remaining === null || quota.remaining > 0
}

type DbError = { code?: string | null; message?: string | null } | null | undefined

/** Diz se o erro do banco é de limite do plano, e de qual. */
export function getPlanLimitKind(error: DbError): 'leads' | 'members' | null {
  if (!error) return null
  if (error.code === PLAN_LIMIT_ERROR.leads) return 'leads'
  if (error.code === PLAN_LIMIT_ERROR.members) return 'members'
  return null
}

/** Mensagem pronta para o usuário quando o erro é de limite do plano; senão null. */
export function getPlanLimitMessage(error: DbError): string | null {
  const kind = getPlanLimitKind(error)
  if (kind === 'leads') return LEAD_LIMIT_MESSAGE
  if (kind === 'members') return MEMBER_LIMIT_MESSAGE
  return null
}
