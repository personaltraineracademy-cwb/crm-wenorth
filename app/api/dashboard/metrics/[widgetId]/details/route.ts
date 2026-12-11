export const dynamic = 'force-dynamic'

import { getWidgetRecords } from '@/lib/actions/dashboard'
import { requireSessionResponse, resultResponse } from '../../../_shared'

interface RouteParams {
  params: {
    widgetId: string
  }
}

export async function GET(_: Request, { params }: RouteParams) {
  const denied = await requireSessionResponse()
  if (denied) return denied

  return resultResponse(await getWidgetRecords(params.widgetId))
}
