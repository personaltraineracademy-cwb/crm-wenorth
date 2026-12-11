import { createServiceClient } from '@/lib/supabase/service'

export const FREE_CHANNEL_LIMIT = 1
export const CHANNEL_LIMIT_MESSAGE =
  'O plano Free permite 1 canal conectado. Desconecte o canal atual ou faça o upgrade para o Pro.'

/**
 * Limite de canais do plano Free, aplicado no servidor.
 * `ignoreConnectionId`: a conexão que está sendo reconectada não conta contra o limite.
 * `ignoreProvider`: ao iniciar a reconexão do mesmo provedor, o canal dele não conta.
 */
export async function canConnectChannel(
  workspaceId: string,
  options: { ignoreConnectionId?: string | null; ignoreProvider?: string | null } = {}
): Promise<boolean> {
  const service = createServiceClient()
  const { data: workspace } = await service.from('workspaces').select('plan').eq('id', workspaceId).maybeSingle()
  if (!workspace || workspace.plan !== 'free') return true

  const { data: connected } = await service
    .from('channel_connections')
    .select('id, provider')
    .eq('workspace_id', workspaceId)
    .eq('status', 'connected')

  const others = (connected ?? []).filter(
    (row) => row.id !== options.ignoreConnectionId && row.provider !== options.ignoreProvider
  )
  return others.length < FREE_CHANNEL_LIMIT
}

/** Esta conta/número já está conectado em OUTRO workspace? (Duas conexões param o recebimento das duas.) */
export async function isConnectedElsewhere(
  workspaceId: string,
  provider: 'instagram' | 'whatsapp_cloud',
  externalId: string
): Promise<boolean> {
  const service = createServiceClient()
  const key = provider === 'instagram' ? 'instagramUserId' : 'phoneNumberId'
  const { data } = await service
    .from('channel_connections')
    .select('id')
    .eq('provider', provider)
    .eq('status', 'connected')
    .neq('workspace_id', workspaceId)
    .filter(`external_config->>${key}`, 'eq', externalId)
    .limit(1)
  return (data ?? []).length > 0
}
