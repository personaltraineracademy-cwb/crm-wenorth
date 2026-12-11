import { NextResponse } from 'next/server'
import { requireAdmin } from '@/lib/auth/guards'
import { createServiceClient } from '@/lib/supabase/service'
import { WahaError } from '@/lib/waha/client'
import { isWahaConfigured } from '@/lib/waha/config'
import { describeWahaFailure } from '@/lib/waha/send'
import { describeWahaChannel, loadWorkspaceWahaConnection, syncWahaConnection } from '@/lib/waha/session'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

function json(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
}

/**
 * Estado do WhatsApp por QR code deste workspace, para a tela de conexão.
 * Enquanto a janela do QR code está aberta, a tela chama esta rota a cada
 * poucos segundos; cada chamada confere a sessão no WAHA e acerta o canal.
 */
export async function GET() {
  const guard = await requireAdmin('Apenas administradores podem consultar canais.')
  if (!guard.ok) return json({ error: guard.error }, 403)

  if (!isWahaConfigured()) return json({ state: 'not_configured', connectionId: null, phone: null, name: null, message: null, qr: null })

  const service = createServiceClient()
  const connection = await loadWorkspaceWahaConnection(guard.ctx.workspaceId, service)
  if (!connection) return json({ state: 'idle', connectionId: null, phone: null, name: null, message: null, qr: null })

  try {
    return json({ ...(await describeWahaChannel(await syncWahaConnection(connection, { service }))) })
  } catch (error) {
    console.error('[WAHA] Falha ao consultar o estado', error instanceof WahaError ? error.code : error instanceof Error ? error.name : 'erro')
    return json({
      state: 'unreachable',
      connectionId: connection.id,
      phone: null,
      name: null,
      message: describeWahaFailure(error, 'Não foi possível consultar o WhatsApp agora. Tentando de novo…'),
      qr: null,
    })
  }
}
