import { stripe } from './client'
import { getAppUrl } from '@/lib/app-url'

/**
 * Cria a sessão de pagamento do plano Pro. O id do workspace vai na sessão E
 * na assinatura (subscription_data.metadata), para o webhook identificar o
 * workspace em qualquer evento da assinatura.
 */
export async function createCheckoutSession(
  workspaceId: string,
  userId: string,
  userEmail: string,
  stripeCustomerId: string | null
): Promise<string> {
  const baseUrl = getAppUrl()
  const priceId = process.env.STRIPE_PRO_PRICE_ID
  if (!priceId) throw new Error('STRIPE_PRO_PRICE_ID não configurado')

  const metadata = { workspace_id: workspaceId, user_id: userId }

  const session = await stripe.checkout.sessions.create({
    mode: 'subscription',
    customer: stripeCustomerId ?? undefined,
    customer_email: stripeCustomerId || !userEmail ? undefined : userEmail,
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
