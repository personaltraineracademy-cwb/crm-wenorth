export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { z } from 'zod'
import { authorize, dbError, isUuid, notFound, readBody } from '@/lib/api/http'
import { ok, noContent, apiError } from '@/lib/api/response'
import { SCOPES } from '@/lib/api/scopes'
import { requiredName } from '@/lib/api/schemas'
import { pipelineInWorkspace } from '@/lib/api/references'

const UpdatePipelineSchema = z.object({ name: requiredName(100) }).strict()

type Params = { params: Promise<{ id: string }> }

/** GET /api/v1/pipelines/{id} — funil com as etapas em ordem. Escopo: pipelines:read. */
export async function GET(request: Request, { params }: Params) {
  const auth = await authorize(request, SCOPES.PIPELINES_READ)
  if (!auth.ok) return auth.response
  const { supabase, workspaceId } = auth.value

  const { id } = await params
  if (!isUuid(id)) return notFound('Funil')

  const { data, error } = await supabase
    .from('pipelines')
    .select('*, pipeline_stages(*)')
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .order('order_index', { referencedTable: 'pipeline_stages', ascending: true })
    .maybeSingle()

  if (error) return dbError(error, 'Não foi possível carregar o funil.')
  if (!data) return notFound('Funil')
  return ok(data)
}

/** PATCH /api/v1/pipelines/{id} — renomeia. Escopo: pipelines:write. */
export async function PATCH(request: Request, { params }: Params) {
  const auth = await authorize(request, SCOPES.PIPELINES_WRITE)
  if (!auth.ok) return auth.response
  const { supabase, workspaceId } = auth.value

  const { id } = await params
  if (!isUuid(id)) return notFound('Funil')

  const body = await readBody(request, UpdatePipelineSchema)
  if (!body.ok) return body.response

  const { data, error } = await supabase
    .from('pipelines')
    .update({ name: body.value.name })
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .select()
    .maybeSingle()

  if (error) return dbError(error, 'Não foi possível alterar o funil.')
  if (!data) return notFound('Funil')
  return ok(data)
}

/** DELETE /api/v1/pipelines/{id} — só funil sem negócios (409 se tiver). Escopo: pipelines:write. */
export async function DELETE(request: Request, { params }: Params) {
  const auth = await authorize(request, SCOPES.PIPELINES_WRITE)
  if (!auth.ok) return auth.response
  const { supabase, workspaceId } = auth.value

  const { id } = await params
  if (!isUuid(id)) return notFound('Funil')
  if (!(await pipelineInWorkspace(supabase, workspaceId, id))) return notFound('Funil')

  const { count, error: countError } = await supabase
    .from('deals')
    .select('id', { count: 'exact', head: true })
    .eq('pipeline_id', id)
    .eq('workspace_id', workspaceId)

  if (countError) return dbError(countError, 'Não foi possível excluir o funil.')
  if (count && count > 0) {
    return apiError('CONFLICT', `Não é possível excluir: o funil tem ${count} negócio(s). Mova ou exclua os negócios antes.`, 409)
  }

  const { data, error } = await supabase
    .from('pipelines')
    .delete()
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .select('id')

  if (error) return dbError(error, 'Não foi possível excluir o funil.', { inUse: 'O funil está em uso e não pode ser excluído.' })
  if (!data || data.length === 0) return notFound('Funil')
  return noContent()
}
