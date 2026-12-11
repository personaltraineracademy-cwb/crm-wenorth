export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { authorize, dbError, emptyUpdate, isUuid, notFound, readBody } from '@/lib/api/http'
import { ok, noContent } from '@/lib/api/response'
import { SCOPES } from '@/lib/api/scopes'
import { checkLinks, getStageInWorkspace, unprocessable } from '@/lib/api/references'
import { afterDealUpdated } from '@/lib/api/deal-events'
import { dispatchEvent } from '@/lib/webhooks/dispatcher'
import { WEBHOOK_EVENTS } from '@/lib/webhooks/events'
import type { Database } from '@/types/supabase'
import { UpdateDealSchema } from '../schemas'

type Params = { params: Promise<{ id: string }> }
type DealUpdate = Database['public']['Tables']['deals']['Update']

/** GET /api/v1/deals/{id}. Escopo: deals:read. */
export async function GET(request: Request, { params }: Params) {
  const auth = await authorize(request, SCOPES.DEALS_READ)
  if (!auth.ok) return auth.response
  const { supabase, workspaceId } = auth.value

  const { id } = await params
  if (!isUuid(id)) return notFound('Negócio')

  const { data, error } = await supabase
    .from('deals')
    .select('*')
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .maybeSingle()

  if (error) return dbError(error, 'Não foi possível carregar o negócio.')
  if (!data) return notFound('Negócio')
  return ok(data)
}

/**
 * PATCH /api/v1/deals/{id}. Escopo: deals:write.
 * A etapa é a fonte da verdade: stage_id muda o status (e o funil, se a etapa
 * for de outro funil); só status move o negócio para a etapa de ganho/perda/aberta
 * do funil; com os dois, vale a etapa. A resposta é a linha relida do banco.
 */
export async function PATCH(request: Request, { params }: Params) {
  const auth = await authorize(request, SCOPES.DEALS_WRITE)
  if (!auth.ok) return auth.response
  const ctx = auth.value
  const { supabase, workspaceId } = ctx

  const { id } = await params
  if (!isUuid(id)) return notFound('Negócio')

  const body = await readBody(request, UpdateDealSchema)
  if (!body.ok) return body.response
  if (Object.keys(body.value).length === 0) return emptyUpdate()
  const { contact_id, stage_id, status, ...fields } = body.value

  const { data: current, error: currentError } = await supabase
    .from('deals')
    .select('id, stage_id, status, pipeline_id, lead_id')
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .maybeSingle()
  if (currentError) return dbError(currentError, 'Não foi possível carregar o negócio.')
  if (!current) return notFound('Negócio')

  const update: DealUpdate = { ...fields }
  if (contact_id !== undefined) update.lead_id = contact_id

  let resultingStatus = current.status
  if (stage_id) {
    const stage = await getStageInWorkspace(supabase, workspaceId, stage_id)
    if (!stage) return unprocessable('stage_id não corresponde a uma etapa deste workspace.')
    if (stage.id !== current.stage_id) update.stage_id = stage.id
    resultingStatus = stage.status_kind
  } else if (status && status !== current.status) {
    update.status = status // o gatilho do banco leva para a etapa certa
    resultingStatus = status
  }

  // Motivo de perda só vale para negócio perdido.
  if (resultingStatus !== 'lost') {
    if (update.lost_reason !== undefined || resultingStatus !== current.status) update.lost_reason = null
  }

  const linkError = await checkLinks(supabase, workspaceId, {
    leadId: contact_id,
    companyId: fields.company_id,
    ownerId: fields.owner_id,
  })
  if (linkError) return linkError

  if (Object.keys(update).length === 0) {
    const { data } = await supabase.from('deals').select('*').eq('id', id).eq('workspace_id', workspaceId).single()
    return ok(data)
  }

  const { data, error } = await supabase
    .from('deals')
    .update(update)
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .select()
    .maybeSingle()

  if (error) return dbError(error, 'Não foi possível alterar o negócio.')
  if (!data) return notFound('Negócio')

  await afterDealUpdated(ctx, current, data, update)
  return ok(data)
}

/** DELETE /api/v1/deals/{id}. Escopo: deals:write. */
export async function DELETE(request: Request, { params }: Params) {
  const auth = await authorize(request, SCOPES.DEALS_WRITE)
  if (!auth.ok) return auth.response
  const { supabase, workspaceId } = auth.value

  const { id } = await params
  if (!isUuid(id)) return notFound('Negócio')

  const { data, error } = await supabase
    .from('deals')
    .delete()
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .select('id')

  if (error) return dbError(error, 'Não foi possível excluir o negócio.')
  if (!data || data.length === 0) return notFound('Negócio')

  dispatchEvent(workspaceId, WEBHOOK_EVENTS.DEAL_DELETED, { id }).catch(() => {})
  return noContent()
}
