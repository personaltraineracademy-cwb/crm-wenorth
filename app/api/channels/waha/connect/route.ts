import { randomUUID } from 'crypto'
import { NextRequest, NextResponse } from 'next/server'
import { requireAdmin } from '@/lib/auth/guards'
import { CHANNEL_LIMIT_MESSAGE, canConnectChannel } from '@/lib/channels/limits'
import { createServiceClient } from '@/lib/supabase/service'
import {
  WahaError,
  createWahaSession,
  deleteWahaSession,
  getWahaSession,
  restartWahaSession,
  startWahaSession,
  stopWahaSession,
} from '@/lib/waha/client'
import { isWahaConfigured, wahaSessionName } from '@/lib/waha/config'
import { describeWahaFailure } from '@/lib/waha/send'
import {
  WAHA_CONNECTION_COLUMNS,
  describeWahaChannel,
  loadWahaConnection,
  loadWorkspaceWahaConnection,
  patchWahaConfig,
  readWahaConfig,
  syncWahaConnection,
  type WahaChannelConfig,
  type WahaConnection,
} from '@/lib/waha/session'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 60

const NOT_AVAILABLE = 'O WhatsApp por QR code ainda não está disponível neste ambiente.'
const ADMIN_ONLY = 'Apenas administradores podem conectar canais.'

function json(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
}

/**
 * Começa (ou retoma) a conexão do WhatsApp por QR code neste workspace.
 * Cria o canal se ainda não existir, garante a sessão no WAHA e devolve o
 * estado para a tela, que passa a consultar /api/channels/waha/status.
 *
 * Corpo opcional: { "fresh": true } apaga a sessão anterior e gera um QR novo.
 */
export async function POST(request: NextRequest) {
  const guard = await requireAdmin(ADMIN_ONLY)
  if (!guard.ok) return json({ error: guard.error }, 403)
  const { workspaceId, defaultOwnerId } = guard.ctx

  if (!isWahaConfigured()) return json({ state: 'not_configured', error: NOT_AVAILABLE }, 503)

  const body = (await request.json().catch(() => null)) as { fresh?: unknown } | null
  const fresh = body?.fresh === true

  const service = createServiceClient()
  let connection = await loadWorkspaceWahaConnection(workspaceId, service)

  // Plano Free: 1 canal conectado. O banco confere de novo na hora de conectar.
  if (!(await canConnectChannel(workspaceId, { ignoreConnectionId: connection?.id ?? null }))) {
    return json({ error: CHANNEL_LIMIT_MESSAGE }, 403)
  }

  if (!connection) {
    const id = randomUUID()
    const { data: created, error } = await service
      .from('channel_connections')
      .insert({
        id,
        workspace_id: workspaceId,
        provider: 'whatsapp_waha',
        status: 'disconnected',
        connected_by: defaultOwnerId,
        account_name: 'WhatsApp',
        external_config: { sessionName: wahaSessionName(id) },
      })
      .select(WAHA_CONNECTION_COLUMNS)
      .single()
    if (created) connection = created
    else if (error?.code === '23505') connection = await loadWorkspaceWahaConnection(workspaceId, service)
    if (!connection) return json({ error: 'Não foi possível preparar o canal. Tente de novo.' }, 500)
  }

  const previous = connection
  const previousConfig = readWahaConfig(previous.external_config)
  /** Chaves gravadas ao pedir o QR code; se o WAHA não responder, voltam ao que eram. */
  let undo: Partial<WahaChannelConfig> | null = null
  let undoStatus = false

  try {
    if (connection.status === 'connected' && !fresh) {
      return json({ ...(await describeWahaChannel(await syncWahaConnection(connection, { service }))) })
    }

    const sessionName = previousConfig.sessionName ?? wahaSessionName(connection.id)

    // Marca o começo do pareamento: nada anterior a este instante entra no CRM.
    // Grava só estas chaves (as outras podem estar sendo gravadas por um aviso do
    // WAHA neste instante). "Quem conectou" só muda quando o WhatsApp conectar de fato.
    const pairing: Partial<WahaChannelConfig> = {
      sessionName,
      pairingStartedAt: new Date().toISOString(),
      pairingBy: defaultOwnerId,
      needsQr: false,
      limitHold: false,
      ...(fresh ? { phone: null, acceptFrom: null, lastSyncAt: null } : {}),
    }
    if (!(await patchWahaConfig(connection.id, pairing, service))) {
      return json({ error: 'Não foi possível preparar o canal. Tente de novo.' }, 500)
    }
    undo = {
      pairingStartedAt: previousConfig.pairingStartedAt,
      pairingBy: previousConfig.pairingBy,
      needsQr: previousConfig.needsQr,
      limitHold: previousConfig.limitHold,
      ...(fresh ? { phone: previousConfig.phone, acceptFrom: previousConfig.acceptFrom, lastSyncAt: previousConfig.lastSyncAt } : {}),
    }
    // O estado do canal (erro, desconectado) só muda quando o WhatsApp conectar de
    // fato. A exceção é o QR novo pedido com o canal conectado: ele sai do ar já.
    if (fresh && connection.status === 'connected') {
      await service.from('channel_connections').update({ status: 'disconnected' }).eq('id', connection.id).eq('status', 'connected')
      undoStatus = true
    }
    connection = (await loadWahaConnection(connection.id, service)) ?? connection

    let session = await getWahaSession(sessionName)
    // Tentativa anterior parada pedindo chave de acesso (passkey): uma nova
    // tentativa começa do zero, com QR code novo.
    const stuckOnPasskey = session?.status === 'PASSKEY_REQUIRED' || session?.status === 'PASSKEY_CONFIRMATION_REQUIRED'
    if (session && (fresh || stuckOnPasskey)) {
      await deleteWahaSession(sessionName)
      session = null
    }

    if (!session) {
      session = await createWahaSession(sessionName, { 'pipeflow.connection': connection.id, 'pipeflow.workspace': workspaceId }).catch(
        async (error: unknown) => {
          // Dois cliques ao mesmo tempo: a sessão acabou de ser criada pelo outro.
          if (error instanceof WahaError && error.code === 'already_exists') return getWahaSession(sessionName)
          throw error
        }
      )
    } else if (session.status === 'STOPPED') {
      session = await startWahaSession(sessionName)
    } else if (session.status === 'FAILED') {
      session = await restartWahaSession(sessionName)
    }

    const result = await syncWahaConnection(connection, { session: session ?? null, service })
    return json({ ...(await describeWahaChannel(result)) })
  } catch (error) {
    console.error('[WAHA] Falha ao iniciar a conexão', error instanceof WahaError ? error.code : error instanceof Error ? error.name : 'erro')
    // Não deu para falar com o WAHA: o canal volta a ficar como estava.
    if (undo) await patchWahaConfig(previous.id, undo, service)
    if (undoStatus) {
      await service.from('channel_connections').update({ status: previous.status }).eq('id', previous.id).eq('status', 'disconnected')
    }
    const unreachable = error instanceof WahaError && (error.code === 'unreachable' || error.code === 'unauthorized')
    return json(
      { state: unreachable ? 'unreachable' : 'failed', error: describeWahaFailure(error, 'Não foi possível iniciar a conexão com o WhatsApp. Tente de novo.') },
      502
    )
  }
}

/**
 * Cancela um pareamento em andamento (o usuário fechou a janela do QR code).
 * Canal já conectado não é afetado: para desconectar existe o botão próprio.
 */
export async function DELETE() {
  const guard = await requireAdmin(ADMIN_ONLY)
  if (!guard.ok) return json({ error: guard.error }, 403)

  const service = createServiceClient()
  const connection: WahaConnection | null = await loadWorkspaceWahaConnection(guard.ctx.workspaceId, service)
  if (!connection || connection.status === 'connected') return json({ ok: true })

  const config = readWahaConfig(connection.external_config)
  if (!config.pairingStartedAt) return json({ ok: true })

  const sessionName = config.sessionName ?? wahaSessionName(connection.id)
  if (isWahaConfigured()) {
    // Leu o QR no último segundo? Então a conexão vale e não cancelamos nada.
    const session = await getWahaSession(sessionName).catch(() => null)
    if (session?.status === 'WORKING') {
      await syncWahaConnection(connection, { session, service }).catch(() => {})
      return json({ ok: true })
    }
    // Canal que já esteve conectado e ainda está religando: a sessão fica, para
    // voltar sozinha se o pareamento continuar valendo.
    const stillResuming = session?.status === 'STARTING' && connection.status === 'error' && Boolean(config.phone)
    if (stillResuming) {
      // nada a fazer
    } else if (config.phone && session) {
      // Canal que já foi pareado: só para a sessão. Apagar desfaria o pareamento
      // e o cliente teria de ler o QR code de novo no celular.
      await stopWahaSession(sessionName).catch(() => {})
      await patchWahaConfig(connection.id, { sessionName, sessionStatus: 'STOPPED', pairingStartedAt: null, pairingBy: null }, service)
      return json({ ok: true })
    } else {
      await deleteWahaSession(sessionName).catch(() => {})
    }
  }

  await patchWahaConfig(connection.id, { sessionName, sessionStatus: 'MISSING', pairingStartedAt: null, pairingBy: null }, service)
  return json({ ok: true })
}
