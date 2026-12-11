import { NextRequest, NextResponse } from 'next/server'
import { isAllowedMediaUrl } from '@/lib/channels/media'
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
} from '@/lib/channels/inbound'
import { buildBrazilPhoneVariants, normalizeWhatsAppPhone } from '@/lib/channels/whatsapp-cloud'
import { createServiceClient } from '@/lib/supabase/service'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAX_BODY_BYTES = 256 * 1024

type ContentKind = 'text' | 'image' | 'audio' | 'video' | 'document'

function ok() {
  return NextResponse.json({ ok: true })
}

function str(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null
}

function obj(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null
}

/**
 * Webhook da Z-API ("ao receber mensagem").
 * Autenticação: segredo próprio da conexão, gerado ao criar a instância e enviado
 * pela Z-API na URL (?s=...) ou no cabeçalho x-pipeflow-webhook-secret.
 * Sem segredo válido, nada é gravado.
 */
export async function POST(req: NextRequest, { params }: { params: { connectionId: string } }) {
  if (!UUID.test(params.connectionId)) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })

  const providedSecret = req.nextUrl.searchParams.get('s') ?? req.headers.get('x-pipeflow-webhook-secret') ?? ''
  if (!providedSecret) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })

  const bodyText = await req.text()
  if (bodyText.length > MAX_BODY_BYTES) return NextResponse.json({ error: 'Corpo grande demais' }, { status: 413 })

  const supabase = createServiceClient()
  const { data: connection } = await supabase
    .from('channel_connections')
    .select('id, workspace_id, status, external_config')
    .eq('id', params.connectionId)
    .eq('provider', 'whatsapp_zapi')
    .maybeSingle()

  const config = obj(connection?.external_config)
  const expectedSecret = str(config?.webhookSecret)
  // Comparação em tempo constante; conexão inexistente ou sem segredo também cai aqui.
  if (!connection || !expectedSecret || !safeEqual(providedSecret, expectedSecret)) {
    return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
  }

  // Canal desconectado: aceita a chamada (a Z-API não precisa repetir), mas não grava.
  if (connection.status !== 'connected') return ok()

  const payload = parseJsonObject(bodyText)
  if (!payload) return NextResponse.json({ error: 'Corpo inválido' }, { status: 400 })

  // Só mensagens recebidas de conversas individuais.
  if (payload.type !== undefined && payload.type !== 'ReceivedCallback') return ok()
  if (payload.isGroup === true || payload.isNewsletter === true || payload.broadcast === true) return ok()

  const phone = normalizeWhatsAppPhone(str(payload.phone))
  const providerMessageId = str(payload.messageId)
  // Sem telefone ou sem ID não dá para gravar sem risco de duplicar.
  if (!phone || phone.length < 8 || phone.length > 15 || !providerMessageId) return ok()

  const fromMe = payload.fromMe === true
  const senderName = str(payload.senderName) ?? str(payload.chatName)

  let contentType: ContentKind = 'text'
  let rawMediaUrl: string | null = null
  let text = str(obj(payload.text)?.message) ?? null

  const image = obj(payload.image)
  const audio = obj(payload.audio)
  const video = obj(payload.video)
  const document = obj(payload.document)
  const sticker = obj(payload.sticker)
  if (image) {
    contentType = 'image'
    rawMediaUrl = str(image.imageUrl)
    text = str(image.caption) ?? text
  } else if (sticker) {
    contentType = 'image'
    rawMediaUrl = str(sticker.stickerUrl)
  } else if (audio) {
    contentType = 'audio'
    rawMediaUrl = str(audio.audioUrl)
  } else if (video) {
    contentType = 'video'
    rawMediaUrl = str(video.videoUrl)
    text = str(video.caption) ?? text
  } else if (document) {
    contentType = 'document'
    rawMediaUrl = str(document.documentUrl)
    text = str(document.fileName) ?? str(document.title) ?? text
  }

  if (contentType === 'text' && !text) return ok() // reação, enquete etc.: nada a mostrar

  // Só guardamos URL de mídia do próprio provedor (https, domínio conhecido).
  const mediaUrl = rawMediaUrl && isAllowedMediaUrl(rawMediaUrl, 'whatsapp_zapi') ? rawMediaUrl : null
  const providerTimestamp = toProviderTimestamp(payload.momment ?? payload.timestamp)

  try {
    const leadId = await findLeadIdByPhone(connection.workspace_id, phone, supabase)
    const conversation = await getOrCreateConversation(
      {
        connection,
        provider: 'whatsapp_zapi',
        threadId: phone,
        threadVariants: buildBrazilPhoneVariants(phone),
        contactHandle: phone,
        contactName: fromMe ? phone : senderName ?? phone,
        leadId,
      },
      supabase
    )
    if (!conversation) return NextResponse.json({ error: 'Erro interno' }, { status: 500 })

    const outcome = await insertMessage(
      {
        conversation_id: conversation.id,
        workspace_id: connection.workspace_id,
        direction: fromMe ? 'outbound' : 'inbound',
        sender_type: fromMe ? 'agent' : 'contact',
        provider_message_id: providerMessageId,
        content_type: contentType,
        content: text ?? previewFor(contentType, null),
        media_url: mediaUrl,
        status: fromMe ? 'sent' : 'delivered',
        provider_timestamp: providerTimestamp,
      },
      supabase
    )

    if (outcome === 'error') return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
    // Entrega repetida: não mexe em contador nem em hora.
    if (outcome === 'inserted') {
      await applyMessageToConversation(
        conversation.id,
        {
          timestamp: providerTimestamp,
          preview: previewFor(contentType, text),
          incrementUnread: !fromMe,
          contactName: fromMe ? null : senderName,
        },
        supabase
      )
    }

    // Conversa nova vira lead e negócio no funil configurado (também na repetição).
    if (!conversation.deal_id) {
      const hasName = !fromMe && Boolean(senderName) && senderName !== phone
      await routeConversation(
        {
          conversationId: conversation.id,
          existingLeadId: conversation.lead_id ?? leadId,
          contactName: hasName ? senderName : displayPhone(phone),
          phone: `+${phone}`,
        },
        supabase
      )
    }
  } catch {
    console.error('[Webhook Z-API] Erro ao processar mensagem', params.connectionId)
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }

  return ok()
}
