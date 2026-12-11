import { NextRequest, NextResponse } from 'next/server'
import {
  buildBrazilPhoneVariants,
  buildWhatsappCloudMediaReference,
  mapWhatsappCloudMessageType,
  normalizeWhatsAppPhone,
  type WhatsappCloudExternalConfig,
} from '@/lib/channels/whatsapp-cloud'
import {
  applyMessageToConversation,
  displayPhone,
  findLeadIdByPhone,
  getOrCreateConversation,
  insertMessage,
  parseJsonObject,
  previewFor,
  routeConversation,
  safeEqual,
  toProviderTimestamp,
  verifyMetaSignature,
} from '@/lib/channels/inbound'
import { isValidMetaMediaId } from '@/lib/channels/media'
import { createServiceClient } from '@/lib/supabase/service'
import type { ChannelConnection, Database } from '@/types/supabase'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

type WhatsappCloudMessage = {
  audio?: { id?: string; mime_type?: string; sha256?: string }
  button?: { payload?: string; text?: string }
  interactive?: {
    button_reply?: { id?: string; title?: string }
    list_reply?: { description?: string; id?: string; title?: string }
    type?: string
  }
  location?: { address?: string; latitude?: number; longitude?: number; name?: string }
  reaction?: { emoji?: string; message_id?: string }
  sticker?: { id?: string; mime_type?: string }
  document?: { caption?: string; filename?: string; id?: string; mime_type?: string; sha256?: string }
  from?: string
  history_context?: { status?: string }
  id?: string
  image?: { caption?: string; id?: string; mime_type?: string; sha256?: string }
  text?: { body?: string }
  timestamp?: string
  to?: string
  type?: string
  video?: { caption?: string; id?: string; mime_type?: string; sha256?: string }
}

type WhatsappCloudStatus = {
  errors?: Array<{
    code?: number
    error_data?: { details?: string }
    message?: string
    title?: string
  }>
  id?: string
  recipient_id?: string
  status?: 'sent' | 'delivered' | 'read' | 'failed'
}

type MessageDirection = Database['public']['Enums']['message_direction']
type MessageSenderType = Database['public']['Enums']['message_sender_type']
type MessageStatus = Database['public']['Enums']['message_status']

type WhatsappCloudHistoryChunk = {
  errors?: Array<{
    code?: number
    message?: string
    title?: string
  }>
  metadata?: {
    chunk_order?: number
    phase?: string
    progress?: string
  }
  threads?: Array<{
    id?: string
    messages?: WhatsappCloudMessage[]
  }>
}

type WhatsappCloudValue = {
  contacts?: Array<{ profile?: { name?: string }; wa_id?: string }>
  history?: WhatsappCloudHistoryChunk[]
  metadata?: { display_phone_number?: string; phone_number_id?: string }
  message_echoes?: WhatsappCloudMessage[]
  messages?: WhatsappCloudMessage[]
  statuses?: WhatsappCloudStatus[]
}

type WhatsappCloudHistoryPayload = {
  data?: {
    history?: WhatsappCloudHistoryChunk[]
    id?: string
    metadata?: { display_phone_number?: string; phone_number_id?: string }
  }
  event?: string
  id?: string
}

type SaveWhatsappCloudMessageInput = {
  connection: ChannelConnection
  contactName?: string | null
  countAsUnread?: boolean
  direction: MessageDirection
  message: WhatsappCloudMessage
  /** Mensagem de agora (não histórico): a conversa nova vai para o funil. */
  routeToPipeline?: boolean
  senderType: MessageSenderType
  status?: MessageStatus
  threadId: string
}

/**
 * Conexão ativa do número/WABA. Se o mesmo número estiver conectado em mais de um
 * workspace (não deveria: o callback recusa), usa a conexão mais recente em vez de
 * descartar as mensagens das duas.
 */
async function findConnection(phoneNumberId: string | null | undefined, wabaId: string | null | undefined) {
  const supabase = createServiceClient()

  const lookups: Array<[string, string | null | undefined]> = [
    ['external_config->>phoneNumberId', phoneNumberId],
    ['external_config->>wabaId', wabaId],
  ]

  for (const [column, value] of lookups) {
    if (!value) continue
    const { data } = await supabase
      .from('channel_connections')
      .select('*')
      .eq('provider', 'whatsapp_cloud')
      .eq('status', 'connected')
      .filter(column, 'eq', value)
      .order('connected_at', { ascending: false })
      .limit(2)

    if (data && data.length > 1) {
      console.error('[WhatsApp Cloud] O mesmo número está conectado em mais de um workspace; usando o mais recente', value)
    }
    if (data && data.length > 0) return data[0]
  }

  return null
}

function normalizeMessageStatus(status: string | undefined, fallback: MessageStatus): MessageStatus {
  if (status === 'sent' || status === 'delivered' || status === 'read' || status === 'failed') {
    return status
  }

  return fallback
}

function getMessageTextContent(message: WhatsappCloudMessage, previewFallback: string) {
  const location = message.location
  const locationText = location
    ? [location.name, location.address].filter(Boolean).join(' — ') ||
      (typeof location.latitude === 'number' && typeof location.longitude === 'number'
        ? `Localização: ${location.latitude}, ${location.longitude}`
        : null)
    : null

  return (
    message.text?.body ??
    message.button?.text ??
    message.interactive?.button_reply?.title ??
    message.interactive?.list_reply?.title ??
    message.image?.caption ??
    message.video?.caption ??
    message.document?.caption ??
    message.document?.filename ??
    locationText ??
    previewFallback
  )
}

function getMediaId(message: WhatsappCloudMessage) {
  const id =
    message.image?.id ?? message.sticker?.id ?? message.audio?.id ?? message.video?.id ?? message.document?.id ?? null
  return isValidMetaMediaId(id) ? id : null
}

function getStatusFailure(status: WhatsappCloudStatus) {
  const error = status.errors?.[0]
  if (!error) return { code: null, message: null }

  return {
    code: typeof error.code === 'number' ? String(error.code) : null,
    message: error.error_data?.details ?? error.message ?? error.title ?? null,
  }
}

type SaveOutcome = 'saved' | 'skipped' | 'error'

async function saveWhatsappCloudMessage({
  connection,
  contactName,
  countAsUnread = false,
  direction,
  message,
  routeToPipeline = false,
  senderType,
  status,
  threadId,
}: SaveWhatsappCloudMessageInput): Promise<SaveOutcome> {
  const providerMessageId = message.id
  if (!threadId || !providerMessageId) return 'skipped'
  // Reação não é mensagem nova: não cria balão nem conta como não lida.
  if (message.type === 'reaction') return 'skipped'

  const canonicalThread = normalizeWhatsAppPhone(threadId) ?? threadId
  const supabase = createServiceClient()
  const leadId = await findLeadIdByPhone(connection.workspace_id, canonicalThread, supabase)

  // Casa por todas as variantes BR (com/sem 55, com/sem 9º dígito): a conversa
  // pode ter sido criada pelo CRM num formato e a resposta chegar no wa_id canônico.
  const conversation = await getOrCreateConversation(
    {
      connection,
      provider: 'whatsapp_cloud',
      threadId: canonicalThread,
      threadVariants: buildBrazilPhoneVariants(canonicalThread),
      contactHandle: canonicalThread,
      contactName: contactName ?? canonicalThread,
      leadId,
    },
    supabase
  )
  if (!conversation) return 'error'

  const { contentType, previewFallback } = mapWhatsappCloudMessageType(message.type)
  const content = getMessageTextContent(message, previewFallback)
  const providerTimestamp = toProviderTimestamp(message.timestamp)
  const mediaId = getMediaId(message)
  const mediaUrl = contentType !== 'text' && mediaId ? buildWhatsappCloudMediaReference(mediaId) : null

  const fallbackStatus = direction === 'inbound' ? 'delivered' : 'sent'
  const messageStatus = status ?? normalizeMessageStatus(message.history_context?.status, fallbackStatus)

  const outcome = await insertMessage(
    {
      content,
      content_type: contentType,
      conversation_id: conversation.id,
      direction,
      media_url: mediaUrl,
      provider_message_id: providerMessageId,
      provider_timestamp: providerTimestamp,
      sender_type: senderType,
      status: messageStatus,
      workspace_id: connection.workspace_id,
    },
    supabase
  )

  if (outcome === 'error') return 'error'

  // Repetida (a Meta reenviou): não mexe em contador nem em prévia.
  if (outcome === 'inserted') {
    await applyMessageToConversation(
      conversation.id,
      {
        contactName: direction === 'inbound' ? contactName : null,
        incrementUnread: countAsUnread,
        preview: previewFor(contentType, content),
        timestamp: providerTimestamp,
      },
      supabase
    )
  }

  // Conversa nova vira lead e negócio no funil configurado (também na repetição).
  // O histórico importado na conexão não passa por aqui: só mensagens de agora.
  if (routeToPipeline && !conversation.deal_id) {
    const hasName = Boolean(contactName) && normalizeWhatsAppPhone(contactName) !== canonicalThread
    await routeConversation(
      {
        conversationId: conversation.id,
        existingLeadId: conversation.lead_id ?? leadId,
        contactName: hasName ? contactName : displayPhone(canonicalThread),
        phone: /^\d{8,15}$/.test(canonicalThread) ? `+${canonicalThread}` : null,
      },
      supabase
    )
  }
  return 'saved'
}

async function updateConnectionMetadata(
  connection: ChannelConnection,
  metadata: WhatsappCloudValue['metadata'],
  wabaId: string | undefined
) {
  if (!metadata?.phone_number_id) return

  const externalConfig = (connection.external_config ?? {}) as WhatsappCloudExternalConfig
  if (externalConfig.phoneNumberId) return

  const supabase = createServiceClient()
  await supabase
    .from('channel_connections')
    .update({
      account_handle: metadata.display_phone_number ?? connection.account_handle,
      external_config: {
        ...externalConfig,
        displayPhoneNumber: metadata.display_phone_number ?? externalConfig.displayPhoneNumber ?? null,
        phoneNumberId: metadata.phone_number_id,
        wabaId: externalConfig.wabaId ?? wabaId ?? null,
      },
      updated_at: new Date().toISOString(),
    })
    .eq('id', connection.id)
}

/** Estados anteriores de onde cada status pode avançar (sent < delivered < read; failed vence os dois primeiros). */
const STATUS_ALLOWED_FROM: Record<MessageStatus, MessageStatus[]> = {
  sent: [],
  delivered: ['sent'],
  read: ['sent', 'delivered'],
  failed: ['sent', 'delivered'],
}

async function handleMessageStatuses(connection: ChannelConnection, statuses: WhatsappCloudStatus[] | undefined) {
  const supabase = createServiceClient()
  let failed = false

  for (const status of statuses ?? []) {
    const providerMessageId = status.id
    const nextStatus = status.status
    if (!providerMessageId || !nextStatus) continue

    const allowedFrom = STATUS_ALLOWED_FROM[nextStatus]
    if (!allowedFrom || allowedFrom.length === 0) continue

    const failure = nextStatus === 'failed' ? getStatusFailure(status) : { code: null, message: null }
    if (nextStatus === 'failed') {
      console.warn('[WhatsApp Cloud] Mensagem não entregue', { code: failure.code, providerMessageId })
    }

    // Casa pelo wamid (único) e só avança: status atrasado não regride a mensagem.
    const { error } = await supabase
      .from('messages')
      .update({
        status: nextStatus,
        status_error_code: failure.code,
        status_error_message: failure.message,
      })
      .eq('workspace_id', connection.workspace_id)
      .eq('provider_message_id', providerMessageId)
      .in('status', allowedFrom)

    if (error) {
      console.error('[WhatsApp Cloud] Falha ao atualizar status da mensagem', error.code)
      failed = true
    }
  }

  return failed ? 'error' : 'saved'
}

async function handleMessagesChange(connection: ChannelConnection, value: WhatsappCloudValue) {
  let failed = false
  for (const message of value.messages ?? []) {
    const threadId = message.from
    if (!threadId) continue

    const contact = value.contacts?.find((item) => item.wa_id === threadId) ?? value.contacts?.[0]
    const outcome = await saveWhatsappCloudMessage({
      connection,
      contactName: contact?.profile?.name ?? threadId,
      countAsUnread: true,
      direction: 'inbound',
      message,
      routeToPipeline: true,
      senderType: 'contact',
      status: 'delivered',
      threadId,
    })
    if (outcome === 'error') failed = true
  }

  if ((await handleMessageStatuses(connection, value.statuses)) === 'error') failed = true
  return failed ? 'error' : 'saved'
}

async function handleMessageEchoesChange(connection: ChannelConnection, value: WhatsappCloudValue) {
  let failed = false
  for (const message of value.message_echoes ?? []) {
    const threadId = message.to
    if (!threadId) continue

    const outcome = await saveWhatsappCloudMessage({
      connection,
      contactName: threadId,
      countAsUnread: false,
      direction: 'outbound',
      message,
      routeToPipeline: true,
      senderType: 'agent',
      status: 'sent',
      threadId,
    })
    if (outcome === 'error') failed = true
  }
  return failed ? 'error' : 'saved'
}

async function handleHistoryPayload(payload: WhatsappCloudHistoryPayload): Promise<SaveOutcome> {
  let failed = false
  const data = payload.data
  const metadata = data?.metadata
  const connection = await findConnection(metadata?.phone_number_id, data?.id)
  if (!connection) {
    console.warn('[WhatsApp Cloud] Active connection not found for history webhook payload', {
      phoneNumberId: metadata?.phone_number_id,
      wabaId: data?.id,
    })
    return 'skipped'
  }

  const businessPhone = normalizeWhatsAppPhone(metadata?.display_phone_number ?? connection.account_handle)
  const externalConfig = (connection.external_config ?? {}) as WhatsappCloudExternalConfig

  for (const historyChunk of data?.history ?? []) {
    if (historyChunk.errors?.length) {
      console.warn('[WhatsApp Cloud] History sync returned errors', historyChunk.errors)
      continue
    }

    for (const thread of historyChunk.threads ?? []) {
      if (!thread.id) continue

      for (const message of thread.messages ?? []) {
        const fromPhone = normalizeWhatsAppPhone(message.from)
        const isOutbound = Boolean(message.to) || Boolean(businessPhone && fromPhone === businessPhone)

        const outcome = await saveWhatsappCloudMessage({
          connection,
          contactName: null,
          countAsUnread: false,
          direction: isOutbound ? 'outbound' : 'inbound',
          message,
          senderType: isOutbound ? 'agent' : 'contact',
          threadId: thread.id,
        })
        if (outcome === 'error') failed = true
      }
    }

    const supabase = createServiceClient()
    await supabase
      .from('channel_connections')
      .update({
        external_config: {
          ...externalConfig,
          historyLastChunkOrder: historyChunk.metadata?.chunk_order ?? null,
          historyLastPhase: historyChunk.metadata?.phase ?? null,
          historyLastProgress: historyChunk.metadata?.progress ?? null,
          historySyncedAt: new Date().toISOString(),
        },
        updated_at: new Date().toISOString(),
      })
      .eq('id', connection.id)
  }
  return failed ? 'error' : 'saved'
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url)
  const mode = searchParams.get('hub.mode')
  const token = searchParams.get('hub.verify_token')
  const challenge = searchParams.get('hub.challenge')
  const verifyToken = process.env.WHATSAPP_CLOUD_WEBHOOK_VERIFY_TOKEN

  if (mode === 'subscribe' && token && verifyToken && challenge && safeEqual(token, verifyToken)) {
    return new Response(challenge, { status: 200, headers: { 'Content-Type': 'text/plain' } })
  }

  return new Response('Forbidden', { status: 403 })
}

type CloudPayload = {
  entry?: Array<{
    changes?: Array<{ field?: string; value?: WhatsappCloudValue }>
    id?: string
  }>
  event?: string
  object?: string
}

/**
 * Recebe eventos da Meta. A assinatura X-Hub-Signature-256 é SEMPRE exigida.
 * Tudo é idempotente (mensagem repetida não duplica), então, se algo falhar no
 * banco, respondemos 500 para a Meta reenviar o evento.
 */
export async function POST(req: NextRequest) {
  const bodyText = await req.text()
  if (!verifyMetaSignature(bodyText, req.headers.get('x-hub-signature-256'), process.env.WHATSAPP_CLOUD_APP_SECRET)) {
    return NextResponse.json({ error: 'Assinatura inválida' }, { status: 401 })
  }

  const parsed = parseJsonObject(bodyText)
  if (!parsed) return NextResponse.json({ error: 'Corpo inválido' }, { status: 400 })
  const payload = parsed as CloudPayload

  let failed = false
  try {
    if (payload.event === 'history') {
      failed = (await handleHistoryPayload(parsed as WhatsappCloudHistoryPayload)) === 'error'
    } else if (payload.event !== 'smb_app_state_sync' && payload.object === 'whatsapp_business_account') {
      for (const entry of Array.isArray(payload.entry) ? payload.entry : []) {
        for (const change of Array.isArray(entry.changes) ? entry.changes : []) {
          if (!change.value) continue

          const metadata = change.value.metadata
          const connection = await findConnection(metadata?.phone_number_id, entry.id)
          if (!connection) {
            console.warn('[WhatsApp Cloud] Nenhuma conexão ativa para o evento', {
              field: change.field,
              phoneNumberId: metadata?.phone_number_id,
            })
            continue
          }

          let outcome: SaveOutcome = 'skipped'
          if (change.field === 'messages') {
            outcome = await handleMessagesChange(connection, change.value)
          } else if (change.field === 'smb_message_echoes') {
            outcome = await handleMessageEchoesChange(connection, change.value)
          } else if (change.field === 'history') {
            outcome = await handleHistoryPayload({
              data: { history: change.value.history, id: entry.id, metadata },
              event: 'history',
            })
          }
          if (outcome === 'error') failed = true

          await updateConnectionMetadata(connection, metadata, entry.id)
        }
      }
    }
  } catch {
    console.error('[WhatsApp Cloud] Erro inesperado ao processar o webhook')
    failed = true
  }

  if (failed) return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  return NextResponse.json({ ok: true })
}
