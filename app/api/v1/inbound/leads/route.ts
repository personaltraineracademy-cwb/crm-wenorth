export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { authorize, readBody } from '@/lib/api/http'
import { ok, created, apiError } from '@/lib/api/response'
import { SCOPES } from '@/lib/api/scopes'
import { InboundLeadSchema, processInboundLead } from '@/lib/services/inbound-lead-service'

/**
 * POST /api/v1/inbound/leads — recebe um lead (contato + negócio) com deduplicação.
 * Escopos: contacts:write e deals:write.
 */
export async function POST(request: Request) {
  const auth = await authorize(request, [SCOPES.CONTACTS_WRITE, SCOPES.DEALS_WRITE])
  if (!auth.ok) return auth.response
  const ctx = auth.value

  const body = await readBody(request, InboundLeadSchema)
  if (!body.ok) return body.response

  const result = await processInboundLead(body.value, ctx.workspaceId, ctx.supabase, { actorUserId: ctx.createdBy })
  if (result.error) return apiError(result.error.code, result.error.message, result.error.status)

  return result.data.action === 'contact_created_deal_created' ? created(result.data) : ok(result.data)
}
