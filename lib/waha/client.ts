/**
 * Cliente do servidor WAHA (API do WhatsApp por QR code). Só roda no servidor.
 *
 * - A chave da API só sai para o endereço configurado em WAHA_API_URL.
 * - Toda chamada tem limite de tempo; falha vira WahaError com um código que
 *   quem chama consegue traduzir para o usuário.
 * - Rotas e formatos conferidos no WAHA 2026.11.1 (engine GOWS).
 */
import { getWahaConfig, type WahaConfig } from './config'
import { normalizeWahaChatId, parseSessionStatus, parseWahaMessageId, type WahaSessionStatus } from './payload'

const DEFAULT_TIMEOUT_MS = 15_000
const SEND_TIMEOUT_MS = 45_000
const FILE_TIMEOUT_MS = 20_000
const MAX_FILE_BYTES = 25 * 1024 * 1024

export type WahaErrorCode =
  | 'not_configured'
  | 'unreachable'
  | 'unauthorized'
  | 'not_found'
  | 'already_exists'
  | 'session_not_ready'
  | 'restricted'
  | 'too_large'
  | 'failed'

export class WahaError extends Error {
  code: WahaErrorCode
  status: number
  /** Estado da sessão informado pelo WAHA quando ela não está pronta. */
  sessionStatus: WahaSessionStatus | null
  /** O pedido saiu, mas a resposta não chegou no prazo: o WAHA pode ter feito o pedido assim mesmo. */
  timedOut = false

  constructor(code: WahaErrorCode, message: string, status = 0, sessionStatus: WahaSessionStatus | null = null) {
    super(message)
    this.name = 'WahaError'
    this.code = code
    this.status = status
    this.sessionStatus = sessionStatus
  }
}

function requireConfig(): WahaConfig {
  const config = getWahaConfig()
  if (!config) throw new WahaError('not_configured', 'O servidor do WhatsApp (WAHA) não está configurado.')
  return config
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null
}

function asText(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null
}

/** Texto de erro devolvido pelo WAHA (formatos variam entre rotas). */
function errorText(body: unknown): string {
  const data = asRecord(body)
  if (!data) return typeof body === 'string' ? body.slice(0, 500) : ''
  const nested = asRecord(data.exception) ?? asRecord(data.error)
  const parts = [data.message, data.error, nested?.message]
    .flatMap((part) => (Array.isArray(part) ? part : [part]))
    .filter((part): part is string => typeof part === 'string')
  return parts.join(' | ').slice(0, 500)
}

function toError(status: number, body: unknown): WahaError {
  const detail = errorText(body)
  const data = asRecord(body)

  if (status === 401 || status === 403) return new WahaError('unauthorized', 'O servidor do WhatsApp recusou a chave de acesso.', status)
  if (status === 404) return new WahaError('not_found', 'Sessão do WhatsApp não encontrada.', status)
  if (status === 413) return new WahaError('too_large', 'Arquivo grande demais para o WhatsApp.', status)
  if (status === 422) {
    if (/already exists/i.test(detail)) return new WahaError('already_exists', 'A sessão do WhatsApp já existe.', status)
    const sessionStatus = parseSessionStatus(data?.status)
    if (sessionStatus || /status is not as expected/i.test(detail)) {
      return new WahaError('session_not_ready', 'O WhatsApp não está conectado.', status, sessionStatus)
    }
  }
  // 463 = bloqueio temporário para iniciar conversas; 475 = limite de mensagens. Vêm dentro de um erro 500.
  if (/\b(463|475)\b/.test(detail) || /timelock|message capping/i.test(detail)) {
    return new WahaError('restricted', 'O WhatsApp limitou os envios deste número por um tempo.', status)
  }
  return new WahaError('failed', 'O servidor do WhatsApp devolveu um erro.', status)
}

type RequestOptions = {
  body?: unknown
  query?: Record<string, string | number | boolean | undefined>
  timeoutMs?: number
}

async function wahaRequest(method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, options: RequestOptions = {}): Promise<unknown> {
  const config = requireConfig()
  const url = new URL(`${config.baseUrl}${path}`)
  for (const [key, value] of Object.entries(options.query ?? {})) {
    if (value !== undefined) url.searchParams.set(key, String(value))
  }

  let response: Response
  try {
    response = await fetch(url, {
      method,
      headers: {
        Accept: 'application/json',
        'X-Api-Key': config.apiKey,
        ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS),
    })
  } catch (err) {
    const failure = new WahaError('unreachable', 'O servidor do WhatsApp não respondeu.')
    failure.timedOut = err instanceof Error && err.name === 'TimeoutError'
    throw failure
  }

  const raw = await response.text().catch(() => '')
  let parsed: unknown = null
  if (raw) {
    try {
      parsed = JSON.parse(raw)
    } catch {
      parsed = raw
    }
  }

  if (!response.ok) throw toError(response.status, parsed)
  return parsed
}

const seg = (value: string) => encodeURIComponent(value)

// ─── Servidor ─────────────────────────────────────────────────────────────────

/** Versão e engine do WAHA; serve como teste de conexão e de chave. */
export async function getWahaServerVersion(): Promise<{ version: string | null; engine: string | null; tier: string | null }> {
  const data = asRecord(await wahaRequest('GET', '/api/server/version', { timeoutMs: 8_000 }))
  return { version: asText(data?.version), engine: asText(data?.engine), tier: asText(data?.tier) }
}

// ─── Sessões ──────────────────────────────────────────────────────────────────

export type WahaSessionInfo = {
  name: string
  status: WahaSessionStatus
  /** Conta pareada ("5511...@c.us"), quando há. */
  me: { id: string | null; pushName: string | null } | null
}

function toSessionInfo(value: unknown): WahaSessionInfo | null {
  const data = asRecord(value)
  const name = asText(data?.name)
  const status = parseSessionStatus(data?.status)
  if (!name || !status) return null
  const me = asRecord(data?.me)
  return { name, status, me: me ? { id: asText(me.id), pushName: asText(me.pushName) } : null }
}

/** Sessão no WAHA, ou null quando não existe. */
export async function getWahaSession(session: string): Promise<WahaSessionInfo | null> {
  try {
    return toSessionInfo(await wahaRequest('GET', `/api/sessions/${seg(session)}`))
  } catch (error) {
    if (error instanceof WahaError && error.code === 'not_found') return null
    throw error
  }
}

export async function listWahaSessions(): Promise<WahaSessionInfo[]> {
  const data = await wahaRequest('GET', '/api/sessions', { query: { all: true } })
  if (!Array.isArray(data)) return []
  return data.map(toSessionInfo).filter((item): item is WahaSessionInfo => item !== null)
}

/**
 * Cria e inicia a sessão. Grupos, status, canais e listas de transmissão ficam
 * de fora: o CRM só trata conversa individual.
 */
export async function createWahaSession(session: string, metadata: Record<string, string>): Promise<WahaSessionInfo | null> {
  const data = await wahaRequest('POST', '/api/sessions', {
    body: {
      name: session,
      start: true,
      config: {
        metadata,
        ignore: { status: true, groups: true, channels: true, broadcast: true },
      },
    },
    timeoutMs: 30_000,
  })
  return toSessionInfo(data)
}

async function sessionAction(session: string, action: 'start' | 'stop' | 'restart' | 'logout') {
  return toSessionInfo(await wahaRequest('POST', `/api/sessions/${seg(session)}/${action}`, { timeoutMs: 30_000 }))
}

export const startWahaSession = (session: string) => sessionAction(session, 'start')
export const stopWahaSession = (session: string) => sessionAction(session, 'stop')
export const restartWahaSession = (session: string) => sessionAction(session, 'restart')
/** Desfaz o pareamento (o aparelho some de "Aparelhos conectados" no celular). */
export const logoutWahaSession = (session: string) => sessionAction(session, 'logout')

/** Apaga a sessão e os dados dela no WAHA. Sessão que já não existe não é erro. */
export async function deleteWahaSession(session: string): Promise<void> {
  try {
    await wahaRequest('DELETE', `/api/sessions/${seg(session)}`, { timeoutMs: 30_000 })
  } catch (error) {
    if (error instanceof WahaError && error.code === 'not_found') return
    throw error
  }
}

/** QR code atual como imagem PNG em base64. Só existe com a sessão em SCAN_QR_CODE. */
export async function getWahaQrCode(session: string): Promise<{ mimetype: string; data: string } | null> {
  const data = asRecord(await wahaRequest('GET', `/api/${seg(session)}/auth/qr`, { query: { format: 'image' } }))
  const image = asText(data?.data)
  if (!image || !/^[A-Za-z0-9+/=\s]+$/.test(image)) return null
  const mimetype = asText(data?.mimetype)
  return { mimetype: mimetype === 'image/png' || mimetype === 'image/jpeg' ? mimetype : 'image/png', data: image.replace(/\s+/g, '') }
}

// ─── Envio ────────────────────────────────────────────────────────────────────

/** Id curto da mensagem criada (é o que guardamos em messages.provider_message_id). */
function sentMessageId(value: unknown): string | null {
  const data = asRecord(value)
  const direct = parseWahaMessageId(data?.id)?.shortId
  if (direct) return direct
  // Algumas engines devolvem o id dentro de um objeto.
  const nested = asRecord(data?.id) ?? asRecord(data?.key) ?? asRecord(asRecord(data?._data)?.key)
  const fromNested = parseWahaMessageId(nested?._serialized)?.shortId ?? asText(nested?.id)
  return fromNested && /^[A-Za-z0-9.\-]{6,80}$/.test(fromNested) ? fromNested : null
}

export async function sendWahaText(input: { session: string; chatId: string; text: string }): Promise<string | null> {
  const data = await wahaRequest('POST', '/api/sendText', {
    body: { session: input.session, chatId: input.chatId, text: input.text, linkPreview: true },
    timeoutMs: SEND_TIMEOUT_MS,
  })
  return sentMessageId(data)
}

export type WahaOutgoingFile = {
  kind: 'image' | 'audio' | 'video' | 'document'
  mimetype: string
  filename: string
  /** Conteúdo do arquivo em base64. */
  data: string
  caption?: string | null
}

export async function sendWahaFile(input: { session: string; chatId: string; file: WahaOutgoingFile }): Promise<string | null> {
  const { file } = input
  const base = { session: input.session, chatId: input.chatId }
  const payloadFile = { mimetype: file.mimetype, filename: file.filename, data: file.data }
  const caption = file.caption?.trim() ?? ''

  const [path, body]: [string, Record<string, unknown>] =
    file.kind === 'image'
      ? ['/api/sendImage', { ...base, file: payloadFile, caption }]
      : file.kind === 'audio'
        ? // convert: o WAHA transforma em OGG/Opus, formato que o WhatsApp exige para áudio de voz.
          ['/api/sendVoice', { ...base, file: payloadFile, convert: true }]
        : file.kind === 'video'
          ? // A legenda vai sempre preenchida: sem ela o WAHA usa um texto padrão em inglês.
            ['/api/sendVideo', { ...base, file: payloadFile, caption, convert: true, asNote: false }]
          : ['/api/sendFile', { ...base, file: payloadFile, caption }]

  return sentMessageId(await wahaRequest('POST', path, { body, timeoutMs: 120_000 }))
}

/** Marca como lidas as mensagens da conversa (o contato vê os tiques azuis). */
export async function sendWahaSeen(input: { session: string; chatId: string }): Promise<void> {
  await wahaRequest('POST', '/api/sendSeen', { body: { session: input.session, chatId: input.chatId }, timeoutMs: 10_000 })
}

// ─── Contatos ─────────────────────────────────────────────────────────────────

/** Confere se o número tem WhatsApp e devolve o endereço certo do chat (resolve o 9º dígito). */
export async function checkWahaNumber(session: string, phone: string): Promise<{ exists: boolean; chatId: string | null; phoneChatId: string | null }> {
  const data = asRecord(await wahaRequest('GET', '/api/contacts/check-exists', { query: { phone: phone.replace(/\D/g, ''), session } }))
  return {
    exists: data?.numberExists === true,
    chatId: normalizeWahaChatId(data?.chatId),
    phoneChatId: normalizeWahaChatId(data?.pn),
  }
}

/** Telefone ("...@c.us") de um contato identificado por LID; null quando o WhatsApp não informa. */
export async function getWahaPhoneByLid(session: string, lid: string): Promise<string | null> {
  try {
    const data = asRecord(await wahaRequest('GET', `/api/${seg(session)}/lids/${seg(lid)}`, { timeoutMs: 8_000 }))
    const pn = normalizeWahaChatId(data?.pn)
    return pn && /^\d{6,20}@c\.us$/.test(pn) ? pn : null
  } catch (error) {
    if (error instanceof WahaError && error.code === 'not_found') return null
    throw error
  }
}

/** LID ("...@lid") de um contato identificado pelo telefone (só dígitos); null quando o WhatsApp não informa. */
export async function getWahaLidByPhone(session: string, phone: string): Promise<string | null> {
  try {
    const data = asRecord(await wahaRequest('GET', `/api/${seg(session)}/lids/pn/${seg(phone)}`, { timeoutMs: 8_000 }))
    const lid = normalizeWahaChatId(data?.lid)
    return lid && /^\d{4,30}@lid$/.test(lid) ? lid : null
  } catch (error) {
    if (error instanceof WahaError && error.code === 'not_found') return null
    throw error
  }
}

// ─── Histórico e mídia ────────────────────────────────────────────────────────

/**
 * Mensagens de uma conversa (ou de todas, com chatId "all"), por hora da
 * mensagem: das mais novas para as mais antigas, ou o contrário com order "asc".
 * `sinceSeconds` é em segundos (como o WAHA usa no próprio código dele).
 */
export async function listWahaMessages(
  session: string,
  chatId: string,
  options: { limit: number; offset?: number; sinceSeconds?: number; order?: 'asc' | 'desc' }
): Promise<unknown[]> {
  const data = await wahaRequest('GET', `/api/${seg(session)}/chats/${seg(chatId)}/messages`, {
    query: {
      limit: Math.max(1, Math.min(options.limit, 100)),
      offset: options.offset ?? 0,
      downloadMedia: false,
      sortBy: 'timestamp',
      sortOrder: options.order ?? 'desc',
      'filter.timestamp.gte': options.sinceSeconds,
    },
    timeoutMs: 30_000,
  })
  return Array.isArray(data) ? data : []
}

/** Uma mensagem pelo id, pedindo ao WAHA que baixe a mídia de novo. Não achou = null. */
export async function getWahaMessage(session: string, chatId: string, messageId: string): Promise<unknown | null> {
  try {
    return await wahaRequest('GET', `/api/${seg(session)}/chats/${seg(chatId)}/messages/${seg(messageId)}`, {
      query: { downloadMedia: true },
      timeoutMs: 45_000,
    })
  } catch (error) {
    if (error instanceof WahaError && error.code === 'not_found') return null
    throw error
  }
}

/**
 * Baixa um arquivo de mídia do WAHA. Do endereço recebido só aproveitamos o
 * caminho (/api/files/...): o servidor e a chave são sempre os configurados,
 * então um aviso forjado não consegue apontar a chave para outro lugar.
 */
export async function downloadWahaFile(fileUrl: string): Promise<{ body: Buffer; contentType: string | null }> {
  const config = requireConfig()

  let pathname: string
  let search: string
  try {
    const parsed = new URL(fileUrl, config.baseUrl)
    pathname = parsed.pathname
    search = parsed.search
  } catch {
    throw new WahaError('failed', 'Endereço de mídia inválido.')
  }
  if (!pathname.startsWith('/api/files/') || pathname.split('/').some((part) => part === '..' || part === '.')) {
    throw new WahaError('failed', 'Endereço de mídia inválido.')
  }

  let response: Response
  try {
    response = await fetch(`${config.baseUrl}${pathname}${search}`, {
      headers: { 'X-Api-Key': config.apiKey },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(FILE_TIMEOUT_MS),
    })
  } catch {
    throw new WahaError('unreachable', 'O servidor do WhatsApp não respondeu.')
  }

  if (!response.ok || !response.body) {
    await response.body?.cancel().catch(() => {})
    throw toError(response.status, null)
  }

  const declared = Number(response.headers.get('content-length') ?? '')
  if (Number.isFinite(declared) && declared > MAX_FILE_BYTES) {
    await response.body.cancel().catch(() => {})
    throw new WahaError('too_large', 'Arquivo maior que 25 MB.', 413)
  }

  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > MAX_FILE_BYTES) {
      await reader.cancel().catch(() => {})
      throw new WahaError('too_large', 'Arquivo maior que 25 MB.', 413)
    }
    chunks.push(value)
  }

  return { body: Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))), contentType: response.headers.get('content-type') }
}
