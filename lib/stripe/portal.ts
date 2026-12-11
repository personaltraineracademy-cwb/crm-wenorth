import { stripe } from './client'
import { getAppUrl } from '@/lib/app-url'

export async function createPortalSession(
  customerId: string,
  returnPath = '/settings/billing'
): Promise<string> {
  const session = await stripe.billingPortal.sessions.create({
    customer: customerId,
    return_url: `${getAppUrl()}${returnPath}`,
  })

  return session.url
}
