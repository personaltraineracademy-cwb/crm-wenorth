import { NextRequest, NextResponse } from 'next/server'
import {
  fetchWhatsappCloudMediaUrl,
  parseWhatsappCloudMediaReference,
} from '@/lib/channels/whatsapp-cloud'
import {
  MAX_MEDIA_BYTES,
  MEDIA_BUCKET,
  MediaFetchError,
  buildCachePath,
  buildLegacyCachePath,
  cleanDisplayFilename,
  withTypeExtension,
  contentDisposition,
  fetchProviderMedia,
  isAllowedMediaUrl,
  isStorageReference,
  isValidMetaMediaId,
  parseOwnedStoragePath,
  safeServeType,
  type MediaProvider,
} from '@/lib/channels/media'
import { createServiceClient } from '@/lib/supabase/service'
import { createClient } from '@/lib/supabase/server'
import { downloadWahaFile, getWahaMessage } from '@/lib/waha/client'
import { extractWahaMessage, parseWahaMediaReference } from '@/lib/waha/payload'
import { wahaChatIdOf } from '@/lib/waha/send'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MEDIA_LABELS = new Set(['[imagem]', '[audio]', '[video]', '[documento]'])
/** Acima disto o arquivo é entregue por link temporário do Storage, não pelo servidor. */
const PROXY_MAX_BYTES = 4 * 1024 * 1024
const SIGNED_URL_SECONDS = 60 * 60
let mediaBucketReady = false

function jsonError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status, headers: { 'Cache-Control': 'no-store' } })
}

async function ensureMediaBucket(service: ReturnType<typeof createServiceClient>) {
  if (mediaBucketReady) return
  const { error } = await service.storage.createBucket(MEDIA_BUCKET, { public: false })
  if (error && !/already exists/i.test(error.message)) {
    console.warn('[Message Media] Bucket de mídia indisponível')
    return
  }
  mediaBucketReady = true
}

function buildHeaders(o: { contentType: string; download: boolean; filename: string; length: number }) {
  const headers = new Headers()
  headers.set('Cache-Control', 'private, max-age=300')
  headers.set('Content-Type', o.contentType)
  headers.set('Content-Length', String(o.length))
  headers.set('X-Content-Type-Options', 'nosniff')
  // Mesmo que algo passe pelo filtro de tipo, o navegador não executa nada desta resposta.
  headers.set('Content-Security-Policy', "default-src 'none'; img-src 'self'; media-src 'self'; sandbox")
  headers.set('Content-Disposition', contentDisposition(o.download ? 'attachment' : 'inline', o.filename))
  return headers
}

function isMediaProvider(value: string): value is MediaProvider {
  return value === 'whatsapp_cloud' || value === 'whatsapp_zapi' || value === 'instagram'
}

export async function GET(request: NextRequest, { params }: { params: { messageId: string } }) {
  if (!UUID.test(params.messageId)) return jsonError('Mídia não encontrada.', 404)

  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return jsonError('Sua sessão expirou. Entre novamente.', 401)

  // 1. A mensagem e a conversa precisam ser visíveis para o usuário (RLS) antes de
  //    qualquer coisa com a chave de serviço.
  const { data: message } = await supabase
    .from('messages')
    .select('id, conversation_id, workspace_id, content_type, content, media_url')
    .eq('id', params.messageId)
    .maybeSingle()
  if (!message || !message.media_url || message.content_type === 'text') {
    return jsonError('Mídia não encontrada.', 404)
  }

  const { data: conversation } = await supabase
    .from('conversations')
    .select('id, channel_connection_id, provider, provider_contact_ref, provider_thread_id, workspace_id')
    .eq('id', message.conversation_id)
    .eq('workspace_id', message.workspace_id)
    .maybeSingle()
  const isWaha = conversation?.provider === 'whatsapp_waha'
  if (!conversation || (!isWaha && !isMediaProvider(conversation.provider))) return jsonError('Mídia não encontrada.', 404)
  const download = request.nextUrl.searchParams.get('download') === '1'
  // Documento guarda "nome do arquivo" na 1ª linha e a legenda embaixo.
  const contentText = message.content?.trim().split('\n')[0]?.trim() ?? ''
  const filename = cleanDisplayFilename(
    contentText && !MEDIA_LABELS.has(contentText.toLowerCase()) && message.content_type === 'document' ? contentText : null,
    `${message.content_type}-${message.id.slice(0, 8)}`
  )

  const service = createServiceClient()

  // `storedPath`: onde o arquivo está no nosso Storage. Arquivo grande não volta
  // pelo servidor do app (a hospedagem limita a resposta a ~4,5 MB): o navegador
  // recebe um link temporário e baixa direto do Storage.
  const serve = async (body: Buffer | Blob, upstreamType: string | null, length: number, storedPath: string | null) => {
    const { contentType, forceDownload } = safeServeType(message.content_type, upstreamType)
    const servedName = withTypeExtension(filename, contentType)
    if (length > PROXY_MAX_BYTES) {
      // Sem cópia no Storage (falha passageira ao guardar), não há como entregar
      // um arquivo grande: melhor pedir nova tentativa do que estourar o limite.
      if (!storedPath) return jsonError('Não foi possível carregar esta mídia agora. Tente de novo em instantes.', 503)
      const { data: signed } = await service.storage.from(MEDIA_BUCKET).createSignedUrl(storedPath, SIGNED_URL_SECONDS)
      if (!signed?.signedUrl) return jsonError('Não foi possível carregar a mídia.', 502)
      // O nome do download vai codificado uma só vez (a opção `download` da
      // biblioteca codifica duas vezes e estraga acentos).
      const target = download || forceDownload ? `${signed.signedUrl}&download=${encodeURIComponent(servedName)}` : signed.signedUrl
      return NextResponse.redirect(target, { status: 302, headers: { 'Cache-Control': 'private, max-age=60' } })
    }
    const payload: BodyInit = body instanceof Blob ? body : new Uint8Array(body)
    return new Response(payload, {
      headers: buildHeaders({ contentType, download: download || forceDownload, filename: servedName, length }),
      status: 200,
    })
  }

  // 2. Arquivo no nosso Storage: só se o caminho for desta mensagem, deste workspace.
  if (isStorageReference(message.media_url)) {
    const ownedPath = parseOwnedStoragePath(message.media_url, message)
    if (!ownedPath) return jsonError('Mídia não encontrada.', 404)
    const { data: file } = await service.storage.from(MEDIA_BUCKET).download(ownedPath)
    if (!file) return jsonError('Mídia não encontrada.', 404)
    return serve(file, file.type || null, file.size, ownedPath)
  }

  // 3. Cache de mídia recebida (caminho calculado por nós, nunca vindo da mensagem).
  for (const cachePath of [buildCachePath(message), buildLegacyCachePath(message)]) {
    const { data: cached } = await service.storage.from(MEDIA_BUCKET).download(cachePath)
    if (cached) return serve(cached, cached.type || null, cached.size, cachePath)
  }

  // 4. WhatsApp por QR code: o arquivo é copiado para o nosso Storage quando a
  //    mensagem chega. Se a cópia falhou, pedimos de novo ao WAHA pelo id da mensagem.
  if (isWaha) {
    const shortId = parseWahaMediaReference(message.media_url)
    const chatId = wahaChatIdOf(conversation)
    if (!shortId || !chatId) return jsonError('Mídia não encontrada.', 404)

    const { data: connection } = await service
      .from('channel_connections')
      .select('status, external_config')
      .eq('id', conversation.channel_connection_id)
      .eq('workspace_id', conversation.workspace_id)
      .maybeSingle()
    const config = connection?.external_config
    const session =
      config && typeof config === 'object' && !Array.isArray(config) && typeof config.sessionName === 'string' ? config.sessionName : null
    if (!connection || connection.status !== 'connected' || !session) {
      return jsonError('O WhatsApp está desconectado e esta mídia não foi guardada a tempo.', 424)
    }

    let file: { body: Buffer; contentType: string | null }
    let mimetype: string | null = null
    try {
      const media = extractWahaMessage(await getWahaMessage(session, chatId, shortId))?.media
      if (!media?.url || media.failed) return jsonError('Esta mídia não está mais disponível no WhatsApp.', 404)
      mimetype = media.mimetype
      file = await downloadWahaFile(media.url)
    } catch {
      console.error('[Message Media] O WAHA não devolveu a mídia', message.id)
      return jsonError('Não foi possível carregar a mídia.', 502)
    }

    let cachedPath: string | null = null
    try {
      await ensureMediaBucket(service)
      const { contentType } = safeServeType(message.content_type, mimetype ?? file.contentType)
      const { error } = await service.storage.from(MEDIA_BUCKET).upload(buildCachePath(message), file.body, { contentType, upsert: true })
      if (!error) cachedPath = buildCachePath(message)
    } catch {
      console.warn('[Message Media] Não foi possível guardar a mídia em cache', message.id)
    }
    return serve(file.body, mimetype ?? file.contentType, file.body.byteLength, cachedPath)
  }

  // 5. Buscar no provedor (Meta e Z-API).
  if (!isMediaProvider(conversation.provider)) return jsonError('Mídia não encontrada.', 404)
  const provider = conversation.provider
  let sourceUrl: string | null = null
  let bearerToken: string | null = null
  const metaMediaId = parseWhatsappCloudMediaReference(message.media_url)

  if (metaMediaId !== null) {
    if (provider !== 'whatsapp_cloud' || !isValidMetaMediaId(metaMediaId)) return jsonError('Mídia não encontrada.', 404)

    const { data: connection } = await service
      .from('channel_connections')
      .select('access_token')
      .eq('id', conversation.channel_connection_id)
      .eq('workspace_id', conversation.workspace_id)
      .maybeSingle()
    if (!connection?.access_token) return jsonError('O canal do WhatsApp está desconectado.', 424)

    try {
      sourceUrl = await fetchWhatsappCloudMediaUrl(connection.access_token, metaMediaId)
    } catch {
      console.error('[Message Media] A Graph API não devolveu a mídia', message.id)
      return jsonError('Não foi possível carregar a mídia.', 502)
    }
    // O token só vai para a URL que a própria Meta devolveu, e só se for host da Meta.
    if (!sourceUrl || !isAllowedMediaUrl(sourceUrl, 'whatsapp_cloud')) return jsonError('Não foi possível carregar a mídia.', 502)
    bearerToken = connection.access_token
  } else if (provider !== 'whatsapp_cloud' && isAllowedMediaUrl(message.media_url, provider)) {
    // Instagram e Z-API: URL pública do próprio provedor, sem token.
    sourceUrl = message.media_url
  } else {
    return jsonError('Mídia não encontrada.', 404)
  }

  let fetched: { body: Buffer; contentType: string | null }
  try {
    fetched = await fetchProviderMedia(sourceUrl, { provider, bearerToken })
  } catch (error) {
    const status = error instanceof MediaFetchError ? error.status : 502
    return jsonError(
      status === 413 ? 'Arquivo maior que 25 MB.' : status === 404 ? 'Mídia não encontrada.' : 'Não foi possível carregar a mídia.',
      status === 400 ? 404 : status
    )
  }

  let cachedPath: string | null = null
  if (fetched.body.byteLength <= MAX_MEDIA_BYTES) {
    try {
      await ensureMediaBucket(service)
      const { contentType } = safeServeType(message.content_type, fetched.contentType)
      const { error } = await service.storage.from(MEDIA_BUCKET).upload(buildCachePath(message), fetched.body, { contentType, upsert: true })
      if (!error) cachedPath = buildCachePath(message)
    } catch {
      console.warn('[Message Media] Não foi possível guardar a mídia em cache', message.id)
    }
  }

  return serve(fetched.body, fetched.contentType, fetched.body.byteLength, cachedPath)
}
