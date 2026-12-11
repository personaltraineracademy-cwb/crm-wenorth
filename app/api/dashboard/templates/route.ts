export const dynamic = 'force-dynamic'

import { createDashboardFromTemplate, listDashboardTemplates } from '@/lib/actions/dashboard'
import { readJsonBody, requireSessionResponse, resultResponse } from '../_shared'

export async function GET() {
  const denied = await requireSessionResponse()
  if (denied) return denied

  return resultResponse(await listDashboardTemplates())
}

export async function POST(request: Request) {
  const denied = await requireSessionResponse()
  if (denied) return denied

  const parsed = await readJsonBody(request)
  if (!parsed.ok) return parsed.response
  return resultResponse(await createDashboardFromTemplate(parsed.body), 201)
}
