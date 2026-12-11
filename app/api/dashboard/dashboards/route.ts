export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { createDashboard, getDashboardBuilderData } from '@/lib/actions/dashboard'
import { readJsonBody, requireSessionResponse, resultResponse } from '../_shared'

export async function GET() {
  const denied = await requireSessionResponse()
  if (denied) return denied

  try {
    const data = await getDashboardBuilderData()
    return NextResponse.json({ dashboards: data.dashboards, activeDashboard: data.activeDashboard })
  } catch (error) {
    console.error('[api/dashboard/dashboards]', error)
    return NextResponse.json({ error: 'Não foi possível carregar os painéis.' }, { status: 500 })
  }
}

export async function POST(request: Request) {
  const denied = await requireSessionResponse()
  if (denied) return denied

  const parsed = await readJsonBody(request)
  if (!parsed.ok) return parsed.response
  return resultResponse(await createDashboard(parsed.body), 201)
}
