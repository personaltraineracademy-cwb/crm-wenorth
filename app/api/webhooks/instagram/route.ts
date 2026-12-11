import { NextRequest, NextResponse } from 'next/server'
import {
  applyMessageToConversation,
  findLeadIdByInstagram,
  getOrCreateConversation,
  routeConversation,
  insertMessage,
  parseJsonObject,
  previewFor,
  safeEqual,
  toProviderTimestamp,
  verifyMetaSignature,
} from '@/lib/channels/inbound'
import { isAllowedMediaUrl } from '@/lib/channels/media'
import { createServiceClient } from '@/lib/supabase/service'
import type { ChannelConnection } from '@/types/supabase'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type ContentKind = 'text' | 'image' | 'audio' | 'video' | 'document'

type InstagramAttachment = { type?: string; payload?: { url?: string; title?: string } }
type InstagramMessage = {
  attachments?: InstagramAttachment[]
  is_deleted?: boolean
  is_echo?: boolean
  is_unsupported?: boolean
  mid?: string
  text?: string
}
type InstagramMessagingEvent = {
  message?: InstagramMessage
  recipient?: { id?: string }
  sender?: { id?: string }
  timestamp?: number | string
}
type InstagramPayload = {
  entry?: Array<{ id?: string; messaging?: InstagramMessagingEvent[] }>
  object?: string
}

// GET: verificação do webhook pela Meta
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url)
  const mode = searchParams.get('hub.mode')
  const token = searchParams.get('hub.verify_token')
  const challenge = searchParams.get('hub.challenge')
  const verifyToken = process.env.INSTAGRAM_WEBHOOK_VERIFY_TOKEN

  if (mode === 'subscribe' && token && verifyToken && challenge && safeEqual(token, verifyToken)) {
    return new Response(challenge, { status: 200, headers: { 'Content-Type': 'text/plain' } })
  }

  return new Response('Forbidden', { status: 403 })
}

/** Conexão ativa da conta. Se houver mais de uma (não deveria), usa a mais recente. */
async function findConnection(igAccountId: string): Promise<ChannelConnection | null> {
  const supabase = createServiceClient()
  for (const column of ['external_config->>instagramUserId', 'external_config->>instagramBusinessAccountId']) {
    const { data } = await supabase
      .from('channel_connections')
      .select('*')
      .eq('provider', 'instagram')
      .eq('status', 'connected')
      .filter(column, 'eq', igAccountId)
      .order('connected_at', { ascending: false })
      .limit(2)
    if (data && data.length > 1) {
      console.error('[Instagram] A mesma conta está conectada em mais de um workspace; usando a mais recente')
    }
    if (data && data.length > 0) return data[0]
  }
  return null
}

/** Perfil do remetente (nome, @ e foto). Falha aqui não impede gravar a mensagem. */
async function fetchSenderProfile(senderId: string, accessToken: string) {
  try {
    const url = new URL(`https://graph.instagram.com/v19.0/${encodeURIComponent(senderId)}`)
    url.searchParams.set('fields', 'name,username,profile_pic')
    url.searchParams.set('access_token', accessToken)
    const res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(8000) })
    if (!res.ok) return null
    const profile = (await res.json()) as { name?: unknown; username?: unknown; profile_pic?: unknown }
    const avatar = typeof profile.profile_pic === 'string' && profile.profile_pic.startsWith('https://') ? profile.profile_pic : null
    return {
      avatar,
      handle: typeof profile.username === 'string' ? profile.username : null,
      name: typeof profile.name === 'string' && profile.name.trim() ? profile.name.trim() : null,
    }
  } catch {
    return null
  }
}

function mapAttachment(att: InstagramAttachment | undefined): { kind: ContentKind; mediaUrl: string | null; label: string | null } {
  const url = att?.payload?.url
  const mediaUrl = url && isAllowedMediaUrl(url, 'instagram') ? url : null
  switch (att?.type) {
    case 'image':
    case 'animated_image':
    case 'sticker':
      return { kind: 'image', mediaUrl, label: null }
    case 'video':
      return { kind: 'video', mediaUrl, label: null }
    case 'audio':
      return { kind: 'audio', mediaUrl, label: null }
    case 'file':
      return { kind: 'document', mediaUrl, label: att.payload?.title ?? null }
    case 'story_mention':
      return { kind: 'text', mediaUrl: null, label: url ? `[Menção nos stories] ${url}` : '[Menção nos stories]' }
    case 'ig_reel':
    case 'reel':
      return { kind: 'text', mediaUrl: null, label: url ? `[Reel compartilhado] ${url}` : '[Reel compartilhado]' }
    case 'share':
    case 'ig_post':
      return { kind: 'text', mediaUrl: null, label: url ? `[Publicação compartilhada] ${url}` : '[Publicação compartilhada]' }
    default:
      return { kind: 'text', mediaUrl: null, label: url ? `[Anexo] ${url}` : '[Anexo]' }
  }
}

type EventOutcome = 'saved' | 'skipped' | 'error'

async function handleEvent(connection: ChannelConnection, igAccountId: string, event: InstagramMessagingEvent): Promise<EventOutcome> {
  const senderId = event.sender?.id
  const message = event.message
  if (!senderId || !event.recipient?.id || !message?.mid) return 'skipped'
  // Mensagens da própria conta (eco do que enviamos) e apagadas não viram balão novo.
  if (message.is_echo || senderId === igAccountId || message.is_deleted) return 'skipped'

  const supabase = createServiceClient()
  const accessToken = connection.access_token
  const profile = accessToken ? await fetchSenderProfile(senderId, accessToken) : null
  const leadId = profile?.handle ? await findLeadIdByInstagram(connection.workspace_id, profile.handle, supabase) : null

  const conversation = await getOrCreateConversation(
    {
      connection,
      provider: 'instagram',
      threadId: senderId,
      contactHandle: profile?.handle ?? null,
      contactName: profile?.name ?? (profile?.handle ? `@${profile.handle}` : 'Usuário do Instagram'),
      contactAvatarUrl: profile?.avatar ?? null,
      leadId,
    },
    supabase
  )
  if (!conversation) return 'error'

  const attachment = mapAttachment(message.attachments?.[0])
  const kind: ContentKind = message.attachments?.length ? attachment.kind : 'text'
  const text =
    message.text?.trim() ||
    attachment.label ||
    (message.is_unsupported ? '[Mensagem não suportada pelo Instagram]' : null)
  if (kind === 'text' && !text) return 'skipped'

  const providerTimestamp = toProviderTimestamp(event.timestamp)
  const outcome = await insertMessage(
    {
      conversation_id: conversation.id,
      workspace_id: connection.workspace_id,
      direction: 'inbound',
      sender_type: 'contact',
      provider_message_id: message.mid,
      content_type: kind,
      content: text ?? previewFor(kind, null),
      media_url: kind === 'text' ? null : attachment.mediaUrl,
      status: 'delivered',
      provider_timestamp: providerTimestamp,
    },
    supabase
  )
  if (outcome === 'error') return 'error'

  if (outcome === 'inserted') {
    await applyMessageToConversation(
      conversation.id,
      { timestamp: providerTimestamp, preview: previewFor(kind, text), incrementUnread: true, contactName: profile?.name ?? null },
      supabase
    )
  }

  // Conversa nova vira lead e negócio no funil configurado (também na repetição).
  if (!conversation.deal_id) {
    await routeConversation(
      {
        conversationId: conversation.id,
        existingLeadId: conversation.lead_id ?? leadId,
        contactName: profile?.name ?? (profile?.handle ? `@${profile.handle}` : conversation.contact_name),
        instagram: profile?.handle ? `@${profile.handle}` : null,
      },
      supabase
    )
  }
  return 'saved'
}

/**
 * Recebe mensagens do Instagram. Assinatura sempre exigida. Cada mensagem é tratada
 * sozinha (uma com problema não derruba as outras); se alguma falhar no banco,
 * respondemos 500 para a Meta reenviar (é idempotente).
 */
export async function POST(req: NextRequest) {
  const bodyText = await req.text()
  if (!verifyMetaSignature(bodyText, req.headers.get('x-hub-signature-256'), process.env.INSTAGRAM_APP_SECRET)) {
    return NextResponse.json({ error: 'Assinatura inválida' }, { status: 401 })
  }

  const parsed = parseJsonObject(bodyText)
  if (!parsed) return NextResponse.json({ error: 'Corpo inválido' }, { status: 400 })
  const payload = parsed as InstagramPayload
  if (payload.object !== 'instagram') return NextResponse.json({ ok: true })

  let failed = false
  for (const entry of Array.isArray(payload.entry) ? payload.entry : []) {
    const igAccountId = typeof entry.id === 'string' ? entry.id : null
    if (!igAccountId) continue

    const connection = await findConnection(igAccountId)
    if (!connection) {
      console.warn('[Instagram] Nenhuma conexão ativa para a conta do evento')
      continue
    }

    for (const event of Array.isArray(entry.messaging) ? entry.messaging : []) {
      try {
        if ((await handleEvent(connection, igAccountId, event)) === 'error') failed = true
      } catch {
        console.error('[Instagram] Erro inesperado ao processar uma mensagem')
        failed = true
      }
    }
  }

  if (failed) return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  return NextResponse.json({ ok: true })
}
