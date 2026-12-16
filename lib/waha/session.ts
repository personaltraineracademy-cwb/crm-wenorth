/**
 * Estado do canal "WhatsApp por QR code" (WAHA) no CRM.
 *
 * O WAHA é a fonte da verdade sobre a sessão; aqui a gente lê o estado dela e
 * ajusta a linha do canal (channel_connections). Quem chama: a tela de conexão
 * (enquanto mostra o QR code), o aviso "session.status" e a conferência
 * periódica (cron).
 *
 * external_config do canal (nada aqui é segredo):
 * - sessionName     nome da sessão no WAHA ("pf_<id do canal>")
 * - sessionStatus   último estado visto no WAHA
 * - phone           número conectado (só dígitos)
 * - pairingStartedAt quando o usuário pediu o QR code (limpo ao conectar)
 * - acceptFrom      só entram no CRM mensagens a partir deste instante
 *                   (o histórico antigo do celular não vira lead)
 * - needsQr         a sessão perdeu o pareamento; só volta lendo um QR novo
 * - lastSyncAt      última conferência de mensagens perdidas
 * - lastRestartAt   última tentativa automática de religar a sessão
 * - pairingBy       quem pediu o QR code (vira "quem conectou" quando conecta)
 * - limitHold       o canal voltou, mas o plano Free já tem outro canal
 *                   conectado: a sessão fica parada até alguém conectar de novo
 * - syncStuckId / syncStuckCount  mensagem que falha na conferência periódica e
 *                   quantas execuções seguidas ela falhou (para não travar a fila)
 *
 * Três lugares gravam no mesmo canal ao mesmo tempo (tela, avisos do WAHA e
 * conferência periódica). Por isso: datas e marcas soltas são gravadas chave a
 * chave (patchWahaConfig), e a mudança de estado só é gravada se ninguém mexeu
 * no canal desde a leitura (senão lê de novo e decide de novo).
 */
import { createServiceClient } from '@/lib/supabase/service'
import type { ChannelConnection, Json } from '@/types/supabase'
import { displayPhone } from '@/lib/channels/inbound'
import { CHANNEL_LIMIT_MESSAGE } from '@/lib/channels/limits'
import { notifyChannelDown } from '@/lib/notifications/team'
import {
  WahaError,
  deleteWahaSession,
  getWahaQrCode,
  getWahaSession,
  logoutWahaSession,
  stopWahaSession,
  type WahaSessionInfo,
} from './client'
import { wahaSessionName } from './config'
import { describeSessionFailure, parseWahaMe, type WahaSessionStatus } from './payload'

type ServiceClient = ReturnType<typeof createServiceClient>

export type WahaChannelConfig = {
  sessionName: string | null
  sessionStatus: WahaSessionStatus | 'MISSING' | null
  phone: string | null
  pairingStartedAt: string | null
  acceptFrom: string | null
  needsQr: boolean
  lastSyncAt: string | null
  lastRestartAt: string | null
  pairingBy: string | null
  limitHold: boolean
  syncStuckId: string | null
  syncStuckCount: number
}

export const WAHA_CONNECTION_COLUMNS =
  'id, workspace_id, provider, status, external_config, account_name, account_handle, connected_at, connected_by, error_message, updated_at' as const

export type WahaConnection = Pick<
  ChannelConnection,
  | 'id'
  | 'workspace_id'
  | 'provider'
  | 'status'
  | 'external_config'
  | 'account_name'
  | 'account_handle'
  | 'connected_at'
  | 'connected_by'
  | 'error_message'
  | 'updated_at'
>

export const NUMBER_IN_USE_MESSAGE =
  'Este número de WhatsApp já está conectado em outro workspace. Desconecte lá antes de conectar aqui.'
export const SESSION_MISSING_MESSAGE = 'A conexão com o WhatsApp não existe mais no servidor. Conecte de novo lendo o QR code.'
export const PASSKEY_MESSAGE =
  'O WhatsApp pediu uma chave de acesso (passkey) para concluir esta conexão. Essa etapa só funciona no site do próprio WhatsApp, então esta conta não pode ser conectada por QR code aqui. Use outro número ou o canal "WhatsApp oficial".'
export const SESSION_STOPPED_MESSAGE = 'A conexão com o WhatsApp está parada. Tentando religar; se não voltar, conecte de novo.'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null
}

function isoOrNull(value: unknown): string | null {
  const raw = text(value)
  if (!raw) return null
  const time = Date.parse(raw)
  return Number.isNaN(time) ? null : new Date(time).toISOString()
}

export function readWahaConfig(value: Json | null | undefined): WahaChannelConfig {
  const config = value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  const status = text(config.sessionStatus)
  return {
    sessionName: text(config.sessionName),
    sessionStatus: (status as WahaChannelConfig['sessionStatus']) ?? null,
    phone: text(config.phone)?.replace(/\D/g, '') || null,
    pairingStartedAt: isoOrNull(config.pairingStartedAt),
    acceptFrom: isoOrNull(config.acceptFrom),
    needsQr: config.needsQr === true,
    lastSyncAt: isoOrNull(config.lastSyncAt),
    lastRestartAt: isoOrNull(config.lastRestartAt),
    pairingBy: UUID.test(text(config.pairingBy) ?? '') ? text(config.pairingBy) : null,
    limitHold: config.limitHold === true,
    syncStuckId: text(config.syncStuckId),
    syncStuckCount: typeof config.syncStuckCount === 'number' && Number.isFinite(config.syncStuckCount) ? config.syncStuckCount : 0,
  }
}

function toJson(config: WahaChannelConfig): Json {
  return {
    sessionName: config.sessionName,
    sessionStatus: config.sessionStatus,
    phone: config.phone,
    pairingStartedAt: config.pairingStartedAt,
    acceptFrom: config.acceptFrom,
    needsQr: config.needsQr,
    lastSyncAt: config.lastSyncAt,
    lastRestartAt: config.lastRestartAt,
    pairingBy: config.pairingBy,
    limitHold: config.limitHold,
    syncStuckId: config.syncStuckId,
    syncStuckCount: config.syncStuckCount,
  }
}

/** "5511999998888" → "+55 11 99999-8888"; outros países ficam como "+<dígitos>". */
export function formatWhatsAppNumber(digits: string | null | undefined): string | null {
  return displayPhone(digits)
}

export async function loadWahaConnection(connectionId: string, service?: ServiceClient): Promise<WahaConnection | null> {
  const supabase = service ?? createServiceClient()
  const { data } = await supabase
    .from('channel_connections')
    .select(WAHA_CONNECTION_COLUMNS)
    .eq('id', connectionId)
    .eq('provider', 'whatsapp_waha')
    .maybeSingle()
  return data ?? null
}

export async function loadWorkspaceWahaConnection(workspaceId: string, service?: ServiceClient): Promise<WahaConnection | null> {
  const supabase = service ?? createServiceClient()
  const { data } = await supabase
    .from('channel_connections')
    .select(WAHA_CONNECTION_COLUMNS)
    .eq('workspace_id', workspaceId)
    .eq('provider', 'whatsapp_waha')
    .maybeSingle()
  return data ?? null
}

/**
 * Grava só as chaves informadas do external_config, de uma vez (função do banco).
 * Nunca regrava o JSON inteiro: outra gravação no mesmo instante seria desfeita.
 */
export async function patchWahaConfig(connectionId: string, patch: Partial<WahaChannelConfig>, service?: ServiceClient): Promise<boolean> {
  const supabase = service ?? createServiceClient()
  const { error } = await supabase.rpc('patch_channel_config', { p_connection_id: connectionId, p_patch: patch as Json })
  if (error) console.error('[WAHA] Falha ao gravar a configuração do canal', error.code)
  return !error
}

export type WahaSyncResult = {
  connection: WahaConnection
  /** Estado da sessão no WAHA; "MISSING" quando ela não existe. */
  sessionStatus: WahaSessionStatus | 'MISSING'
  /** Motivo de não ter conectado, quando o número leu o QR mas foi recusado. */
  refused: 'number_in_use' | 'channel_limit' | null
}

type Patch = {
  status?: ChannelConnection['status']
  error_message?: string | null
  account_name?: string | null
  account_handle?: string | null
  connected_at?: string
  connected_by?: string
}

type SyncOptions = { failureReason?: string | null; session?: WahaSessionInfo | null; service?: ServiceClient }

type SyncPlan = {
  next: WahaChannelConfig
  patch: Patch
  /** Sessão viva de um canal que o usuário já desconectou: tem de ser encerrada. */
  dropLeftoverSession: boolean
  /** O canal acabou de perder o pareamento: a sessão para de gerar QR code à toa. */
  stopSession: boolean
}

/** Decide o que muda no canal a partir do estado da sessão. Não grava nem chama o WAHA. */
function planSync(connection: WahaConnection, session: WahaSessionInfo | null, sessionName: string, failureReason: string | null): SyncPlan {
  const config = readWahaConfig(connection.external_config)
  const next: WahaChannelConfig = { ...config, sessionName, sessionStatus: session?.status ?? 'MISSING' }
  const patch: Patch = {}
  const pairing = Boolean(config.pairingStartedAt)
  /** O canal já esteve conectado e ninguém pediu para desconectar. */
  const wasActive = connection.status !== 'disconnected'
  let dropLeftoverSession = false

  if (session?.status === 'WORKING') {
    const me = parseWahaMe(session.me)
    if (me.phone && (pairing || wasActive)) {
      // Mesmo número voltando (queda, reinício): continua valendo o corte antigo,
      // e o que chegou enquanto esteve fora entra. Número novo: nada anterior ao
      // pedido do QR code entra no CRM.
      if (!config.acceptFrom || config.phone !== me.phone) {
        next.acceptFrom = config.pairingStartedAt ?? new Date().toISOString()
        next.lastSyncAt = null
      }
      if (pairing || connection.status !== 'connected') patch.connected_at = new Date().toISOString()
      // "Quem conectou" só muda quando a conexão acontece de fato.
      if (pairing && config.pairingBy) patch.connected_by = config.pairingBy
      next.phone = me.phone
      next.needsQr = false
      next.pairingStartedAt = null
      next.pairingBy = null
      next.limitHold = false
      patch.status = 'connected'
      patch.error_message = null
      patch.account_name = me.name ?? connection.account_name ?? 'WhatsApp'
      patch.account_handle = formatWhatsAppNumber(me.phone)
    } else if (me.phone) {
      // Canal desconectado pelo usuário, mas a sessão continuou viva no WAHA
      // (o servidor estava fora do ar na hora de desconectar). Termina o serviço.
      dropLeftoverSession = true
      next.sessionStatus = 'MISSING'
    }
    // WORKING ainda sem número: o WAHA está terminando de subir; a próxima leitura resolve.
  } else if (session?.status === 'SCAN_QR_CODE' || session?.status === 'PASSKEY_REQUIRED' || session?.status === 'PASSKEY_CONFIRMATION_REQUIRED') {
    if (wasActive && !pairing && !config.needsQr) {
      // Estava conectado e voltou a pedir QR sem ninguém pedir: o celular desfez o pareamento.
      patch.status = 'error'
      patch.error_message = describeSessionFailure('LoggedOut')
      next.needsQr = true
    }
  } else if (session?.status === 'FAILED') {
    if (connection.status === 'connected' || (connection.status === 'error' && failureReason)) {
      patch.status = 'error'
      patch.error_message = describeSessionFailure(failureReason)
    }
    if (failureReason === 'LoggedOut' && wasActive) next.needsQr = true
  } else if (session?.status === 'STOPPED') {
    if (connection.status === 'connected') {
      patch.status = 'error'
      patch.error_message = SESSION_STOPPED_MESSAGE
    }
  } else if (!session) {
    if (connection.status === 'connected') {
      patch.status = 'error'
      patch.error_message = SESSION_MISSING_MESSAGE
      next.needsQr = true
    }
  }
  // STARTING: não muda nada; a sessão está subindo.

  const stopSession = next.needsQr && !config.needsQr && Boolean(session) && session?.status !== 'STOPPED'
  return { next, patch, dropLeftoverSession, stopSession }
}

/** Tentativas de gravar quando outra gravação mexe no canal no mesmo instante. */
const SYNC_ATTEMPTS = 3

/**
 * Lê a sessão no WAHA e ajusta o canal no CRM. Pode ser chamada quantas vezes
 * for preciso: só grava quando algo mudou.
 *
 * `failureReason` é o motivo que veio no aviso "session.status" (ex.: LoggedOut).
 * `session` evita uma segunda consulta quando quem chama já tem a sessão em mãos.
 */
export async function syncWahaConnection(connection: WahaConnection, options: SyncOptions = {}): Promise<WahaSyncResult> {
  const supabase = options.service ?? createServiceClient()
  const sessionName = readWahaConfig(connection.external_config).sessionName ?? wahaSessionName(connection.id)
  const session = options.session !== undefined ? options.session : await getWahaSession(sessionName)
  const failureReason = options.failureReason ?? null

  let row = connection
  for (let attempt = 0; attempt < SYNC_ATTEMPTS; attempt += 1) {
    const config = readWahaConfig(row.external_config)
    const { next, patch, dropLeftoverSession, stopSession } = planSync(row, session, sessionName, failureReason)
    const seenStatus = next.sessionStatus ?? session?.status ?? 'MISSING'

    const configChanged = JSON.stringify(toJson(next)) !== JSON.stringify(toJson(config)) || !config.sessionName
    const rowChanged =
      (patch.status !== undefined && patch.status !== row.status) ||
      (patch.error_message !== undefined && patch.error_message !== row.error_message) ||
      (patch.account_name !== undefined && patch.account_name !== row.account_name) ||
      (patch.account_handle !== undefined && patch.account_handle !== row.account_handle) ||
      (patch.connected_by !== undefined && patch.connected_by !== row.connected_by) ||
      patch.connected_at !== undefined

    if (!configChanged && !rowChanged) {
      if (dropLeftoverSession) {
        // Antes de encerrar a sessão, confere se o canal não mudou desde a leitura
        // (alguém pode ter acabado de pedir um QR code novo).
        const fresh = await loadWahaConnection(row.id, supabase)
        if (fresh && fresh.updated_at !== row.updated_at) {
          row = fresh
          continue
        }
        await logoutWahaSession(sessionName).catch(() => {})
        await deleteWahaSession(sessionName).catch(() => {})
      }
      return { connection: row, sessionStatus: seenStatus, refused: null }
    }

    // Grava só se o canal está como foi lido; se alguém mexeu, lê de novo e decide de novo.
    const { data: saved, error } = await supabase
      .from('channel_connections')
      .update({ ...patch, external_config: toJson(next) })
      .eq('id', row.id)
      .eq('updated_at', row.updated_at)
      .select(WAHA_CONNECTION_COLUMNS)
      .maybeSingle()

    if (error && (error.code === '23505' || error.code === 'PF004')) {
      return refuseConnection(row, config, sessionName, error.code === '23505' ? 'number_in_use' : 'channel_limit', supabase)
    }

    if (error) {
      console.error('[WAHA] Falha ao gravar o estado do canal', error.code)
      return { connection: row, sessionStatus: seenStatus, refused: null }
    }

    if (!saved) {
      const fresh = await loadWahaConnection(row.id, supabase)
      if (!fresh) return { connection: row, sessionStatus: seenStatus, refused: null }
      row = fresh
      continue
    }

    if (dropLeftoverSession) {
      await logoutWahaSession(sessionName).catch(() => {})
      await deleteWahaSession(sessionName).catch(() => {})
    } else if (stopSession) {
      // Perdeu o pareamento: para a sessão, senão o WAHA fica gerando QR code à toa.
      await stopWahaSession(sessionName).catch(() => {})
    }

    // Caiu agora (estava conectado): avisa a equipe no sino. A gravação acima só
    // passa para um dos avisos que chegam juntos, então o aviso sai uma vez.
    if (row.status === 'connected' && saved.status === 'error') {
      await notifyChannelDown(supabase, { workspaceId: saved.workspace_id, channelLabel: 'WhatsApp', reason: saved.error_message })
    }

    return { connection: saved, sessionStatus: seenStatus, refused: null }
  }

  // Muita gravação ao mesmo tempo: fica como está; o próximo aviso ou a conferência acerta.
  return { connection: row, sessionStatus: session?.status ?? 'MISSING', refused: null }
}

/**
 * O WhatsApp conectou, mas o canal não pode ficar conectado aqui: outro
 * workspace já usa este número, ou o plano Free já tem um canal conectado.
 */
async function refuseConnection(
  row: WahaConnection,
  config: WahaChannelConfig,
  sessionName: string,
  refused: 'number_in_use' | 'channel_limit',
  supabase: ServiceClient
): Promise<WahaSyncResult> {
  const message = refused === 'number_in_use' ? NUMBER_IN_USE_MESSAGE : CHANNEL_LIMIT_MESSAGE
  // Canal que já estava pareado e só voltou de uma queda, barrado pelo limite do
  // Free: a sessão é parada, sem tirar o aparelho do celular do cliente. Basta
  // liberar o limite e conectar de novo, sem ler outro QR code.
  const keepPairing = refused === 'channel_limit' && Boolean(config.phone) && !config.pairingStartedAt

  if (keepPairing) {
    await stopWahaSession(sessionName).catch(() => {})
  } else {
    // Pareamento novo que não pode valer: desfaz, para o celular não ficar
    // ligado a uma sessão sem dono.
    await logoutWahaSession(sessionName).catch(() => {})
    await deleteWahaSession(sessionName).catch(() => {})
  }

  const refusedConfig: WahaChannelConfig = keepPairing
    ? { ...config, sessionName, sessionStatus: 'STOPPED', limitHold: true }
    : { ...config, sessionName, sessionStatus: 'MISSING', phone: null, pairingStartedAt: null, pairingBy: null, needsQr: true, limitHold: false }

  const { data: marked } = await supabase
    .from('channel_connections')
    .update({ status: 'error', error_message: message, external_config: toJson(refusedConfig) })
    .eq('id', row.id)
    .select(WAHA_CONNECTION_COLUMNS)
    .maybeSingle()
  return {
    connection: marked ?? { ...row, status: 'error', error_message: message },
    sessionStatus: keepPairing ? 'STOPPED' : 'MISSING',
    refused,
  }
}

export type WahaChannelView = {
  /** Estado para a tela. */
  state: 'not_configured' | 'unreachable' | 'idle' | 'starting' | 'qr' | 'passkey' | 'connected' | 'failed'
  connectionId: string | null
  phone: string | null
  name: string | null
  message: string | null
  qr: { mimetype: string; data: string } | null
}

/** Traduz o resultado da leitura em algo que a tela de conexão sabe mostrar. */
export async function describeWahaChannel(result: WahaSyncResult): Promise<WahaChannelView> {
  const { connection, sessionStatus } = result
  const config = readWahaConfig(connection.external_config)
  const base = {
    connectionId: connection.id,
    phone: connection.status === 'connected' ? connection.account_handle : null,
    name: connection.status === 'connected' ? connection.account_name : null,
    qr: null,
  }

  if (result.refused) return { ...base, state: 'failed', phone: null, name: null, message: connection.error_message }
  if (connection.status === 'connected') return { ...base, state: 'connected', message: null }

  const pairing = Boolean(config.pairingStartedAt)

  if (sessionStatus === 'SCAN_QR_CODE' && pairing) {
    const sessionName = config.sessionName ?? wahaSessionName(connection.id)
    const qr = await getWahaQrCode(sessionName).catch((error: unknown) => {
      // Entre um QR e outro o WAHA pode responder que a sessão mudou de estado.
      if (error instanceof WahaError && (error.code === 'session_not_ready' || error.code === 'not_found')) return null
      throw error
    })
    return { ...base, state: qr ? 'qr' : 'starting', message: null, qr }
  }
  if ((sessionStatus === 'PASSKEY_REQUIRED' || sessionStatus === 'PASSKEY_CONFIRMATION_REQUIRED') && pairing) {
    // O WhatsApp só aceita a chave de acesso no site dele (web.whatsapp.com); não dá para concluir por aqui.
    return { ...base, state: 'passkey', message: PASSKEY_MESSAGE }
  }
  if ((sessionStatus === 'STARTING' || sessionStatus === 'WORKING') && pairing) {
    return { ...base, state: 'starting', message: null }
  }
  if (sessionStatus === 'FAILED' && pairing) {
    return { ...base, state: 'failed', message: 'O QR code expirou antes de ser lido. Gere um novo.' }
  }
  if (connection.status === 'error') {
    return { ...base, state: 'failed', message: connection.error_message ?? describeSessionFailure(null) }
  }
  return { ...base, state: 'idle', message: null }
}
