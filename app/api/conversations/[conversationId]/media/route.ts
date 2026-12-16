import { randomUUID } from 'crypto'
import { NextRequest, NextResponse } from 'next/server'
import { sendWhatsappCloudMessagePayload } from '@/lib/channels/whatsapp-cloud'
import {
  MAX_MEDIA_BYTES,
  MEDIA_BUCKET,
  STORAGE_REF_PREFIX,
  buildUploadPath,
  classifyUpload,
  cleanDisplayFilename,
  storageSafeFilename,
  type MediaKind,
} from '@/lib/channels/media'
import { describeSendFailure, isSessionWindowOpen } from '@/lib/channels/send'
import { createServiceClient } from '@/lib/supabase/service'
import { createClient } from '@/lib/supabase/server'
import { WahaError, sendWahaFile } from '@/lib/waha/client'
import { WAHA_DISCONNECTED_MESSAGE, describeWahaSendFailure, wahaChatIdOf } from '@/lib/waha/send'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAX_CAPTION = 1024
let mediaBucketReady = false

function jsonError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status })
}

async function ensureMediaBucket(service: ReturnType<typeof createServiceClient>) {
  if (mediaBucketReady) return true
  const { error } = await service.storage.createBucket(MEDIA_BUCKET, { public: false })
  if (error && !/already exists/i.test(error.message)) return false
  mediaBucketReady = true
  return true
}

function mediaPreviewLabel(kind: MediaKind) {
  switch (kind) {
    case 'image':
      return '[imagem]'
    case 'audio':
      return '[audio]'
    case 'video':
      return '[video]'
    case 'document':
      return '[documento]'
  }
}

export async function POST(request: NextRequest, { params }: { params: { conversationId: string } }) {
  if (!UUID.test(params.conversationId)) return jsonError('Conversa não encontrada.', 404)

  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return jsonError('Sua sessão expirou. Entre novamente.', 401)

  let formData: FormData
  try {
    formData = await request.formData()
  } catch {
    return jsonError('Não foi possível ler o anexo. Tente de novo.', 400)
  }
  const file = formData.get('file')
  const caption = String(formData.get('caption') ?? '').trim()

  if (!(file instanceof File)) return jsonError('Escolha um arquivo para enviar.', 400)
  if (file.size <= 0) return jsonError('O arquivo está vazio.', 400)
  if (file.size > MAX_MEDIA_BYTES) return jsonError('Envie arquivos de até 25 MB.', 413)
  if (caption.length > MAX_CAPTION) return jsonError('A legenda pode ter no máximo 1.024 caracteres.', 400)

  const classified = classifyUpload({ name: file.name, type: file.type })
  if (!classified) {
    return jsonError('Tipo de arquivo não aceito pelo WhatsApp. Envie imagem JPG/PNG, vídeo MP4, áudio ou documento (PDF, Word, Excel, PowerPoint, TXT, CSV).', 415)
  }

  // A conversa precisa ser acessível ao usuário (RLS) antes de usar a chave de serviço.
  const { data: conversation } = await supabase
    .from('conversations')
    .select('id, workspace_id, provider, provider_contact_ref, provider_thread_id, channel_connection_id')
    .eq('id', params.conversationId)
    .maybeSingle()
  if (!conversation) return jsonError('Conversa não encontrada.', 404)

  const isWaha = conversation.provider === 'whatsapp_waha'
  if (conversation.provider !== 'whatsapp_cloud' && !isWaha) {
    return jsonError('Por enquanto, anexos só podem ser enviados pelo WhatsApp.', 400)
  }

  const service = createServiceClient()
  const { data: connection } = await service
    .from('channel_connections')
    .select('status, access_token, external_config')
    .eq('id', conversation.channel_connection_id)
    .eq('workspace_id', conversation.workspace_id)
    .maybeSingle()

  if (!connection || connection.status !== 'connected') {
    return jsonError('O canal do WhatsApp está desconectado. Peça a um administrador para reconectar em Configurações → Canais.', 409)
  }

  const config = connection.external_config
  const configRecord = config && typeof config === 'object' && !Array.isArray(config) ? config : {}
  const phoneNumberId = typeof configRecord.phoneNumberId === 'string' ? configRecord.phoneNumberId : ''
  const accessToken = connection.access_token ?? ''
  const wahaSession = typeof configRecord.sessionName === 'string' ? configRecord.sessionName : ''
  const wahaChatId = isWaha ? wahaChatIdOf(conversation) : null

  if (isWaha) {
    if (!wahaSession || !wahaChatId) return jsonError(WAHA_DISCONNECTED_MESSAGE, 409)
  } else {
    if (!accessToken || !phoneNumberId) {
      return jsonError('O canal do WhatsApp está com a configuração incompleta. Peça a um administrador para reconectar.', 409)
    }

    // Janela de 24h também no servidor (a tela pode estar desatualizada). Só vale para o WhatsApp oficial.
    const { data: lastInbound } = await service
      .from('messages')
      .select('provider_timestamp')
      .eq('conversation_id', conversation.id)
      .eq('direction', 'inbound')
      .order('provider_timestamp', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (!isSessionWindowOpen(lastInbound?.provider_timestamp)) {
      return jsonError('Fora da janela de 24h. Envie um modelo aprovado para reabrir a conversa antes de mandar anexos.', 409)
    }
  }

  const { kind, mime } = classified
  const messageId = randomUUID()
  const displayName = cleanDisplayFilename(file.name, `${kind}-${messageId.slice(0, 8)}`)
  const storagePath = buildUploadPath({
    workspaceId: conversation.workspace_id,
    conversationId: conversation.id,
    kind,
    messageId,
    filename: storageSafeFilename(displayName, `${kind}-${messageId.slice(0, 8)}`),
  })

  if (!(await ensureMediaBucket(service))) return jsonError('Não foi possível salvar o anexo agora. Tente de novo.', 503)

  const fileBuffer = Buffer.from(await file.arrayBuffer())
  const { error: uploadError } = await service.storage
    .from(MEDIA_BUCKET)
    .upload(storagePath, fileBuffer, { contentType: mime, upsert: false })
  if (uploadError) {
    console.error('[Conversation Media Send] Falha no upload', uploadError.message)
    return jsonError('Não foi possível salvar o anexo. Tente de novo.', 500)
  }

  const removeUpload = () => service.storage.from(MEDIA_BUCKET).remove([storagePath]).catch(() => undefined)

  let providerMessageId: string | null = null

  if (isWaha && wahaChatId) {
    // WhatsApp por QR code: o arquivo vai direto para o servidor WAHA.
    try {
      providerMessageId = await sendWahaFile({
        session: wahaSession,
        chatId: wahaChatId,
        file: { kind, mimetype: mime, filename: displayName, data: fileBuffer.toString('base64'), caption: kind === 'audio' ? null : caption },
      })
    } catch (error) {
      await removeUpload()
      console.error('[Conversation Media Send] O WAHA recusou o anexo', error instanceof WahaError ? error.code : 'erro')
      // Prazo esgotado: o anexo pode ter saído. Não devolve erro, senão a tela
      // devolve o arquivo à caixa e um novo clique manda duas vezes ao cliente.
      // Se saiu, ele aparece sozinho na conversa pelo eco do WhatsApp.
      if (error instanceof WahaError && error.timedOut) {
        return NextResponse.json(
          { warning: 'O WhatsApp demorou para confirmar o anexo. Espere um minuto: se ele não aparecer na conversa, envie de novo.' },
          { status: 202, headers: { 'Cache-Control': 'no-store' } }
        )
      }
      return jsonError(describeWahaSendFailure(error, 'Não foi possível enviar o anexo pelo WhatsApp.'), 502)
    }
  } else {
    const { data: signedData } = await service.storage.from(MEDIA_BUCKET).createSignedUrl(storagePath, 60 * 60)
    if (!signedData?.signedUrl) {
      await removeUpload()
      return jsonError('Não foi possível preparar o anexo para envio. Tente de novo.', 500)
    }

    const mediaPayload: Record<string, unknown> = { link: signedData.signedUrl }
    if (kind !== 'audio' && caption) mediaPayload.caption = caption
    if (kind === 'document') mediaPayload.filename = displayName

    try {
      const response = await sendWhatsappCloudMessagePayload(accessToken, phoneNumberId, {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: conversation.provider_thread_id,
        type: kind,
        [kind]: mediaPayload,
      })
      providerMessageId = response.messages?.[0]?.id ?? null
    } catch (error) {
      await removeUpload()
      console.error('[Conversation Media Send] A Meta recusou o anexo')
      return jsonError(describeSendFailure(error, 'Não foi possível enviar o anexo pelo WhatsApp.'), 502)
    }
  }

  // A partir daqui o anexo JÁ foi enviado: não devolvemos erro (o usuário reenviaria em duplicidade).
  // Documento: nome do arquivo na 1ª linha e legenda (se houver) embaixo.
  const content = kind === 'document' ? (caption ? `${displayName}\n${caption}` : displayName) : caption || mediaPreviewLabel(kind)
  const now = new Date().toISOString()
  const outbound = {
    id: messageId,
    content,
    content_type: kind,
    conversation_id: conversation.id,
    direction: 'outbound' as const,
    media_url: `${STORAGE_REF_PREFIX}${storagePath}`,
    provider_message_id: providerMessageId ?? `out_${messageId}`,
    provider_timestamp: now,
    sender_id: user.id,
    sender_type: 'agent' as const,
    status: 'sent' as const,
    workspace_id: conversation.workspace_id,
  }
  let { error: messageError } = await service.from('messages').insert(outbound)
  if (messageError?.code === '23505' && providerMessageId) {
    // O eco do provedor gravou esta mensagem antes (sem o atendente e sem o
    // nosso arquivo): troca pelo registro completo.
    await service
      .from('messages')
      .delete()
      .eq('conversation_id', conversation.id)
      .eq('provider_message_id', providerMessageId)
      .is('sender_id', null)
    messageError = (await service.from('messages').insert(outbound)).error
  }
  if (messageError) {
    console.error('[Conversation Media Send] Anexo enviado, mas não gravado no histórico', messageError.code)
  }

  await service
    .from('conversations')
    .update({ last_message_at: now, last_message_preview: content })
    .eq('id', conversation.id)
    .eq('workspace_id', conversation.workspace_id)

  return NextResponse.json({
    ok: true,
    messageId,
    warning: messageError ? 'O anexo foi enviado, mas pode demorar a aparecer no histórico.' : undefined,
  })
}
