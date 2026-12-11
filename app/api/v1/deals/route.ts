export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import {
  authorize,
  dbError,
  enumParam,
  pageResponse,
  pagination,
  readBody,
  searchParam,
  sortParam,
  uuidParam,
} from '@/lib/api/http'
import { created, apiError } from '@/lib/api/response'
import { SCOPES } from '@/lib/api/scopes'
import { DEAL_STATUSES, TEMPERATURES } from '@/lib/api/schemas'
import {
  checkLinks,
  getStageInWorkspace,
  getWorkspaceOwnerId,
  pipelineInWorkspace,
  unprocessable,
} from '@/lib/api/references'
import { afterDealCreated } from '@/lib/api/deal-events'
import { CreateDealSchema, DEAL_SORT_FIELDS } from './schemas'

/** GET /api/v1/deals — lista paginada. Escopo: deals:read. */
export async function GET(request: Request) {
  const auth = await authorize(request, SCOPES.DEALS_READ)
  if (!auth.ok) return auth.response
  const { supabase, workspaceId } = auth.value

  const url = new URL(request.url)
  const page = pagination(url)
  if (!page.ok) return page.response
  const pipelineId = uuidParam(url, 'pipeline_id')
  if (!pipelineId.ok) return pipelineId.response
  const stageId = uuidParam(url, 'stage_id')
  if (!stageId.ok) return stageId.response
  const contactId = uuidParam(url, 'contact_id')
  if (!contactId.ok) return contactId.response
  const companyId = uuidParam(url, 'company_id')
  if (!companyId.ok) return companyId.response
  const ownerId = uuidParam(url, 'owner_id')
  if (!ownerId.ok) return ownerId.response
  const status = enumParam(url, 'status', DEAL_STATUSES)
  if (!status.ok) return status.response
  const temperature = enumParam(url, 'temperature', TEMPERATURES)
  if (!temperature.ok) return temperature.response
  const sort = sortParam(url, DEAL_SORT_FIELDS, '-created_at')
  if (!sort.ok) return sort.response
  const query = searchParam(url)
  const p = page.value

  // Mesma consulta, com os mesmos filtros, para a lista e para a recontagem.
  const filtered = (head: boolean) => {
    let q = supabase.from('deals').select('*', { count: 'exact', head }).eq('workspace_id', workspaceId)
    if (query) q = q.ilike('title', `%${query}%`)
    if (pipelineId.value) q = q.eq('pipeline_id', pipelineId.value)
    if (stageId.value) q = q.eq('stage_id', stageId.value)
    if (status.value) q = q.eq('status', status.value)
    if (contactId.value) q = q.eq('lead_id', contactId.value)
    if (companyId.value) q = q.eq('company_id', companyId.value)
    if (ownerId.value) q = q.eq('owner_id', ownerId.value)
    if (temperature.value) q = q.eq('temperature', temperature.value)
    return q
  }

  const result = await filtered(false)
    .order(sort.value.field, { ascending: sort.value.ascending, nullsFirst: false })
    .order('id', { ascending: true })
    .range(p.offset, p.offset + p.limit - 1)

  return pageResponse(
    result,
    p,
    () => filtered(true),
    'Não foi possível listar os negócios.'
  )
}

/** POST /api/v1/deals — cria um negócio. O status vem da etapa. Escopo: deals:write. */
export async function POST(request: Request) {
  const auth = await authorize(request, SCOPES.DEALS_WRITE)
  if (!auth.ok) return auth.response
  const ctx = auth.value
  const { supabase, workspaceId } = ctx

  const body = await readBody(request, CreateDealSchema)
  if (!body.ok) return body.response
  const { contact_id, stage_id, status, owner_id, pipeline_id, ...fields } = body.value

  if (!(await pipelineInWorkspace(supabase, workspaceId, pipeline_id))) {
    return unprocessable('pipeline_id não corresponde a um funil deste workspace.')
  }

  // Etapa: a informada (precisa ser do funil) ou a que representa o status pedido.
  let stageId: string
  let stageKind: string
  if (stage_id) {
    const stage = await getStageInWorkspace(supabase, workspaceId, stage_id)
    if (!stage || stage.pipeline_id !== pipeline_id) return unprocessable('stage_id não corresponde a uma etapa deste funil.')
    stageId = stage.id
    stageKind = stage.status_kind
  } else {
    const kind = status ?? 'open'
    const { data: stages } = await supabase
      .from('pipeline_stages')
      .select('id, status_kind')
      .eq('pipeline_id', pipeline_id)
      .eq('status_kind', kind)
      .order('order_index', { ascending: true })
      .order('id', { ascending: true })
      .limit(1)
    const stage = stages?.[0]
    if (!stage) {
      const label = kind === 'won' ? 'de ganho' : kind === 'lost' ? 'de perda' : 'aberta'
      return unprocessable(`Este funil não tem etapa ${label}.`)
    }
    stageId = stage.id
    stageKind = stage.status_kind
  }

  const linkError = await checkLinks(supabase, workspaceId, {
    leadId: contact_id,
    companyId: fields.company_id,
    ownerId: owner_id,
  })
  if (linkError) return linkError

  const ownerId = owner_id ?? (await getWorkspaceOwnerId(supabase, workspaceId))
  if (!ownerId) return apiError('INTERNAL_ERROR', 'Workspace sem dono definido.', 500)

  const { data, error } = await supabase
    .from('deals')
    .insert({
      ...fields,
      // Motivo de perda só vale para negócio perdido.
      lost_reason: stageKind === 'lost' ? fields.lost_reason ?? null : null,
      lead_id: contact_id ?? null,
      pipeline_id,
      stage_id: stageId,
      workspace_id: workspaceId,
      owner_id: ownerId,
    })
    .select()
    .single()

  if (error) return dbError(error, 'Não foi possível criar o negócio.')

  await afterDealCreated(ctx, data)
  return created(data)
}
