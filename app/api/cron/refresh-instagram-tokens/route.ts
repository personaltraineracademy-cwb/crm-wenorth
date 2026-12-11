import { NextResponse } from 'next/server'
import { isAuthorizedCronRequest } from '@/lib/cron/auth'
import { refreshInstagramTokens } from '@/lib/cron/refresh-instagram-tokens'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** Só aceita "Authorization: Bearer <CRON_SECRET>" (comparação em tempo constante, falha fechada). */
export async function GET(request: Request) {
  if (!isAuthorizedCronRequest(request)) {
    return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
  }

  try {
    const result = await refreshInstagramTokens()
    // Só contagens: nada de token, id de conexão ou texto de erro interno na resposta.
    return NextResponse.json(result, { status: result.success ? 200 : 500 })
  } catch {
    console.error('[cron/refresh-instagram-tokens] Erro inesperado')
    return NextResponse.json({ success: false, error: 'Erro interno' }, { status: 500 })
  }
}
