export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { z } from 'zod'
import { authorize, dbError, notFound, pageResponse, pagination, readBody, uuidParam } from '@/lib/api/http'
import { created, apiError } from '@/lib/api/response'
import { SCOPES } from '@/lib/api/scopes'
import { requiredName, uuid } from '@/lib/api/schemas'
import { dealInWorkspace, unprocessable } from '@/lib/api/references'
import { dispatchEvent } from '@/lib/webhooks/dispatcher'
import { WEBHOOK_EVENTS } from '@/lib/webhooks/events'

const CreateNoteSchema = z
  .object({
    deal_id: uuid,
    details: requiredName(5000),
  })
  .strict()

/** GET /api/v1/notes?deal_id= — notas do negócio. Escopo: deals:read. */
export async function GET(request: Request) {
  const auth = await authorize(request, SCOPES.DEALS_READ)
  if (!auth.ok) return auth.response
  const { supabase, workspaceId } = auth.value

  const url = new URL(request.url)
  const dealId = uuidParam(url, 'deal_id')
  if (!dealId.ok) return dealId.response
  if (!dealId.value) return apiError('VALIDATION_ERROR', 'O parâmetro deal_id é obrigatório.', 400)
  const page = pagination(url)
  if (!page.ok) return page.response
  const p = page.value

  if (!(await dealInWorkspace(supabase, workspaceId, dealId.value))) return notFound('Negócio')

  const result = await supabase
    .from('deal_history')
    .select('*', { count: 'exact' })
    .eq('deal_id', dealId.value)
    .eq('workspace_id', workspaceId)
    .eq('event_type', 'note_added')
    .order('created_at', { ascending: false })
    .order('id', { ascending: true })
    .range(p.offset, p.offset + p.limit - 1)

  const id = dealId.value
  return pageResponse(
    result,
    p,
    () =>
      supabase
        .from('deal_history')
        .select('id', { count: 'exact', head: true })
        .eq('deal_id', id)
        .eq('workspace_id', workspaceId)
        .eq('event_type', 'note_added'),
    'Não foi possível listar as notas.'
  )
}

/** POST /api/v1/notes — adiciona uma nota ao negócio. Escopo: deals:write. */
export async function POST(request: Request) {
  const auth = await authorize(request, SCOPES.DEALS_WRITE)
  if (!auth.ok) return auth.response
  const ctx = auth.value
  const { supabase, workspaceId } = ctx

  const body = await readBody(request, CreateNoteSchema)
  if (!body.ok) return body.response
  const { deal_id, details } = body.value

  if (!(await dealInWorkspace(supabase, workspaceId, deal_id))) {
    return unprocessable('deal_id não corresponde a um negócio deste workspace.')
  }

  const { data, error } = await supabase
    .from('deal_history')
    .insert({
      deal_id,
      workspace_id: workspaceId,
      user_id: ctx.createdBy,
      event_type: 'note_added',
      details,
    })
    .select()
    .single()

  if (error) return dbError(error, 'Não foi possível adicionar a nota.')

  dispatchEvent(workspaceId, WEBHOOK_EVENTS.NOTE_ADDED, { id: data.id, deal_id, details }).catch(() => {})
  return created(data)
}
