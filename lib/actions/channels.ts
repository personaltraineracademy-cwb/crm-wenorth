'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireAdmin } from '@/lib/auth/guards'
import { createServiceClient } from '@/lib/supabase/service'
import { toUserMessage } from '@/lib/utils/errors'
import { deleteWahaSession, logoutWahaSession } from '@/lib/waha/client'
import { isWahaConfigured, wahaSessionName } from '@/lib/waha/config'
import type { ChannelConnectionSummary } from '@/types/channel-connections'

const ADMIN_ONLY_CHANNELS = 'Apenas administradores podem gerenciar canais.'

const CHANNEL_CONNECTION_FIELDS =
  'id, provider, status, account_handle, account_name, account_avatar, connected_at, updated_at, error_message'

/** Chaves de external_config que são segredo e somem ao desconectar. */
const SECRET_CONFIG_KEYS = new Set(['token', 'webhookSecret', 'accessToken', 'userAccessToken'])

export async function getChannelConnections(): Promise<{ data: ChannelConnectionSummary[]; error: string | null }> {
  const guard = await requireAdmin(ADMIN_ONLY_CHANNELS)
  if (!guard.ok) return { data: [], error: guard.error }

  const { supabase, workspaceId } = guard.ctx
  const { data, error } = await supabase
    .from('channel_connections')
    .select(CHANNEL_CONNECTION_FIELDS)
    .eq('workspace_id', workspaceId)
    .order('connected_at', { ascending: false })

  if (error) return { data: [], error: toUserMessage(error, 'Não foi possível carregar os canais.') }
  return { data: data ?? [], error: null }
}

/**
 * Desconecta o canal (o nome foi mantido por compatibilidade).
 * Não apaga a linha: apagar levaria junto, em cascata, todas as conversas e
 * mensagens do canal. Aqui o canal para de receber e enviar, os tokens são
 * apagados e o histórico continua na caixa de entrada.
 */
export async function deleteChannelConnection(connectionId: string): Promise<{ error: string | null }> {
  const guard = await requireAdmin(ADMIN_ONLY_CHANNELS)
  if (!guard.ok) return { error: guard.error }
  if (!z.guid().safeParse(connectionId).success) return { error: 'Canal não encontrado.' }

  const { supabase, workspaceId } = guard.ctx
  const { data: current } = await supabase
    .from('channel_connections')
    .select('id, provider, external_config')
    .eq('id', connectionId)
    .eq('workspace_id', workspaceId)
    .maybeSingle()
  if (!current) return { error: 'Canal não encontrado.' }

  let config =
    current.external_config && typeof current.external_config === 'object' && !Array.isArray(current.external_config)
      ? Object.fromEntries(Object.entries(current.external_config).filter(([key]) => !SECRET_CONFIG_KEYS.has(key)))
      : {}

  const wahaSessionToDrop =
    current.provider === 'whatsapp_waha' ? (typeof config.sessionName === 'string' ? config.sessionName : wahaSessionName(current.id)) : null
  if (wahaSessionToDrop) {
    config = {
      sessionName: wahaSessionToDrop,
      sessionStatus: null,
      phone: null,
      pairingStartedAt: null,
      acceptFrom: null,
      needsQr: false,
      lastSyncAt: null,
      lastRestartAt: null,
      pairingBy: null,
      limitHold: false,
    }
  }

  // Canal só é gravado pelo servidor (o banco não aceita escrita do usuário);
  // o admin e o workspace já foram conferidos acima.
  const { error } = await createServiceClient()
    .from('channel_connections')
    .update({
      status: 'disconnected',
      access_token: null,
      token_expires_at: null,
      error_message: null,
      external_config: config,
    })
    .eq('id', connectionId)
    .eq('workspace_id', workspaceId)

  if (error) return { error: toUserMessage(error, 'Não foi possível desconectar o canal.') }

  // Só depois de gravar "desconectado": desfaz o pareamento no celular e apaga a
  // sessão no servidor do WhatsApp. Nesta ordem, o aviso de sessão encerrada que
  // o WAHA manda em seguida já encontra o canal desconectado e não o marca com
  // erro. Se o servidor estiver fora do ar, a conferência periódica termina a limpeza.
  if (wahaSessionToDrop && isWahaConfigured()) {
    await logoutWahaSession(wahaSessionToDrop).catch(() => {})
    await deleteWahaSession(wahaSessionToDrop).catch(() => {})
  }

  revalidatePath('/settings/channels')
  revalidatePath('/inbox')
  return { error: null }
}
