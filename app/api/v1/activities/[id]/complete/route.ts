export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { authorize } from '@/lib/api/http'
import { SCOPES } from '@/lib/api/scopes'
import { toggleActivity } from '../../toggle'

/** POST /api/v1/activities/{id}/complete — conclui a atividade (idempotente). Escopo: activities:write. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authorize(request, SCOPES.ACTIVITIES_WRITE)
  if (!auth.ok) return auth.response
  const { id } = await params
  return toggleActivity(auth.value, id, true)
}
