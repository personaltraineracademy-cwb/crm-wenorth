export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { authorize, dbError, enumParam, pageResponse, pagination, readBody, uuidParam } from '@/lib/api/http'
import { created } from '@/lib/api/response'
import { SCOPES } from '@/lib/api/scopes'
import { dealInWorkspace, isWorkspaceMember, unprocessable } from '@/lib/api/references'
import { addDealHistoryEvent } from '@/lib/services/history-service'
import { dispatchEvent } from '@/lib/webhooks/dispatcher'
import { WEBHOOK_EVENTS } from '@/lib/webhooks/events'
import { CreateActivitySchema } from './schemas'

/** GET /api/v1/activities — lista paginada (filtros deal_id e completed). Escopo: activities:read. */
export async function GET(request: Request) {
  const auth = await authorize(request, SCOPES.ACTIVITIES_READ)
  if (!auth.ok) return auth.response
  const { supabase, workspaceId } = auth.value

  const url = new URL(request.url)
  const page = pagination(url)
  if (!page.ok) return page.response
  const dealId = uuidParam(url, 'deal_id')
  if (!dealId.ok) return dealId.response
  const completed = enumParam(url, 'completed', ['true', 'false'] as const)
  if (!completed.ok) return completed.response
  const p = page.value

  // Mesma consulta, com os mesmos filtros, para a lista e para a recontagem.
  const filtered = (head: boolean) => {
    let q = supabase.from('deal_activities').select('*', { count: 'exact', head }).eq('workspace_id', workspaceId)
    if (dealId.value) q = q.eq('deal_id', dealId.value)
    if (completed.value === 'true') q = q.not('completed_at', 'is', null)
    if (completed.value === 'false') q = q.is('completed_at', null)
    return q
  }

  const result = await filtered(false)
    .order('day_offset', { ascending: true })
    .order('order_index', { ascending: true })
    .order('id', { ascending: true })
    .range(p.offset, p.offset + p.limit - 1)

  return pageResponse(
    result,
    p,
    () => filtered(true),
    'Não foi possível listar as atividades.'
  )
}

/** POST /api/v1/activities — cria uma atividade num negócio. Escopo: activities:write. */
export async function POST(request: Request) {
  const auth = await authorize(request, SCOPES.ACTIVITIES_WRITE)
  if (!auth.ok) return auth.response
  const ctx = auth.value
  const { supabase, workspaceId } = ctx

  const body = await readBody(request, CreateActivitySchema)
  if (!body.ok) return body.response
  const input = body.value

  if (!(await dealInWorkspace(supabase, workspaceId, input.deal_id))) {
    return unprocessable('deal_id não corresponde a um negócio deste workspace.')
  }
  if (input.assigned_to && !(await isWorkspaceMember(supabase, workspaceId, input.assigned_to))) {
    return unprocessable('assigned_to não corresponde a um membro deste workspace.')
  }

  const { data, error } = await supabase
    .from('deal_activities')
    .insert({ ...input, is_custom: true, workspace_id: workspaceId })
    .select()
    .single()

  if (error) return dbError(error, 'Não foi possível criar a atividade.')

  const history = await addDealHistoryEvent(
    data.deal_id,
    workspaceId,
    'activity_created',
    `Nova atividade adicionada: "${data.title}" (via API).`,
    ctx.createdBy,
    supabase
  )
  if (history.error) console.error('[api] falha ao gravar histórico:', history.error)
  dispatchEvent(workspaceId, WEBHOOK_EVENTS.ACTIVITY_CREATED, data).catch(() => {})

  return created(data)
}
