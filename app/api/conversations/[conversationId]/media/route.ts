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
import type { Database } from '@/types/supabase'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/*
 * Envio de anexo em dois passos, para o arquivo nunca passar pelo servidor do
 * app (a hospedagem recusa requisições acima de ~4,5 MB, e o WhatsApp aceita
 * até 25 MB):
 *   1. { step: 'prepare', name, type, size } → confere a conversa e o canal e
 *      devolve um endereço de upload de uso único no Storage.
 *   2. O navegador sobe o arquivo direto para o Storage.
 *   3. { step: 'send', path, name, type, caption } → confere o arquivo que
 *      chegou e o envia pelo WhatsApp.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAX_CAPTION = 1024
const UNSUPPORTED_TYPE =
  'Tipo de arquivo não aceito pelo WhatsApp. Envie imagem JPG/PNG, vídeo MP4, áudio ou documento (PDF, Word, Excel, PowerPoint, TXT, CSV).'
const UPLOAD_MISSING = 'O arquivo não chegou. Tente enviar de novo.'
let mediaBucketReady = false

type ServiceClient = ReturnType<typeof createServiceClient>
type ServerClient = Awaited<ReturnType<typeof createClient>>

type ConversationRow = Pick<
  Database['public']['Tables']['conversations']['Row'],
  'id' | 'workspace_id' | 'provider' | 'provider_contact_ref' | 'provider_thread_id' | 'channel_connection_id'
>

type SendTarget = {
  conversation: ConversationRow
  isWaha: boolean
  wahaSession: string
  wahaChatId: string | null
  accessToken: string
  phoneNumberId: string
}

function jsonError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status, headers: { 'Cache-Control': 'no-store' } })
}

async function ensureMediaBucket(service: ServiceClient) {
  if (mediaBucketReady) return true
  const { error } = await service.storage.createBucket(MEDIA_BUCKET, { public: false, fileSizeLimit: MAX_MEDIA_BYTES })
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

function readString(value: unknown, max: number) {
  return typeof value === 'string' ? value.slice(0, max) : ''
}

/** Nome mostrado e caminho no Storage de um anexo, sempre calculados aqui (nunca vindos do navegador). */
function uploadLocation(conversation: ConversationRow, kind: MediaKind, messageId: string, name: string) {
  const fallback = `${kind}-${messageId.slice(0, 8)}`
  const displayName = cleanDisplayFilename(name, fallback)
  const storagePath = buildUploadPath({
    workspaceId: conversation.workspace_id,
    conversationId: conversation.id,
    kind,
    messageId,
    filename: storageSafeFilename(displayName, fallback),
  })
  return { displayName, storagePath }
}

/** A conversa, lida com o acesso do próprio usuário (RLS), antes de qualquer uso da chave de serviço. */
async function loadConversation(
  supabase: ServerClient,
  conversationId: string
): Promise<{ conversation: ConversationRow } | { error: NextResponse }> {
  const { data: conversation } = await supabase
    .from('conversations')
    .select('id, workspace_id, provider, provider_contact_ref, provider_thread_id, channel_connection_id')
    .eq('id', conversationId)
    .maybeSingle()
  if (!conversation) return { error: jsonError('Conversa não encontrada.', 404) }
  if (conversation.provider !== 'whatsapp_cloud' && conversation.provider !== 'whatsapp_waha') {
    return { error: jsonError('Por enquanto, anexos só podem ser enviados pelo WhatsApp.', 400) }
  }
  return { conversation }
}

/** Confere o canal da conversa. Devolve o destino do envio ou a resposta de erro. */
async function loadSendTarget(
  service: ServiceClient,
  conversation: ConversationRow
): Promise<{ target: SendTarget } | { error: NextResponse }> {
  const isWaha = conversation.provider === 'whatsapp_waha'

  const { data: connection } = await service
    .from('channel_connections')
    .select('status, access_token, external_config')
    .eq('id', conversation.channel_connection_id)
    .eq('workspace_id', conversation.workspace_id)
    .maybeSingle()

  if (!connection || connection.status !== 'connected') {
    return {
      error: jsonError('O canal do WhatsApp está desconectado. Peça a um administrador para reconectar em Configurações → Canais.', 409),
    }
  }

  const config = connection.external_config
  const configRecord = config && typeof config === 'object' && !Array.isArray(config) ? config : {}
  const phoneNumberId = typeof configRecord.phoneNumberId === 'string' ? configRecord.phoneNumberId : ''
  const accessToken = connection.access_token ?? ''
  const wahaSession = typeof configRecord.sessionName === 'string' ? configRecord.sessionName : ''
  const wahaChatId = isWaha ? wahaChatIdOf(conversation) : null

  if (isWaha) {
    if (!wahaSession || !wahaChatId) return { error: jsonError(WAHA_DISCONNECTED_MESSAGE, 409) }
  } else {
    if (!accessToken || !phoneNumberId) {
      return { error: jsonError('O canal do WhatsApp está com a configuração incompleta. Peça a um administrador para reconectar.', 409) }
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
      return { error: jsonError('Fora da janela de 24h. Envie um modelo aprovado para reabrir a conversa antes de mandar anexos.', 409) }
    }
  }

  return { target: { conversation, isWaha, wahaSession, wahaChatId, accessToken, phoneNumberId } }
}

export async function POST(request: NextRequest, { params }: { params: { conversationId: string } }) {
  if (!UUID.test(params.conversationId)) return jsonError('Conversa não encontrada.', 404)

  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return jsonError('Sua sessão expirou. Entre novamente.', 401)

  let body: Record<string, unknown>
  try {
    const parsed: unknown = await request.json()
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('corpo inválido')
    body = parsed as Record<string, unknown>
  } catch {
    return jsonError('Não foi possível ler o anexo. Tente de novo.', 400)
  }

  const step = body.step
  if (step !== 'prepare' && step !== 'send') return jsonError('Não foi possível ler o anexo. Tente de novo.', 400)

  const name = readString(body.name, 500)
  const classified = classifyUpload({ name, type: readString(body.type, 200) })
  if (!classified) return jsonError(UNSUPPORTED_TYPE, 415)
  const { kind, mime } = classified

  const found = await loadConversation(supabase, params.conversationId)
  if ('error' in found) return found.error
  const { conversation } = found
  const service = createServiceClient()

  // ---------------------------------------------------------------------------
  // Passo 1: endereço de upload de uso único.
  // ---------------------------------------------------------------------------
  if (step === 'prepare') {
    const size = typeof body.size === 'number' ? body.size : Number.NaN
    if (!Number.isFinite(size) || size <= 0) return jsonError('O arquivo está vazio.', 400)
    if (size > MAX_MEDIA_BYTES) return jsonError('Envie arquivos de até 25 MB.', 413)
    if (readString(body.caption, MAX_CAPTION * 4).trim().length > MAX_CAPTION) {
      return jsonError('A legenda pode ter no máximo 1.024 caracteres.', 400)
    }

    // Canal e janela de 24h antes do upload: o usuário não sobe 25 MB à toa.
    const channel = await loadSendTarget(service, conversation)
    if ('error' in channel) return channel.error

    if (!(await ensureMediaBucket(service))) return jsonError('Não foi possível salvar o anexo agora. Tente de novo.', 503)

    const { storagePath } = uploadLocation(conversation, kind, randomUUID(), name)
    const { data: signed, error: signError } = await service.storage.from(MEDIA_BUCKET).createSignedUploadUrl(storagePath)
    if (signError || !signed?.token) {
      console.error('[Conversation Media Send] Falha ao preparar o upload', signError?.message ?? 'sem token')
      return jsonError('Não foi possível preparar o anexo. Tente de novo.', 500)
    }
    return NextResponse.json(
      { path: storagePath, token: signed.token, contentType: mime },
      { headers: { 'Cache-Control': 'no-store' } }
    )
  }

  // ---------------------------------------------------------------------------
  // Passo 3: conferir o arquivo que chegou e enviar.
  // ---------------------------------------------------------------------------
  // O caminho só vale se for exatamente o que o passo 1 montaria para esta
  // conversa, este tipo e este nome (o id da mensagem vem dele).
  const path = readString(body.path, 1000)
  const messageId = path.split('/')[3] ?? ''
  if (!UUID.test(messageId)) return jsonError(UPLOAD_MISSING, 400)
  const { displayName, storagePath } = uploadLocation(conversation, kind, messageId, name)
  if (path !== storagePath) return jsonError(UPLOAD_MISSING, 400)

  // Pedido repetido depois do envio (nova tentativa da rede, chamada manual):
  // não manda de novo. Dois pedidos exatamente ao mesmo tempo ainda passariam;
  // a tela trava o botão enquanto envia.
  const { data: alreadySent } = await service
    .from('messages')
    .select('id')
    .eq('id', messageId)
    .eq('conversation_id', conversation.id)
    .maybeSingle()
  if (alreadySent) return NextResponse.json({ ok: true, messageId })

  // Daqui em diante, desistir apaga o arquivo: uma nova tentativa sobe outro.
  const removeUpload = () => service.storage.from(MEDIA_BUCKET).remove([storagePath]).catch(() => undefined)

  const caption = readString(body.caption, MAX_CAPTION * 4).trim()
  if (caption.length > MAX_CAPTION) {
    await removeUpload()
    return jsonError('A legenda pode ter no máximo 1.024 caracteres.', 400)
  }

  const channel = await loadSendTarget(service, conversation)
  if ('error' in channel) {
    await removeUpload()
    return channel.error
  }
  const target = channel.target

  const { data: stored } = await service.storage.from(MEDIA_BUCKET).download(storagePath)
  if (!stored) return jsonError(UPLOAD_MISSING, 400)
  if (stored.size <= 0) {
    await removeUpload()
    return jsonError('O arquivo está vazio.', 400)
  }
  if (stored.size > MAX_MEDIA_BYTES) {
    await removeUpload()
    return jsonError('Envie arquivos de até 25 MB.', 413)
  }
  const fileBuffer = Buffer.from(await stored.arrayBuffer())

  // O tipo gravado no Storage vem do navegador; o que vale é o que conferimos aqui.
  const storedType = (stored.type || '').split(';')[0].trim().toLowerCase()
  if (storedType !== mime) {
    const { error: retypeError } = await service.storage
      .from(MEDIA_BUCKET)
      .update(storagePath, fileBuffer, { contentType: mime, upsert: true })
    if (retypeError) {
      console.error('[Conversation Media Send] Falha ao corrigir o tipo do anexo', retypeError.message)
      await removeUpload()
      return jsonError('Não foi possível salvar o anexo. Tente de novo.', 500)
    }
  }

  let providerMessageId: string | null = null

  if (target.isWaha && target.wahaChatId) {
    // WhatsApp por QR code: o arquivo vai direto para o servidor WAHA.
    try {
      providerMessageId = await sendWahaFile({
        session: target.wahaSession,
        chatId: target.wahaChatId,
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
      const response = await sendWhatsappCloudMessagePayload(target.accessToken, target.phoneNumberId, {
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
