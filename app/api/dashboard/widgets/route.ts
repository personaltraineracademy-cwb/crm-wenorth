export const dynamic = 'force-dynamic'

import { createWidget } from '@/lib/actions/dashboard'
import { readJsonBody, requireSessionResponse, resultResponse } from '../_shared'

export async function POST(request: Request) {
  const denied = await requireSessionResponse()
  if (denied) return denied

  const parsed = await readJsonBody(request)
  if (!parsed.ok) return parsed.response
  return resultResponse(await createWidget(parsed.body), 201)
}
