import { stripe } from './client'
import { getAppUrl } from '@/lib/app-url'
import { createServiceClient } from '@/lib/supabase/service'

/**
 * Cliente do workspace no Stripe. Criado antes do primeiro checkout e gravado
 * no workspace, para todos os checkouts do workspace usarem o mesmo cliente.
 * Dois cliques ao mesmo tempo: só o primeiro grava (update condicional) e o
 * outro passa a usar o gravado; o cliente que sobrou fica sem uso no Stripe.
 */
export async function ensureStripeCustomer(
  workspaceId: string,
  userEmail: string,
  current: string | null
): Promise<string> {
  if (current) return current
  const customer = await stripe.customers.create({
    email: userEmail || undefined,
    metadata: { workspace_id: workspaceId },
  })
  const service = createServiceClient()
  const { data: claimed, error } = await service
    .from('workspaces')
    .update({ stripe_customer_id: customer.id })
    .eq('id', workspaceId)
    .is('stripe_customer_id', null)
    .select('stripe_customer_id')
  if (error) throw new Error(`falha ao gravar o cliente do Stripe (${error.code ?? 'sem código'})`)
  if (claimed && claimed.length > 0) return customer.id

  const { data: ws } = await service.from('workspaces').select('stripe_customer_id').eq('id', workspaceId).maybeSingle()
  if (!ws?.stripe_customer_id) throw new Error('cliente do Stripe não encontrado no workspace')
  await stripe.customers.del(customer.id).catch(() => {})
  return ws.stripe_customer_id
}

/**
 * Cria a sessão de pagamento do plano Pro. O id do workspace vai na sessão E
 * na assinatura (subscription_data.metadata), para o webhook identificar o
 * workspace em qualquer evento da assinatura.
 */
export async function createCheckoutSession(
  workspaceId: string,
  userId: string,
  stripeCustomerId: string
): Promise<string> {
  const baseUrl = getAppUrl()
  const priceId = process.env.STRIPE_PRO_PRICE_ID
  if (!priceId) throw new Error('STRIPE_PRO_PRICE_ID não configurado')

  const metadata = { workspace_id: workspaceId, user_id: userId }

  // Um checkout aberto por vez: outro aberto antes (outra aba, clique duplo,
  // outro admin) é encerrado. Sem isso, pagar os dois criava duas assinaturas
  // e o app só conhecia uma, cobrando o cliente em dobro.
  const open = await stripe.checkout.sessions.list({ customer: stripeCustomerId, status: 'open', limit: 20 })
  for (const old of open.data) {
    await stripe.checkout.sessions.expire(old.id).catch((err: unknown) => {
      console.warn('[billing] não foi possível encerrar checkout antigo', err instanceof Error ? err.message : err)
    })
  }

  const session = await stripe.checkout.sessions.create({
    mode: 'subscription',
    customer: stripeCustomerId,
    client_reference_id: workspaceId,
    line_items: [{ price: priceId, quantity: 1 }],
    metadata,
    subscription_data: { metadata },
    success_url: `${baseUrl}/settings/billing?success=1`,
    cancel_url: `${baseUrl}/settings/billing?canceled=1`,
    allow_promotion_codes: true,
  })

  if (!session.url) throw new Error('Stripe não devolveu a URL do checkout')
  return session.url
}
