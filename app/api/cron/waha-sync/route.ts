import { NextResponse } from 'next/server'
import { isAuthorizedCronRequest } from '@/lib/cron/auth'
import { createServiceClient } from '@/lib/supabase/service'
import {
  WahaError,
  deleteWahaSession,
  listWahaMessages,
  listWahaSessions,
  restartWahaSession,
  startWahaSession,
  stopWahaSession,
  type WahaSessionInfo,
} from '@/lib/waha/client'
import { isWahaConfigured, wahaSessionName } from '@/lib/waha/config'
import { ingestWahaMessage } from '@/lib/waha/ingest'
import { parseWahaMessageId } from '@/lib/waha/payload'
import {
  WAHA_CONNECTION_COLUMNS,
  patchWahaConfig,
  readWahaConfig,
  syncWahaConnection,
  type WahaConnection,
} from '@/lib/waha/session'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 60

/** Para antes do limite da rota; o que sobrar fica para a próxima execução (a cada 5 min). */
const TIME_BUDGET_MS = 45_000
/** QR code pedido e não lido depois deste tempo: a sessão é apagada. */
const PAIRING_ABANDONED_MS = 10 * 60 * 1000
/** Intervalo mínimo entre duas tentativas automáticas de religar a mesma sessão. */
const RESTART_INTERVAL_MS = 10 * 60 * 1000
/** A conferência de mensagens volta um pouco no tempo para cobrir avisos atrasados. */
const SYNC_OVERLAP_MS = 15 * 60 * 1000
const PAGE_SIZE = 100
/** Até 2.000 mensagens por canal a cada execução; o que sobrar continua na próxima, de onde parou. */
const MAX_PAGES = 20
/** Execuções seguidas (de 5 em 5 min) em que a mesma mensagem falha antes de ser pulada. */
const STUCK_RUNS_LIMIT = 6

type Summary = { channels: number; cleaned: number; restarted: number; recovered: number; errors: number; skipped: number; partial: boolean }

function olderThan(iso: string | null, ms: number): boolean {
  return !iso || Date.now() - Date.parse(iso) > ms
}

/**
 * Conferência periódica do WhatsApp por QR code (WAHA):
 *  1. acerta o estado de cada canal com o da sessão no WAHA;
 *  2. apaga sessão de QR code abandonado ou de canal já desconectado;
 *  3. tenta religar sessão que caiu sem perder o pareamento;
 *  4. busca mensagens que o aviso em tempo real não entregou (CRM fora do ar).
 */
export async function GET(request: Request) {
  if (!isAuthorizedCronRequest(request)) {
    return NextResponse.json({ error: 'Não autorizado.' }, { status: 401 })
  }
  if (!isWahaConfigured()) return NextResponse.json({ skipped: 'waha_nao_configurado' })

  const startedAt = Date.now()
  const supabase = createServiceClient()
  const summary: Summary = { channels: 0, cleaned: 0, restarted: 0, recovered: 0, errors: 0, skipped: 0, partial: false }

  const { data: connections, error } = await supabase
    .from('channel_connections')
    .select(WAHA_CONNECTION_COLUMNS)
    .eq('provider', 'whatsapp_waha')
    .order('updated_at', { ascending: true })
    .limit(500)
  if (error) {
    console.error('[cron/waha-sync] consulta:', error.code)
    return NextResponse.json({ error: 'Falha ao consultar os canais.' }, { status: 500 })
  }
  if (!connections || connections.length === 0) return NextResponse.json(summary)

  let sessions: Map<string, WahaSessionInfo>
  try {
    sessions = new Map((await listWahaSessions()).map((session) => [session.name, session]))
  } catch (cause) {
    console.error('[cron/waha-sync] WAHA indisponível:', cause instanceof WahaError ? cause.code : 'erro')
    return NextResponse.json({ error: 'O servidor do WhatsApp não respondeu.' }, { status: 502 })
  }

  for (const row of connections) {
    if (Date.now() - startedAt > TIME_BUDGET_MS) {
      summary.partial = true
      break
    }
    summary.channels += 1
    try {
      await reconcile(row, sessions, supabase, summary, startedAt + TIME_BUDGET_MS)
    } catch (cause) {
      summary.errors += 1
      console.error('[cron/waha-sync] canal', row.id, cause instanceof WahaError ? cause.code : cause instanceof Error ? cause.name : 'erro')
    }
  }

  return NextResponse.json(summary)
}

/** Segundos desde 1970 da mensagem, como o WAHA manda. */
function timestampSeconds(payload: unknown): number | null {
  const value = payload && typeof payload === 'object' ? (payload as { timestamp?: unknown }).timestamp : null
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return null
  return value > 100_000_000_000 ? Math.floor(value / 1000) : Math.floor(value)
}

function shortIdOf(payload: unknown): string | null {
  return payload && typeof payload === 'object' ? (parseWahaMessageId((payload as { id?: unknown }).id)?.shortId ?? null) : null
}

async function reconcile(
  row: WahaConnection,
  sessions: Map<string, WahaSessionInfo>,
  supabase: ReturnType<typeof createServiceClient>,
  summary: Summary,
  deadline: number
) {
  const config = readWahaConfig(row.external_config)
  const sessionName = config.sessionName ?? wahaSessionName(row.id)
  let session = sessions.get(sessionName) ?? null

  // QR code pedido e nunca lido: tira a sessão para o WAHA não ficar gerando QR.
  // Canal que já foi pareado só para (apagar desfaria o pareamento no celular).
  if (config.pairingStartedAt && row.status !== 'connected' && olderThan(config.pairingStartedAt, PAIRING_ABANDONED_MS) && session?.status !== 'WORKING') {
    const keepPairing = Boolean(config.phone)
    if (session) {
      if (keepPairing) await stopWahaSession(sessionName)
      else await deleteWahaSession(sessionName)
      summary.cleaned += 1
    }
    await patchWahaConfig(row.id, { sessionName, sessionStatus: session && keepPairing ? 'STOPPED' : 'MISSING', pairingStartedAt: null, pairingBy: null }, supabase)
    return
  }

  // Canal desconectado pelo usuário com sessão ainda viva (o WAHA estava fora do ar na hora).
  // syncWahaConnection confere de novo se o canal continua desconectado antes de encerrar.
  if (row.status === 'disconnected' && !config.pairingStartedAt && session && session.status !== 'WORKING') {
    await deleteWahaSession(sessionName)
    summary.cleaned += 1
    if (config.sessionStatus !== 'MISSING') await patchWahaConfig(row.id, { sessionName, sessionStatus: 'MISSING' }, supabase)
    return
  }

  const before = row.status
  const { connection } = await syncWahaConnection(row, { session, service: supabase })
  const current = readWahaConfig(connection.external_config)
  if (before === 'disconnected' && connection.status === 'disconnected' && session?.status === 'WORKING' && !current.pairingStartedAt) {
    summary.cleaned += 1
    return
  }

  // Caiu sem perder o pareamento (reinício do servidor, falha de rede): tenta religar.
  // Canal parado por causa do limite do plano Free não é religado sozinho.
  const paired = Boolean(current.phone) && !current.needsQr && !current.pairingStartedAt && !current.limitHold
  if (
    paired &&
    connection.status !== 'disconnected' &&
    session &&
    (session.status === 'STOPPED' || session.status === 'FAILED') &&
    olderThan(current.lastRestartAt, RESTART_INTERVAL_MS)
  ) {
    await patchWahaConfig(connection.id, { lastRestartAt: new Date().toISOString() }, supabase)
    session = session.status === 'STOPPED' ? await startWahaSession(sessionName) : await restartWahaSession(sessionName)
    summary.restarted += 1
    // O resultado chega pelo aviso "session.status"; a próxima execução confere de novo.
    return
  }

  if (connection.status !== 'connected' || session?.status !== 'WORKING') return

  // Mensagens que o aviso em tempo real não entregou. Lê das mais antigas para as
  // mais novas, a partir do último ponto conferido; se não der tempo de ler
  // tudo, a próxima execução continua de onde esta parou (nada fica para trás).
  const startSeconds = Math.floor(
    Math.max(
      current.acceptFrom ? Date.parse(current.acceptFrom) : 0,
      current.lastSyncAt ? Date.parse(current.lastSyncAt) - SYNC_OVERLAP_MS : 0
    ) / 1000
  )
  const checkedAt = Date.now()
  let since = startSeconds
  let offset = 0
  let reachedSeconds = startSeconds
  let finished = false
  let failed = false
  /** Mensagem que falhou nesta execução (para contar as falhas seguidas). */
  let failedId: string | null = null
  /** Mensagem que já falhou STUCK_RUNS_LIMIT vezes seguidas: é pulada para não travar a fila. */
  const stuckSkip = current.syncStuckCount >= STUCK_RUNS_LIMIT ? current.syncStuckId : null
  let skippedStuck = false
  /** O WAHA devolveu as páginas na ordem pedida (da mais antiga para a mais nova). */
  let inOrder = true

  for (let page = 0; page < MAX_PAGES && !failed; page += 1) {
    if (Date.now() > deadline) {
      summary.partial = true
      break
    }
    const batch = await listWahaMessages(sessionName, 'all', { limit: PAGE_SIZE, offset, sinceSeconds: since > 0 ? since : undefined, order: 'asc' })

    // O que já está gravado não precisa passar de novo (é a grande maioria).
    const shortIds = batch.map(shortIdOf).filter((id): id is string => Boolean(id))
    const known = new Set<string>()
    if (shortIds.length > 0) {
      const { data, error: knownError } = await supabase
        .from('messages')
        .select('provider_message_id')
        .eq('workspace_id', connection.workspace_id)
        .in('provider_message_id', shortIds)
      if (knownError) throw new Error(`Falha ao conferir mensagens gravadas (${knownError.code})`)
      for (const item of data ?? []) if (item.provider_message_id) known.add(item.provider_message_id)
    }

    let outOfTime = false
    for (const payload of batch) {
      // Página pesada (muitas mídias): para no meio e continua daqui na próxima execução.
      if (Date.now() > deadline) {
        outOfTime = true
        break
      }
      const shortId = shortIdOf(payload)
      if (shortId && shortId === stuckSkip) {
        console.error('[WAHA Cron] Mensagem pulada: falhou em várias conferências seguidas', { connectionId: connection.id, messageId: shortId })
        summary.skipped += 1
        skippedStuck = true
      } else if (!shortId || !known.has(shortId)) {
        const outcome = await ingestWahaMessage(connection, payload, { live: false, service: supabase })
        if (outcome === 'inserted') summary.recovered += 1
        if (outcome === 'error') {
          failed = true
          failedId = shortId
          break
        }
      }
      const seconds = timestampSeconds(payload)
      if (seconds && seconds > reachedSeconds) reachedSeconds = seconds
    }
    if (failed) break
    if (outOfTime) {
      summary.partial = true
      break
    }

    // Só termina com a página vazia. Página "curta" não quer dizer fim: o WAHA
    // tira as reações depois de montar a página, então ela pode vir com menos
    // de 100 itens e ainda haver mensagens depois.
    if (batch.length === 0) {
      // Vazia pode ser só um bloco de reações e avisos internos que o WAHA
      // tirou depois de paginar. Só termina se não houver mensagem mais nova
      // que o ponto já lido; senão pula o bloco e segue.
      const newest = await listWahaMessages(sessionName, 'all', { limit: PAGE_SIZE, order: 'desc' })
      const newestSeconds = newest.reduce<number>((max, item) => Math.max(max, timestampSeconds(item) ?? 0), 0)
      // Nada listado nas mais novas também: não há o que buscar.
      if (newest.length === 0 || newestSeconds <= Math.max(reachedSeconds, since)) {
        finished = true
        break
      }
      offset += PAGE_SIZE
      continue
    }
    // Próxima página: a partir da hora da última lida. Se a página inteira é do
    // mesmo segundo, avança pelo deslocamento para não ler a mesma página de novo.
    const firstSeconds = timestampSeconds(batch[0])
    const lastSeconds = timestampSeconds(batch[batch.length - 1]) ?? since
    // Página fora da ordem pedida: segue só pelo deslocamento e, se não der para
    // ler tudo, não mexe no ponto de conferência (ele só anda com certeza).
    if (firstSeconds !== null && firstSeconds > lastSeconds) inOrder = false
    if (inOrder && lastSeconds > since) {
      since = lastSeconds
      offset = 0
    } else {
      offset += PAGE_SIZE
    }
  }

  // O ponto de conferência só anda até onde a leitura chegou de verdade. A
  // próxima execução recomeça um pouco antes dele (repetida não duplica).
  const syncedThrough = finished ? checkedAt : Math.min(checkedAt, reachedSeconds * 1000 + SYNC_OVERLAP_MS)
  if (!finished && !failed) summary.partial = true
  if (!inOrder) console.warn('[WAHA Cron] O servidor do WhatsApp devolveu as mensagens fora da ordem pedida')
  if (finished || (inOrder && reachedSeconds > startSeconds)) {
    await patchWahaConfig(connection.id, { lastSyncAt: new Date(syncedThrough).toISOString() }, supabase)
  }
  if (failed) summary.errors += 1

  // Conta as falhas seguidas da mesma mensagem; zera quando a fila andou além dela.
  if (failed && failedId) {
    const count = current.syncStuckId === failedId ? current.syncStuckCount + 1 : 1
    await patchWahaConfig(connection.id, { syncStuckId: failedId, syncStuckCount: count }, supabase)
  } else if (!failed && (skippedStuck || finished) && (current.syncStuckId || current.syncStuckCount > 0)) {
    await patchWahaConfig(connection.id, { syncStuckId: null, syncStuckCount: 0 }, supabase)
  }
}
