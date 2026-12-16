/**
 * Mídia das conversas: regras de segurança comuns às rotas de envio e de leitura.
 *
 * - Só buscamos mídia em domínios conhecidos de cada provedor (lista fixa), por https,
 *   sem seguir redirecionamento para fora da lista, com limite de tempo e de tamanho.
 * - O token do WhatsApp Cloud só vai junto quando a URL veio da própria Graph API e
 *   o host é da Meta.
 * - Caminho no Storage sempre preso ao workspace e à mensagem (que pertence à conversa).
 * - Nome de arquivo e tipo validados; cabeçalho Content-Disposition aceita acento e emoji.
 */

export const MEDIA_BUCKET = 'message-media'
export const STORAGE_REF_PREFIX = `pipeflow-storage://${MEDIA_BUCKET}/`
export const MAX_MEDIA_BYTES = 25 * 1024 * 1024
export const MEDIA_FETCH_TIMEOUT_MS = 20_000
const MAX_REDIRECTS = 3

export type MediaKind = 'image' | 'audio' | 'video' | 'document'
export type MediaProvider = 'whatsapp_cloud' | 'whatsapp_zapi' | 'instagram'

/** Domínios (e subdomínios) de onde cada provedor serve mídia. */
const PROVIDER_MEDIA_HOSTS: Record<MediaProvider, string[]> = {
  // A Graph API devolve URLs em lookaside.fbsbx.com; a CDN da Meta usa fbcdn.net.
  whatsapp_cloud: ['fbsbx.com', 'fbcdn.net', 'whatsapp.net'],
  // Anexos de DM chegam por lookaside.fbsbx.com ou pelas CDNs do Instagram/Facebook.
  instagram: ['fbsbx.com', 'fbcdn.net', 'cdninstagram.com'],
  // Z-API hospeda a mídia recebida no próprio domínio.
  whatsapp_zapi: ['z-api.io'],
}

/** Hosts extras da Z-API, configuráveis sem mudar código (lista separada por vírgula). */
function extraZapiHosts(): string[] {
  return (process.env.ZAPI_MEDIA_HOSTS ?? '')
    .split(',')
    .map((host) => host.trim().toLowerCase())
    .filter((host) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(host))
}

function hostMatches(hostname: string, allowed: string) {
  return hostname === allowed || hostname.endsWith(`.${allowed}`)
}

export function isAllowedMediaUrl(value: string, provider: MediaProvider): boolean {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return false
  }
  if (url.protocol !== 'https:') return false
  if (url.username || url.password) return false
  if (url.port && url.port !== '443') return false

  const hostname = url.hostname.toLowerCase()
  const allowed = provider === 'whatsapp_zapi'
    ? [...PROVIDER_MEDIA_HOSTS.whatsapp_zapi, ...extraZapiHosts()]
    : PROVIDER_MEDIA_HOSTS[provider]
  return allowed.some((domain) => hostMatches(hostname, domain))
}

/** ID de mídia da Meta: só dígitos. Evita que um ID forjado mude o caminho da Graph API. */
export function isValidMetaMediaId(value: string | null | undefined): value is string {
  return typeof value === 'string' && /^\d{1,40}$/.test(value)
}

export class MediaFetchError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.name = 'MediaFetchError'
    this.status = status
  }
}

/**
 * Baixa mídia de um provedor com as travas acima. Devolve o conteúdo inteiro
 * (no máximo MAX_MEDIA_BYTES) e o tipo informado pela origem.
 */
export async function fetchProviderMedia(
  initialUrl: string,
  options: { provider: MediaProvider; bearerToken?: string | null }
): Promise<{ body: Buffer; contentType: string | null }> {
  let currentUrl = initialUrl
  const originalHost = (() => {
    try {
      return new URL(initialUrl).hostname
    } catch {
      return ''
    }
  })()

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    if (!isAllowedMediaUrl(currentUrl, options.provider)) {
      throw new MediaFetchError('Endereço de mídia não permitido', 400)
    }

    const headers: Record<string, string> = {}
    // O token nunca sai do host original da Meta (nem em redirecionamento).
    if (options.bearerToken && new URL(currentUrl).hostname === originalHost) {
      headers.Authorization = `Bearer ${options.bearerToken}`
    }

    let response: Response
    try {
      response = await fetch(currentUrl, {
        headers,
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(MEDIA_FETCH_TIMEOUT_MS),
      })
    } catch {
      throw new MediaFetchError('O provedor não respondeu a tempo', 504)
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location')
      if (!location) throw new MediaFetchError('Redirecionamento inválido', 502)
      currentUrl = new URL(location, currentUrl).toString()
      continue
    }

    if (!response.ok || !response.body) {
      throw new MediaFetchError('Falha ao baixar a mídia', response.status === 404 ? 404 : 502)
    }

    const declared = Number(response.headers.get('content-length') ?? '')
    if (Number.isFinite(declared) && declared > MAX_MEDIA_BYTES) {
      throw new MediaFetchError('Arquivo maior que 25 MB', 413)
    }

    const reader = response.body.getReader()
    const chunks: Uint8Array[] = []
    let total = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > MAX_MEDIA_BYTES) {
        await reader.cancel().catch(() => {})
        throw new MediaFetchError('Arquivo maior que 25 MB', 413)
      }
      chunks.push(value)
    }

    return {
      body: Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))),
      contentType: response.headers.get('content-type'),
    }
  }

  throw new MediaFetchError('Redirecionamentos demais', 502)
}

// ---------------------------------------------------------------------------
// Tipos de arquivo
// ---------------------------------------------------------------------------

const SAFE_DOCUMENT_TYPES = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain',
  'text/csv',
])

/** Tipos aceitos no envio pelo WhatsApp Cloud (lista da Meta, sem SVG nem HTML). */
const SENDABLE_TYPES: Record<MediaKind, Set<string>> = {
  image: new Set(['image/jpeg', 'image/png']),
  video: new Set(['video/mp4', 'video/3gpp']),
  audio: new Set(['audio/aac', 'audio/mp4', 'audio/mpeg', 'audio/amr', 'audio/ogg']),
  document: SAFE_DOCUMENT_TYPES,
}

const EXTENSION_TYPES: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  mp4: 'video/mp4',
  '3gp': 'video/3gpp',
  aac: 'audio/aac',
  m4a: 'audio/mp4',
  mp3: 'audio/mpeg',
  amr: 'audio/amr',
  ogg: 'audio/ogg',
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  txt: 'text/plain',
  csv: 'text/csv',
}

const TYPE_EXTENSIONS: Record<string, string> = {
  ...Object.fromEntries(Object.entries(EXTENSION_TYPES).filter(([ext]) => ext !== 'jpeg').map(([ext, type]) => [type, ext])),
  'image/gif': 'gif',
  'image/webp': 'webp',
  'video/quicktime': 'mov',
  'video/webm': 'webm',
}

/** Extensão do tipo ("application/pdf" → "pdf"), ou null se o tipo for desconhecido. */
export function extensionForType(type: string | null | undefined): string | null {
  return TYPE_EXTENSIONS[baseMime(type)] ?? null
}

/** Nome sem extensão ganha a do tipo ("segue meu exame" + PDF → "segue meu exame.pdf"). */
export function withTypeExtension(filename: string, type: string | null | undefined): string {
  const ext = extensionForType(type)
  if (!ext || /\.[a-z0-9]{1,5}$/i.test(filename)) return filename
  return `${filename}.${ext}`
}

function baseMime(value: string | null | undefined) {
  return (value ?? '').split(';')[0].trim().toLowerCase()
}

/**
 * Decide o tipo de um anexo enviado pelo usuário. Usa o tipo do navegador e, se
 * vier vazio, a extensão. Devolve null quando o WhatsApp não aceita o arquivo.
 */
export function classifyUpload(file: { name: string; type: string }): { kind: MediaKind; mime: string } | null {
  let mime = baseMime(file.type)
  if (!mime || mime === 'application/octet-stream') {
    const extension = file.name.split('.').pop()?.toLowerCase() ?? ''
    mime = EXTENSION_TYPES[extension] ?? ''
  }
  if (!mime) return null

  for (const kind of ['image', 'video', 'audio', 'document'] as const) {
    if (SENDABLE_TYPES[kind].has(mime)) return { kind, mime }
  }
  return null
}

/**
 * Tipo que devolvemos ao navegador ao servir uma mídia. Nunca repetimos um tipo
 * perigoso da origem (HTML, SVG, JS): o que não for mídia comum vira download.
 */
export function safeServeType(kind: string, upstreamType: string | null | undefined): { contentType: string; forceDownload: boolean } {
  const mime = baseMime(upstreamType)
  const fallback: Record<string, string> = {
    audio: 'audio/mpeg',
    image: 'image/jpeg',
    video: 'video/mp4',
  }

  if (kind === 'image' && /^image\/(jpeg|png|gif|webp)$/.test(mime)) return { contentType: mime, forceDownload: false }
  if (kind === 'audio' && /^audio\/[a-z0-9.+-]+$/.test(mime)) return { contentType: mime, forceDownload: false }
  if (kind === 'video' && /^video\/[a-z0-9.+-]+$/.test(mime)) return { contentType: mime, forceDownload: false }
  if (kind === 'document' && (mime === 'application/pdf' || SAFE_DOCUMENT_TYPES.has(mime))) {
    return { contentType: mime, forceDownload: true }
  }
  if (!mime && fallback[kind]) return { contentType: fallback[kind], forceDownload: false }
  return { contentType: 'application/octet-stream', forceDownload: true }
}

// ---------------------------------------------------------------------------
// Nomes de arquivo
// ---------------------------------------------------------------------------

/** Nome legível (acentos e espaços mantidos), sem caracteres de controle ou de caminho. */
export function cleanDisplayFilename(value: string | null | undefined, fallback: string): string {
  // Nome de arquivo não tem quebra de linha: num documento com legenda
  // ("nome\nlegenda"), vale só a 1ª linha.
  const firstLine = (value ?? '').split(/\r?\n/)[0] ?? ''
  const cleaned = Array.from(firstLine.normalize('NFC'))
    .filter((ch) => {
      const code = ch.charCodeAt(0)
      return code >= 32 && code !== 127 && ch !== '"'
    })
    .join('')
    .replace(/[\\/:*?<>|]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180)
  return cleaned.length > 0 ? cleaned : fallback
}

/** Nome seguro para chave do Storage: só ASCII simples ("Orçamento final.pdf" → "Orcamento_final.pdf"). */
export function storageSafeFilename(value: string, fallback: string): string {
  const ascii = value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[._]+|[._]+$/g, '')
    .slice(0, 120)
  return ascii.length > 0 ? ascii : fallback
}

/** Content-Disposition com nome ASCII de reserva e nome original em UTF-8 (RFC 6266/5987). */
export function contentDisposition(disposition: 'inline' | 'attachment', filename: string): string {
  const ascii = storageSafeFilename(filename, 'arquivo')
  const encoded = encodeURIComponent(filename).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
  return `${disposition}; filename="${ascii}"; filename*=UTF-8''${encoded}`
}

// ---------------------------------------------------------------------------
// Caminhos no Storage
// ---------------------------------------------------------------------------

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Caminho do anexo enviado: <workspace>/<conversa>/<tipo>/<mensagem>/<nome>. */
export function buildUploadPath(o: {
  workspaceId: string
  conversationId: string
  kind: MediaKind
  messageId: string
  filename: string
}) {
  return `${o.workspaceId}/${o.conversationId}/${o.kind}/${o.messageId}/${o.filename}`
}

/** Caminho do cache de mídia recebida: <workspace>/<conversa>/<tipo>/<mensagem>. */
export function buildCachePath(message: { workspace_id: string; conversation_id: string; content_type: string; id: string }) {
  return `${message.workspace_id}/${message.conversation_id}/${message.content_type}/${message.id}`
}

/** Caminho antigo do cache (antes de incluir a conversa). Só leitura. */
export function buildLegacyCachePath(message: { workspace_id: string; content_type: string; id: string }) {
  return `${message.workspace_id}/${message.content_type}/${message.id}`
}

/**
 * Lê a referência "pipeflow-storage://message-media/<caminho>" e só aceita se o
 * caminho for do workspace e da própria mensagem (e da conversa, no formato novo).
 * Qualquer outra coisa (outro workspace, outra mensagem, "..") devolve null.
 */
export function parseOwnedStoragePath(
  value: string | null | undefined,
  message: { workspace_id: string; conversation_id: string; id: string }
): string | null {
  if (!value?.startsWith(STORAGE_REF_PREFIX)) return null
  const path = value.slice(STORAGE_REF_PREFIX.length)
  const parts = path.split('/')
  if (parts.some((part) => part === '' || part === '.' || part === '..')) return null
  if (parts[0] !== message.workspace_id) return null
  if (!UUID.test(message.id)) return null

  const kinds = new Set(['image', 'audio', 'video', 'document'])
  // Formato novo: ws/conversa/tipo/mensagem/nome
  if (parts.length === 5 && parts[1] === message.conversation_id && kinds.has(parts[2]) && parts[3] === message.id) {
    return path
  }
  // Formato antigo: ws/tipo/mensagem/nome
  if (parts.length === 4 && kinds.has(parts[1]) && parts[2] === message.id) {
    return path
  }
  return null
}

export function isStorageReference(value: string | null | undefined) {
  return Boolean(value?.startsWith('pipeflow-storage://'))
}
