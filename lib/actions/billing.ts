'use server'

import { redirect } from 'next/navigation'
import { createServiceClient } from '@/lib/supabase/service'
import { requireAdmin, requireMember, NOT_AUTHENTICATED, type SessionContext } from '@/lib/auth/guards'
import { createCheckoutSession, ensureStripeCustomer } from '@/lib/stripe/checkout'
import { createPortalSession } from '@/lib/stripe/portal'
import { FREE_LEAD_LIMIT, FREE_MEMBER_LIMIT, getLeadQuota, getMemberQuota } from '@/lib/limits'

const BILLING_PATH = '/settings/billing'

export type BillingInfo = {
  plan: 'free' | 'pro'
  isAdmin: boolean
  hasStripeCustomer: boolean
  /** Existe assinatura registrada (ativa, pendente ou com pagamento em atraso). */
  hasSubscription: boolean
  /** Pro liberado pela equipe do CRM, sem assinatura paga. `expiresOn`: último dia, ou null se não vence. */
  granted: { expiresOn: string | null } | null
  /** Pessoas = membros + convites pendentes (mesma conta do limite do plano). */
  memberCount: number
  leadCount: number
  freeMemberLimit: number
  freeLeadLimit: number
}

async function loadWorkspaceBilling(workspaceId: string) {
  // Service role: Membro também precisa ver o plano; a leitura é só do workspace ativo validado.
  const service = createServiceClient()
  const { data } = await service
    .from('workspaces')
    .select('id, plan, billing_plan, stripe_customer_id, stripe_subscription_id')
    .eq('id', workspaceId)
    .maybeSingle()
  return data
}

/** O cliente vê só até quando vale; motivo e anotação são da equipe do CRM. */
async function loadGrantExpiry(workspaceId: string): Promise<string | null> {
  const { data, error } = await createServiceClient()
    .from('platform_plan_grants')
    .select('expires_on')
    .eq('workspace_id', workspaceId)
    .maybeSingle()
  if (error) console.error('[billing] validade do Pro liberado', error.message)
  return data?.expires_on ?? null
}

export async function getBillingInfo(): Promise<BillingInfo | null> {
  const guard = await requireMember()
  if (!guard.ok) return null
  const { workspaceId, isAdmin } = guard.ctx

  const [workspace, leadQuota, memberQuota] = await Promise.all([
    loadWorkspaceBilling(workspaceId),
    getLeadQuota(workspaceId),
    getMemberQuota(workspaceId),
  ])
  if (!workspace) return null
  const isGranted = workspace.plan === 'pro' && workspace.billing_plan !== 'pro'

  return {
    plan: workspace.plan === 'pro' ? 'pro' : 'free',
    granted: isGranted ? { expiresOn: await loadGrantExpiry(workspaceId) } : null,
    isAdmin,
    hasStripeCustomer: !!workspace.stripe_customer_id,
    hasSubscription: !!workspace.stripe_subscription_id,
    memberCount: memberQuota.used,
    leadCount: leadQuota.used,
    freeMemberLimit: FREE_MEMBER_LIMIT,
    freeLeadLimit: FREE_LEAD_LIMIT,
  }
}

/** Sai da ação por erro de guarda: sessão expirada → login; senão volta com aviso. */
function redirectForGuardError(error: string): never {
  if (error === NOT_AUTHENTICATED) redirect(`/login?next=${encodeURIComponent(BILLING_PATH)}`)
  redirect(`${BILLING_PATH}?erro=permissao`)
}

/**
 * Pessoa e e-mail que vão para a cobrança. Pelo login mestre é o dono da conta:
 * recibos e avisos de pagamento são do cliente, nunca da equipe do CRM.
 */
async function billingContact(ctx: SessionContext): Promise<{ userId: string; email: string }> {
  if (!ctx.isPlatformAdmin) return { userId: ctx.userId, email: ctx.email }
  const { data } = await createServiceClient().auth.admin.getUserById(ctx.defaultOwnerId)
  return { userId: ctx.defaultOwnerId, email: data.user?.email ?? '' }
}

export async function startUpgrade(): Promise<void> {
  const guard = await requireAdmin()
  if (!guard.ok) redirectForGuardError(guard.error)
  const { workspaceId } = guard.ctx

  const workspace = await loadWorkspaceBilling(workspaceId)
  if (!workspace) redirect(`${BILLING_PATH}?erro=checkout`)

  // Pro liberado pela equipe: não há o que cobrar; a tela mostra até quando vale.
  if (workspace.plan === 'pro' && workspace.billing_plan !== 'pro' && !workspace.stripe_subscription_id) redirect(BILLING_PATH)

  // Já é Pro ou já existe assinatura (ex.: pagamento em atraso ou pendente):
  // não criar uma segunda; o caminho é o portal.
  if (workspace.plan === 'pro' || workspace.stripe_subscription_id) {
    redirect(`${BILLING_PATH}?erro=assinatura`)
  }

  let checkoutUrl: string | null = null
  try {
    const { userId, email } = await billingContact(guard.ctx)
    const customerId = await ensureStripeCustomer(workspaceId, email, workspace.stripe_customer_id)
    checkoutUrl = await createCheckoutSession(workspaceId, userId, customerId)
  } catch (err) {
    console.error('[billing] checkout', err instanceof Error ? err.message : err)
  }

  if (!checkoutUrl) redirect(`${BILLING_PATH}?erro=checkout`)
  redirect(checkoutUrl)
}

export async function openBillingPortal(): Promise<void> {
  const guard = await requireAdmin()
  if (!guard.ok) redirectForGuardError(guard.error)

  const workspace = await loadWorkspaceBilling(guard.ctx.workspaceId)
  if (!workspace?.stripe_customer_id) redirect(`${BILLING_PATH}?erro=portal`)

  let portalUrl: string | null = null
  try {
    portalUrl = await createPortalSession(workspace.stripe_customer_id)
  } catch (err) {
    console.error('[billing] portal', err instanceof Error ? err.message : err)
  }

  if (!portalUrl) redirect(`${BILLING_PATH}?erro=portal`)
  redirect(portalUrl)
}
