import { redirect } from 'next/navigation'
import { getSessionContext, NOT_AUTHENTICATED } from '@/lib/auth/guards'
import { getMetaAdsSettings } from '@/lib/actions/meta-ads'
import { MetaAdsSettingsClient } from '@/components/settings/MetaAdsSettingsClient'

export const metadata = { title: 'Meta Ads' }

export default async function MetaAdsSettingsPage() {
  const ctx = await getSessionContext()
  if ('error' in ctx) redirect(ctx.error === NOT_AUTHENTICATED ? '/login' : '/onboarding')
  const settings = await getMetaAdsSettings()
  return <MetaAdsSettingsClient settings={settings} isAdmin={ctx.isAdmin} />
}
