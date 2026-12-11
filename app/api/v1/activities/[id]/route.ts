export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { authorize, dbError, emptyUpdate, isUuid, notFound, readBody } from '@/lib/api/http'
import { ok, noContent } from '@/lib/api/response'
import { SCOPES } from '@/lib/api/scopes'
import { isWorkspaceMember, unprocessable } from '@/lib/api/references'
import { UpdateActivitySchema } from '../schemas'

type Params = { params: Promise<{ id: string }> }

/** GET /api/v1/activities/{id}. Escopo: activities:read. */
export async function GET(request: Request, { params }: Params) {
  const auth = await authorize(request, SCOPES.ACTIVITIES_READ)
  if (!auth.ok) return auth.response
  const { supabase, workspaceId } = auth.value

  const { id } = await params
  if (!isUuid(id)) return notFound('Atividade')

  const { data, error } = await supabase
    .from('deal_activities')
    .select('*')
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .maybeSingle()

  if (error) return dbError(error, 'Não foi possível carregar a atividade.')
  if (!data) return notFound('Atividade')
  return ok(data)
}

/** PATCH /api/v1/activities/{id}. Para concluir/reabrir use /complete e /reopen. Escopo: activities:write. */
export async function PATCH(request: Request, { params }: Params) {
  const auth = await authorize(request, SCOPES.ACTIVITIES_WRITE)
  if (!auth.ok) return auth.response
  const { supabase, workspaceId } = auth.value

  const { id } = await params
  if (!isUuid(id)) return notFound('Atividade')

  const body = await readBody(request, UpdateActivitySchema)
  if (!body.ok) return body.response
  if (Object.keys(body.value).length === 0) return emptyUpdate()

  if (body.value.assigned_to && !(await isWorkspaceMember(supabase, workspaceId, body.value.assigned_to))) {
    return unprocessable('assigned_to não corresponde a um membro deste workspace.')
  }

  const { data, error } = await supabase
    .from('deal_activities')
    .update(body.value)
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .select()
    .maybeSingle()

  if (error) return dbError(error, 'Não foi possível alterar a atividade.')
  if (!data) return notFound('Atividade')
  return ok(data)
}

/** DELETE /api/v1/activities/{id}. Escopo: activities:write. */
export async function DELETE(request: Request, { params }: Params) {
  const auth = await authorize(request, SCOPES.ACTIVITIES_WRITE)
  if (!auth.ok) return auth.response
  const { supabase, workspaceId } = auth.value

  const { id } = await params
  if (!isUuid(id)) return notFound('Atividade')

  const { data, error } = await supabase
    .from('deal_activities')
    .delete()
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .select('id')

  if (error) return dbError(error, 'Não foi possível excluir a atividade.')
  if (!data || data.length === 0) return notFound('Atividade')
  return noContent()
}
