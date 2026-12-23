import type Stripe from 'stripe'
import { stripe } from './client'
import { createServiceClient } from '@/lib/supabase/service'

/**
 * Webhook do Stripe → plano do workspace.
 *
 * Princípio: o evento só diz QUAL assinatura mudou. O estado vem sempre do
 * Stripe na hora (stripe.subscriptions.retrieve). Assim:
 *  - evento repetido ou fora de ordem não desfaz nada (aplicar o estado atual
 *    duas vezes dá o mesmo resultado: idempotente);
 *  - um checkout.session.completed antigo, reenviado depois do cancelamento,
 *    encontra a assinatura "canceled" e não devolve o Pro;
 *  - checkout com pagamento pendente (boleto) encontra a assinatura
 *    "incomplete" e não dá Pro antes da confirmação.
 *
 * Qualquer falha (Stripe ou banco) lança exceção → a rota responde 500 e o
 * Stripe reenvia. Situações que não melhoram com reenvio (workspace que não
 * existe, customer que não confere) são registradas no log e ignoradas.
 *
 * Só usa service role: plan e stripe_* não podem ser gravados por usuário.
 *
 * Aqui só se decide o que a ASSINATURA garante (billing_plan). O plano que vale
 * é calculado no banco (apply_billing_state), junto com o Pro que a equipe pode
 * ter liberado no painel mestre: cancelar a assinatura não derruba esse Pro.
 */

/** Pago e em dia, em teste grátis, ou com renovação falhando enquanto o Stripe tenta de novo. */
const PRO_STATUSES: ReadonlySet<Stripe.Subscription.Status> = new Set<Stripe.Subscription.Status>(['active', 'trialing', 'past_due'])
/** Assinatura encerrada de vez: libera o workspace para assinar de novo. */
const ENDED_STATUSES: ReadonlySet<Stripe.Subscription.Status> = new Set<Stripe.Subscription.Status>(['canceled', 'incomplete_expired'])

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

type WorkspaceBilling = {
  id: string
  billing_plan: 'free' | 'pro'
  stripe_customer_id: string | null
  stripe_subscription_id: string | null
}

function idOf(value: string | { id: string } | null | undefined): string | null {
  if (!value) return null
  return typeof value === 'string' ? value : value.id
}

async function loadWorkspace(column: 'id' | 'stripe_customer_id', value: string): Promise<WorkspaceBilling | null> {
  const service = createServiceClient()
  const { data, error } = await service
    .from('workspaces')
    .select('id, billing_plan, stripe_customer_id, stripe_subscription_id')
    .eq(column, value)
    .limit(1)
    .maybeSingle()
  if (error) throw new Error(`[stripe] falha ao ler workspace (${error.code ?? 'sem código'})`)
  if (!data) return null
  return data
}

/**
 * Acha o workspace da assinatura: pelo metadata (workspace_id) e conferindo o
 * customer; sem metadata, pelo customer já gravado no workspace.
 */
async function resolveWorkspace(sub: Stripe.Subscription, hintWorkspaceId: string | null): Promise<WorkspaceBilling | null> {
  const customerId = idOf(sub.customer)
  const metaId = sub.metadata?.workspace_id || hintWorkspaceId

  if (metaId) {
    if (!UUID_RE.test(metaId)) {
      console.warn('[stripe] workspace_id inválido no metadata', sub.id)
      return null
    }
    const ws = await loadWorkspace('id', metaId)
    if (!ws) {
      console.warn('[stripe] workspace do metadata não existe', sub.id)
      return null
    }
    if (ws.stripe_customer_id && customerId && ws.stripe_customer_id !== customerId) {
      console.warn('[stripe] customer não confere com o workspace; evento ignorado', sub.id)
      return null
    }
    return ws
  }

  if (!customerId) return null
  const ws = await loadWorkspace('stripe_customer_id', customerId)
  if (!ws) console.warn('[stripe] nenhum workspace para o customer da assinatura', sub.id)
  return ws
}

async function applySubscription(subscriptionId: string, hintWorkspaceId: string | null): Promise<void> {
  // Estado atual, não o do evento.
  const sub = await stripe.subscriptions.retrieve(subscriptionId)
  const ws = await resolveWorkspace(sub, hintWorkspaceId)
  if (!ws) return

  const customerId = idOf(sub.customer)
  const isCurrent = ws.stripe_subscription_id === sub.id
  const isPro = PRO_STATUSES.has(sub.status)

  let update: Pick<WorkspaceBilling, 'billing_plan' | 'stripe_customer_id' | 'stripe_subscription_id'>

  if (isPro && ws.stripe_subscription_id && !isCurrent) {
    // Já existe outra assinatura registrada. Se ela ainda vale, esta é uma
    // duplicata (dois checkouts pagos): não troca a do workspace e avisa no log
    // para o suporte cancelar e estornar a sobra no painel do Stripe.
    const current = await stripe.subscriptions.retrieve(ws.stripe_subscription_id).catch(() => null)
    if (current && PRO_STATUSES.has(current.status)) {
      console.error('[stripe] assinatura duplicada para o workspace; cancelar e estornar no painel', { workspace: ws.id, duplicada: sub.id, atual: current.id })
      return
    }
  }

  if (isPro) {
    // Assinatura válida: ela passa a ser a do workspace.
    update = { billing_plan: 'pro', stripe_customer_id: customerId, stripe_subscription_id: sub.id }
  } else if (isCurrent || !ws.stripe_subscription_id) {
    if (ENDED_STATUSES.has(sub.status)) {
      // Encerrada: volta para Free e libera nova assinatura (mantém o customer
      // para o portal e o histórico de faturas).
      update = { billing_plan: 'free', stripe_customer_id: customerId ?? ws.stripe_customer_id, stripe_subscription_id: null }
    } else {
      // incomplete (pagamento pendente), unpaid, paused: sem Pro, mas a
      // assinatura fica registrada para o cliente pagar pelo portal e para
      // não criar uma segunda assinatura.
      update = { billing_plan: 'free', stripe_customer_id: customerId ?? ws.stripe_customer_id, stripe_subscription_id: sub.id }
    }
  } else {
    // Evento de uma assinatura antiga, inativa, enquanto o workspace já tem
    // outra: não mexe em nada.
    return
  }

  // Grava sempre, mesmo quando parece igual: aplicar duas vezes dá no mesmo (e não repete o
  // registro), e é o que conserta uma conta em que o plano que vale ficou para trás.
  const service = createServiceClient()
  const { error } = await service.rpc('apply_billing_state', {
    p_workspace_id: ws.id,
    p_billing_plan: update.billing_plan,
    p_customer_id: update.stripe_customer_id,
    p_subscription_id: update.stripe_subscription_id,
  })
  if (error) throw new Error(`[stripe] falha ao gravar o plano (${error.code ?? 'sem código'})`)
}

function subscriptionIdFromInvoice(invoice: Stripe.Invoice): string | null {
  return idOf(invoice.parent?.subscription_details?.subscription ?? null)
}

export async function handleStripeEvent(event: Stripe.Event): Promise<void> {
  switch (event.type) {
    case 'checkout.session.completed':
    case 'checkout.session.async_payment_succeeded':
    case 'checkout.session.async_payment_failed': {
      const session = event.data.object
      if (session.mode !== 'subscription') break
      const subscriptionId = idOf(session.subscription)
      if (!subscriptionId) break
      const hint = session.metadata?.workspace_id || session.client_reference_id || null
      await applySubscription(subscriptionId, hint)
      break
    }

    case 'customer.subscription.created':
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted':
    case 'customer.subscription.paused':
    case 'customer.subscription.resumed': {
      await applySubscription(event.data.object.id, null)
      break
    }

    case 'invoice.paid':
    case 'invoice.payment_failed': {
      const subscriptionId = subscriptionIdFromInvoice(event.data.object)
      if (subscriptionId) await applySubscription(subscriptionId, null)
      break
    }

    default:
      break
  }
}
