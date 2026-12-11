import { NextRequest, NextResponse } from 'next/server'
import { parseJsonObject } from '@/lib/channels/inbound'
import { createServiceClient } from '@/lib/supabase/service'
import { connectionIdFromSession, getWahaConfig } from '@/lib/waha/config'
import { applyWahaAck, applyWahaEdit, applyWahaRevoke, ingestWahaMessage } from '@/lib/waha/ingest'
import { parseWahaEvent, parseWahaMe, sessionFailureReason, verifyWahaSignature } from '@/lib/waha/payload'
import { loadWahaConnection, syncWahaConnection } from '@/lib/waha/session'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 60

/** Os avisos trazem o conteúdo bruto da mensagem, mas nunca o arquivo de mídia. */
const MAX_BODY_BYTES = 2 * 1024 * 1024

function reply(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
}

/** Lê o corpo até o limite; passou disso, para de ler e devolve null. */
async function readBody(req: NextRequest): Promise<string | null> {
  const declared = Number(req.headers.get('content-length') ?? '')
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return null
  if (!req.body) return ''

  const reader = req.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > MAX_BODY_BYTES) {
      await reader.cancel().catch(() => {})
      return null
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))).toString('utf8')
}

/**
 * Avisos do servidor WAHA (WhatsApp por QR code): mensagens, entrega/leitura,
 * edição, exclusão e mudança de estado da sessão.
 *
 * Autenticação: assinatura HMAC-SHA512 do corpo (cabeçalho X-Webhook-Hmac), com
 * o segredo WAHA_WEBHOOK_HMAC_KEY. Sem assinatura válida, nada é lido nem gravado.
 *
 * Respostas: 200 para tudo o que foi tratado ou ignorado de propósito (o WAHA
 * repete o aviso a cada resposta diferente de 2xx); 500 só quando falhou gravar,
 * para ele tentar de novo.
 */
export async function POST(req: NextRequest) {
  const config = getWahaConfig()
  if (!config) return reply({ error: 'WhatsApp por QR code não configurado' }, 503)

  const signature = req.headers.get('x-webhook-hmac')
  if (!signature) return reply({ error: 'Não autorizado' }, 401)

  const bodyText = await readBody(req)
  if (bodyText === null) return reply({ error: 'Corpo grande demais' }, 413)

  if (!verifyWahaSignature(bodyText, signature, req.headers.get('x-webhook-hmac-algorithm'), config.webhookKey)) {
    return reply({ error: 'Não autorizado' }, 401)
  }

  const event = parseWahaEvent(parseJsonObject(bodyText))
  if (!event) return reply({ ok: true, ignored: 'formato' })

  // O mesmo servidor WAHA pode atender outros sistemas: só tratamos as sessões do CRM.
  const connectionId = connectionIdFromSession(event.session)
  if (!connectionId) return reply({ ok: true, ignored: 'sessao_de_outro_sistema' })

  try {
    const supabase = createServiceClient()
    let connection = await loadWahaConnection(connectionId, supabase)
    if (!connection) return reply({ ok: true, ignored: 'canal_inexistente' })

    if (event.event === 'session.status') {
      await syncWahaConnection(connection, { failureReason: sessionFailureReason(event.payload.data), service: supabase })
      return reply({ ok: true })
    }

    if (connection.status !== 'connected') {
      // A primeira mensagem pode chegar antes do aviso de "conectado": confere o estado agora.
      connection = (await syncWahaConnection(connection, { service: supabase })).connection
      if (connection.status !== 'connected') return reply({ ok: true, ignored: 'canal_desconectado' })
    }

    switch (event.event) {
      case 'message':
      case 'message.any': {
        const outcome = await ingestWahaMessage(connection, event.payload, { live: true, me: parseWahaMe(event.me), service: supabase })
        if (outcome === 'error') return reply({ error: 'Erro interno' }, 500)
        return reply({ ok: true, result: outcome })
      }
      case 'message.ack':
        await applyWahaAck(connection, event.payload, supabase, true)
        return reply({ ok: true })
      case 'message.edited':
        await applyWahaEdit(connection, event.payload, supabase, true)
        return reply({ ok: true })
      case 'message.revoked':
        await applyWahaRevoke(connection, event.payload, supabase, true)
        return reply({ ok: true })
      default:
        return reply({ ok: true, ignored: 'evento' })
    }
  } catch (error) {
    console.error('[WAHA Webhook] Falha ao tratar o aviso', event.event, error instanceof Error ? error.name : 'erro')
    return reply({ error: 'Erro interno' }, 500)
  }
}
