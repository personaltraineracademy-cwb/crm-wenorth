/**
 * Leitura dos avisos (webhooks) do WAHA. Só funções puras: não acessam banco
 * nem rede, para poderem ser testadas sozinhas (tests/unit/waha.test.mjs).
 *
 * Formatos conferidos no código do WAHA 2026.11.1 (engine GOWS) e na
 * especificação OpenAPI do projeto.
 */
import crypto from 'crypto'

// ─── Assinatura ───────────────────────────────────────────────────────────────

/**
 * Confere o cabeçalho X-Webhook-Hmac: HMAC-SHA512, em hexadecimal, do corpo
 * exatamente como chegou. Sem segredo, sem cabeçalho ou com outro algoritmo, recusa.
 */
export function verifyWahaSignature(
  rawBody: string,
  signature: string | null | undefined,
  algorithm: string | null | undefined,
  key: string | null | undefined
): boolean {
  if (!key || !signature) return false
  if (algorithm && algorithm.trim().toLowerCase() !== 'sha512') return false
  const provided = signature.trim().toLowerCase()
  if (!/^[a-f0-9]{128}$/.test(provided)) return false

  const expected = crypto.createHmac('sha512', key).update(rawBody, 'utf8').digest('hex')
  return crypto.timingSafeEqual(Buffer.from(provided, 'utf8'), Buffer.from(expected, 'utf8'))
}

// ─── Identificadores ──────────────────────────────────────────────────────────

export type WahaChatKind = 'phone' | 'lid' | 'group' | 'status' | 'newsletter' | 'broadcast' | 'unknown'

/**
 * Deixa o endereço do chat num formato só:
 * - "5511...:12@s.whatsapp.net" → "5511...@c.us" (sem o sufixo do aparelho);
 * - "123:4@lid" → "123@lid".
 */
export function normalizeWahaChatId(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim().toLowerCase()
  const match = /^([^@\s]+)@([a-z.]+)$/.exec(trimmed)
  if (!match) return null
  const user = match[1].split(':')[0]
  const server = match[2] === 's.whatsapp.net' ? 'c.us' : match[2]
  if (!user) return null
  return `${user}@${server}`
}

export function wahaChatKind(chatId: string | null | undefined): WahaChatKind {
  if (!chatId) return 'unknown'
  if (chatId === 'status@broadcast') return 'status'
  if (chatId.endsWith('@c.us')) return /^\d{6,20}@c\.us$/.test(chatId) ? 'phone' : 'unknown'
  if (chatId.endsWith('@lid')) return /^\d{4,30}@lid$/.test(chatId) ? 'lid' : 'unknown'
  if (chatId.endsWith('@g.us')) return 'group'
  if (chatId.endsWith('@newsletter')) return 'newsletter'
  if (chatId.endsWith('@broadcast')) return 'broadcast'
  return 'unknown'
}

/** Telefone (só dígitos) de um endereço "...@c.us"; outros formatos devolvem null. */
export function phoneFromWahaChatId(chatId: string | null | undefined): string | null {
  const normalized = normalizeWahaChatId(chatId)
  return normalized && wahaChatKind(normalized) === 'phone' ? normalized.slice(0, normalized.indexOf('@')) : null
}

export type WahaMessageKey = {
  fromMe: boolean
  chatId: string
  /** Id curto da mensagem no WhatsApp: é o que guardamos, porque o mesmo contato
   *  pode aparecer como telefone num aviso e como LID em outro. */
  shortId: string
}

/** Id completo do WAHA: "{true|false}_{chat}_{id}" (grupos têm um 4º pedaço). */
export function parseWahaMessageId(value: unknown): WahaMessageKey | null {
  if (typeof value !== 'string') return null
  const parts = value.trim().split('_')
  if (parts.length < 3) return null
  if (parts[0] !== 'true' && parts[0] !== 'false') return null
  const chatId = normalizeWahaChatId(parts[1])
  const shortId = parts[2]
  if (!chatId || !/^[A-Za-z0-9.\-]{6,80}$/.test(shortId)) return null
  return { fromMe: parts[0] === 'true', chatId, shortId }
}

/** Id curto válido (vem sozinho nos avisos de mensagem editada e apagada). */
export function isWahaShortId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9.\-]{6,80}$/.test(value)
}

// ─── Mensagem ─────────────────────────────────────────────────────────────────

/** Prefixo do id de uma mensagem cujo envio o WAHA não confirmou a tempo (ver sendMessage). */
export const PENDING_SEND_PREFIX = 'pending_'

export type WahaContentKind = 'text' | 'image' | 'audio' | 'video' | 'document'

export type WahaMedia = {
  /** Endereço do arquivo no WAHA (pode faltar quando o WAHA não baixou). */
  url: string | null
  mimetype: string | null
  filename: string | null
  failed: boolean
}

export type WahaMessage = {
  shortId: string
  chatId: string
  fromMe: boolean
  /** "api" = enviada pelo CRM; "app" = digitada no celular. Só existe em fromMe. */
  source: 'api' | 'app' | null
  /** Instante da mensagem em milissegundos (null quando o aviso não trouxe). */
  timestampMs: number | null
  kind: WahaContentKind
  text: string | null
  media: WahaMedia | null
  pushName: string | null
  /** Telefone (só dígitos) que a engine informa quando o chat veio como LID. */
  phoneHint: string | null
  /** LID ("...@lid") que a engine informa quando o chat veio como telefone. */
  lidHint: string | null
  ack: number | null
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null
}

function kindFromMime(mimetype: string | null): WahaContentKind | null {
  if (!mimetype) return null
  const type = mimetype.toLowerCase()
  if (type.startsWith('image/')) return 'image'
  if (type.startsWith('audio/')) return 'audio'
  if (type.startsWith('video/')) return 'video'
  return 'document'
}

/** Tipo da mídia pelo conteúdo bruto, quando o WAHA não informou o mimetype. */
function kindFromRaw(data: Record<string, unknown> | null): WahaContentKind | null {
  const message = record(data?.Message) ?? record(data?.message)
  if (!message) return null
  const keys = Object.keys(message).map((key) => key.toLowerCase())
  if (keys.some((key) => key.startsWith('imagemessage') || key.startsWith('stickermessage'))) return 'image'
  if (keys.some((key) => key.startsWith('audiomessage') || key.startsWith('pttmessage'))) return 'audio'
  if (keys.some((key) => key.startsWith('videomessage') || key.startsWith('ptvmessage'))) return 'video'
  if (keys.some((key) => key.startsWith('documentmessage') || key.startsWith('documentwithcaptionmessage'))) return 'document'
  return null
}

/**
 * Foto, vídeo ou áudio de "visualização única": o WhatsApp não deixa baixar
 * fora do celular. Vem dentro de "viewOnceMessage..." ou com a marca viewOnce.
 */
function isViewOnce(data: Record<string, unknown> | null): boolean {
  const message = record(data?.Message) ?? record(data?.message)
  if (!message) return false
  return Object.entries(message).some(([key, value]) => {
    if (key.toLowerCase().startsWith('viewonce')) return true
    const inner = record(value)
    return inner?.viewOnce === true || inner?.ViewOnce === true
  })
}

const VIEW_ONCE_TEXT = '👁️ Mídia de visualização única. Abra no celular para ver.'

/** Nome que o contato usa no WhatsApp (o campo muda conforme a engine). */
function pushNameOf(data: Record<string, unknown> | null): string | null {
  const info = record(data?.Info)
  return text(info?.PushName) ?? text(data?.pushName) ?? text(data?.notifyName) ?? null
}

/**
 * O mesmo contato tem dois endereços no WhatsApp: o telefone e o LID. A engine
 * GOWS manda o "outro" endereço em _data.Info.SenderAlt (mensagem recebida) ou
 * RecipientAlt (enviada): o telefone quando o chat veio como LID, e o LID
 * quando o chat veio como telefone.
 */
function altAddressOf(data: Record<string, unknown> | null, fromMe: boolean): string | null {
  const info = record(data?.Info)
  if (!info) return null
  return normalizeWahaChatId(text(fromMe ? info.RecipientAlt : info.SenderAlt))
}

function vcardName(vcard: unknown): string | null {
  if (typeof vcard !== 'string') return null
  const match = /^FN[^:\n]*:(.+)$/im.exec(vcard)
  return match ? text(match[1]) : null
}

/** "Nome: +55 11 98765-9999" (o telefone do cartão, para o atendente não precisar pedir de novo). */
function vcardSummary(vcard: unknown): string | null {
  if (typeof vcard !== 'string') return null
  const name = vcardName(vcard)
  const phones = Array.from(vcard.matchAll(/^(?:item\d+\.)?TEL[^:\n]*:(.+)$/gim))
    .map((m) => text(m[1]?.replace(/[^\d+()\s-]/g, '')))
    .filter((phone): phone is string => Boolean(phone && /\d{6,}/.test(phone.replace(/\D/g, ''))))
  const unique = Array.from(new Set(phones)).slice(0, 3)
  if (!name && unique.length === 0) return null
  return [name ?? 'Sem nome', unique.join(', ')].filter(Boolean).join(': ')
}

function locationText(value: unknown): string | null {
  const location = record(value)
  if (!location) return null
  const latitude = Number(location.latitude)
  const longitude = Number(location.longitude)
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null
  const label = text(location.description) ?? text(location.name) ?? text(location.title)
  const where = `https://maps.google.com/?q=${latitude},${longitude}`
  return label ? `📍 Localização: ${label}\n${where}` : `📍 Localização\n${where}`
}

function timestampMs(value: unknown): number | null {
  const numeric = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN
  if (!Number.isFinite(numeric) || numeric <= 0) return null
  // Segundos (mensagem) ou milissegundos (alguns avisos).
  return numeric > 9_999_999_999 ? Math.trunc(numeric) : Math.trunc(numeric * 1000)
}

/**
 * Transforma o "payload" de um aviso de mensagem (ou um item do histórico) numa
 * mensagem do CRM. Devolve null quando não há o que mostrar (reação, enquete,
 * aviso de sistema) ou quando o id não é válido.
 */
export function extractWahaMessage(payload: unknown): WahaMessage | null {
  const data = record(payload)
  if (!data) return null

  const key = parseWahaMessageId(data.id)
  if (!key) return null

  const raw = record(data._data)
  const mediaRaw = record(data.media)
  // Visualização única não baixa fora do celular: vira um aviso, sem anexo quebrado.
  const viewOnce = isViewOnce(raw)
  const hasMedia = !viewOnce && (data.hasMedia === true || mediaRaw !== null)

  let media: WahaMedia | null = null
  let kind: WahaContentKind = 'text'
  if (hasMedia) {
    const mimetype = text(mediaRaw?.mimetype)
    kind = kindFromMime(mimetype) ?? kindFromRaw(raw) ?? 'document'
    media = {
      url: text(mediaRaw?.url),
      mimetype,
      filename: text(mediaRaw?.filename),
      failed: mediaRaw?.error !== undefined && mediaRaw?.error !== null,
    }
  }

  let body = viewOnce ? VIEW_ONCE_TEXT : text(data.body)
  if (!body && !hasMedia) {
    const location = locationText(data.location)
    const contacts = Array.isArray(data.vCards) ? data.vCards.map(vcardSummary).filter((name): name is string => Boolean(name)) : []
    if (location) body = location
    else if (contacts.length === 1) body = `👤 Contato: ${contacts[0]}`
    else if (contacts.length > 1) body = `👤 Contatos:\n${contacts.join('\n')}`
    else if (Array.isArray(data.vCards) && data.vCards.length > 0) body = '👤 Contato'
  }

  if (!body && !hasMedia) return null

  const fromMe = typeof data.fromMe === 'boolean' ? data.fromMe : key.fromMe
  const alt = altAddressOf(raw, fromMe)
  const source = data.source === 'api' || data.source === 'app' ? data.source : null
  const ack = typeof data.ack === 'number' && Number.isInteger(data.ack) ? data.ack : null

  return {
    shortId: key.shortId,
    chatId: key.chatId,
    fromMe,
    source: fromMe ? source : null,
    timestampMs: timestampMs(data.timestamp),
    kind,
    text: body ? body.slice(0, 65_000) : null,
    media,
    pushName: fromMe ? null : pushNameOf(raw),
    phoneHint: phoneFromWahaChatId(alt),
    lidHint: wahaChatKind(alt) === 'lid' ? alt : null,
    ack,
  }
}

// ─── Entrega e leitura ────────────────────────────────────────────────────────

export type CrmMessageStatus = 'sent' | 'delivered' | 'read' | 'failed'

/** ack do WhatsApp: -1 erro, 0 pendente, 1 servidor, 2 aparelho, 3 lida, 4 ouvida. */
export function ackToStatus(ack: unknown): CrmMessageStatus | null {
  switch (ack) {
    case -1:
      return 'failed'
    case 1:
      return 'sent'
    case 2:
      return 'delivered'
    case 3:
    case 4:
      return 'read'
    default:
      return null
  }
}

/**
 * Estados que podem ser trocados pelo novo. O estado só avança
 * (enviada → entregue → lida); "falhou" só substitui "enviada".
 */
export function statusesReplaceableBy(next: CrmMessageStatus): CrmMessageStatus[] {
  switch (next) {
    case 'delivered':
      return ['sent']
    case 'read':
      return ['sent', 'delivered']
    case 'failed':
      return ['sent']
    default:
      return []
  }
}

// ─── Sessão ───────────────────────────────────────────────────────────────────

export type WahaSessionStatus =
  | 'STOPPED'
  | 'STARTING'
  | 'SCAN_QR_CODE'
  | 'PASSKEY_REQUIRED'
  | 'PASSKEY_CONFIRMATION_REQUIRED'
  | 'WORKING'
  | 'FAILED'

const SESSION_STATUSES: WahaSessionStatus[] = [
  'STOPPED',
  'STARTING',
  'SCAN_QR_CODE',
  'PASSKEY_REQUIRED',
  'PASSKEY_CONFIRMATION_REQUIRED',
  'WORKING',
  'FAILED',
]

export function parseSessionStatus(value: unknown): WahaSessionStatus | null {
  return typeof value === 'string' && (SESSION_STATUSES as string[]).includes(value) ? (value as WahaSessionStatus) : null
}

/** Motivo da falha informado pela engine GOWS (ex.: "LoggedOut", "TemporaryBan"). */
export function sessionFailureReason(statusData: unknown): string | null {
  const reason = record(record(statusData)?.reason)
  return text(reason?.event)
}

/** Explica em português por que a sessão do WhatsApp caiu. */
export function describeSessionFailure(reason: string | null): string {
  switch (reason) {
    case 'LoggedOut':
      return 'O WhatsApp foi desconectado no celular. Conecte de novo lendo o QR code.'
    case 'TemporaryBan':
      return 'O WhatsApp restringiu este número por um tempo. Aguarde o fim da restrição antes de conectar de novo.'
    case 'ClientOutdated':
      return 'O servidor do WhatsApp precisa ser atualizado. Avise o suporte.'
    case 'StreamReplaced':
      return 'Este número foi aberto em outro lugar com a mesma conexão. Conecte de novo.'
    default:
      return 'A conexão com o WhatsApp caiu. Conecte de novo lendo o QR code.'
  }
}

export type WahaMe = { phone: string | null; name: string | null; lid: string | null }

/** Número, nome e LID da conta conectada, a partir do campo "me". */
export function parseWahaMe(value: unknown): WahaMe {
  const me = record(value)
  const lid = normalizeWahaChatId(me?.lid)
  return {
    phone: phoneFromWahaChatId(text(me?.id)),
    name: text(me?.pushName),
    lid: lid && wahaChatKind(lid) === 'lid' ? lid : null,
  }
}

// ─── Envelope ─────────────────────────────────────────────────────────────────

export type WahaEvent = {
  event: string
  session: string
  payload: Record<string, unknown>
  me: unknown
}

export function parseWahaEvent(value: unknown): WahaEvent | null {
  const envelope = record(value)
  if (!envelope) return null
  const event = text(envelope.event)
  const session = text(envelope.session)
  const payload = record(envelope.payload)
  if (!event || !session || !payload) return null
  return { event, session, payload, me: envelope.me }
}

// ─── Mídia ────────────────────────────────────────────────────────────────────

const MEDIA_REF_PREFIX = 'waha-media://'

/**
 * O que fica em messages.media_url para mídia recebida pelo WAHA. Não é um
 * endereço: o arquivo mora no nosso Storage e, se faltar, é pedido de novo ao
 * WAHA pelo id da mensagem.
 */
export function buildWahaMediaReference(shortId: string): string {
  return `${MEDIA_REF_PREFIX}${shortId}`
}

export function parseWahaMediaReference(value: string | null | undefined): string | null {
  if (!value?.startsWith(MEDIA_REF_PREFIX)) return null
  const shortId = value.slice(MEDIA_REF_PREFIX.length)
  return isWahaShortId(shortId) ? shortId : null
}
