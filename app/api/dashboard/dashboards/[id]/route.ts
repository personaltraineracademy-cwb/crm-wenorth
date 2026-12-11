export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { deleteDashboard, duplicateDashboard, updateDashboard } from '@/lib/actions/dashboard'
import { isRecordBody, readJsonBody, requireSessionResponse, resultResponse } from '../../_shared'

interface RouteParams {
  params: {
    id: string
  }
}

export async function PATCH(request: Request, { params }: RouteParams) {
  const denied = await requireSessionResponse()
  if (denied) return denied

  const parsed = await readJsonBody(request)
  if (!parsed.ok) return parsed.response
  return resultResponse(await updateDashboard(params.id, parsed.body))
}

export async function POST(request: Request, { params }: RouteParams) {
  const denied = await requireSessionResponse()
  if (denied) return denied

  const parsed = await readJsonBody(request)
  if (!parsed.ok) return parsed.response
  if (!isRecordBody(parsed.body) || parsed.body.action !== 'duplicate') {
    return NextResponse.json({ error: 'Ação inválida.' }, { status: 400 })
  }
  return resultResponse(await duplicateDashboard(params.id), 201)
}

export async function DELETE(_: Request, { params }: RouteParams) {
  const denied = await requireSessionResponse()
  if (denied) return denied

  return resultResponse(await deleteDashboard(params.id))
}
