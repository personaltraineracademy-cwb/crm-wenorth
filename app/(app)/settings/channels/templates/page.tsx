import { redirect } from 'next/navigation'
import { getSessionContext, NOT_AUTHENTICATED } from '@/lib/auth/guards'
import { listWhatsappTemplateManagerItems } from '@/lib/actions/whatsapp-templates'
import { WhatsAppTemplatesSettingsClient } from './WhatsAppTemplatesSettingsClient'

export const metadata = { title: 'Modelos do WhatsApp' }

export default async function WhatsAppTemplatesSettingsPage() {
  const ctx = await getSessionContext()
  if ('error' in ctx) redirect(ctx.error === NOT_AUTHENTICATED ? '/login' : '/onboarding')

  const templates = await listWhatsappTemplateManagerItems()

  return (
    <WhatsAppTemplatesSettingsClient
      initialError={templates.error ?? null}
      initialReason={templates.reason ?? null}
      initialTemplates={templates.data ?? []}
    />
  )
}
