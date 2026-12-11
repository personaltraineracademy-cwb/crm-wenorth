export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { getDashboardBuilderData } from '@/lib/actions/dashboard'
import { requireSessionResponse } from '../_shared'

export async function GET(request: Request) {
  const denied = await requireSessionResponse()
  if (denied) return denied

  const dashboardId = new URL(request.url).searchParams.get('dashboardId')
  if (dashboardId !== null && !z.string().uuid().safeParse(dashboardId).success) {
    return NextResponse.json({ error: 'Painel não encontrado.' }, { status: 404 })
  }

  try {
    const data = await getDashboardBuilderData(dashboardId ?? undefined, { includeWidgets: true })
    // Painel pedido que não é deste workspace (ou não existe): 404, sem cair em outro painel.
    if (!data.activeDashboard || (dashboardId && data.activeDashboard.id !== dashboardId)) {
      return NextResponse.json({ error: 'Painel não encontrado.' }, { status: 404 })
    }
    return NextResponse.json({
      dashboardId: data.activeDashboard.id,
      widgets: data.widgets,
      results: data.widgetResults,
    })
  } catch (error) {
    console.error('[api/dashboard/metrics]', error)
    return NextResponse.json({ error: 'Não foi possível calcular as métricas.' }, { status: 500 })
  }
}
