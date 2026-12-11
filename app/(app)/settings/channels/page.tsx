import { redirect } from 'next/navigation'
import { getSessionContext, NOT_AUTHENTICATED } from '@/lib/auth/guards'
import { getChannelConnections } from '@/lib/actions/channels'
import { getInboxRoutingOptions } from '@/lib/actions/inbox-routing'
import { isWahaConfigured } from '@/lib/waha/config'
import { ChannelsSettingsClient } from './ChannelsSettingsClient'

export const metadata = { title: 'Canais de mensagens' }

export default async function ChannelsSettingsPage() {
  // Papel vem do servidor; sem sessão vai para o login, sem workspace para o onboarding.
  const ctx = await getSessionContext()
  if ('error' in ctx) redirect(ctx.error === NOT_AUTHENTICATED ? '/login' : '/onboarding')

  const { data: workspace } = await ctx.supabase
    .from('workspaces')
    .select('id, name, plan')
    .eq('id', ctx.workspaceId)
    .single()
  if (!workspace) redirect('/onboarding')

  const canManageChannels = ctx.isAdmin
  const [connRes, routingRes] = canManageChannels
    ? await Promise.all([getChannelConnections(), getInboxRoutingOptions()])
    : [{ data: [], error: null }, { data: null, error: null }]

  return (
    <ChannelsSettingsClient
      workspace={workspace}
      connections={connRes.data ?? []}
      canManageChannels={canManageChannels}
      loadError={connRes.error ?? routingRes.error}
      routing={routingRes.data}
      wahaAvailable={isWahaConfigured()}
    />
  )
}
