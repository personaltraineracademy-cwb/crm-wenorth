export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { z } from 'zod'
import { authorize, dbError, emptyUpdate, isUuid, notFound, readBody } from '@/lib/api/http'
import { ok, noContent, apiError } from '@/lib/api/response'
import { SCOPES } from '@/lib/api/scopes'
import { COLORS, requiredName } from '@/lib/api/schemas'
import { getStageInWorkspace } from '@/lib/api/references'
import { renumberStages } from '@/lib/api/stages'

const UpdateStageSchema = z
  .object({
    name: requiredName(100).optional(),
    color: z.enum(COLORS).optional(),
    order_index: z.number().int().min(0).max(1000).optional(),
  })
  .strict()

type Params = { params: Promise<{ id: string }> }

/** PATCH /api/v1/stages/{id} — nome, cor e posição (as demais etapas são reordenadas). Escopo: pipelines:write. */
export async function PATCH(request: Request, { params }: Params) {
  const auth = await authorize(request, SCOPES.PIPELINES_WRITE)
  if (!auth.ok) return auth.response
  const { supabase, workspaceId } = auth.value

  const { id } = await params
  if (!isUuid(id)) return notFound('Etapa')

  const body = await readBody(request, UpdateStageSchema)
  if (!body.ok) return body.response
  if (Object.keys(body.value).length === 0) return emptyUpdate()

  const stage = await getStageInWorkspace(supabase, workspaceId, id)
  if (!stage) return notFound('Etapa')

  const { order_index, ...fields } = body.value
  if (Object.keys(fields).length > 0) {
    const { error } = await supabase.from('pipeline_stages').update(fields).eq('id', id).eq('pipeline_id', stage.pipeline_id)
    if (error) return dbError(error, 'Não foi possível alterar a etapa.')
  }
  if (order_index !== undefined) {
    const renumber = await renumberStages(supabase, stage.pipeline_id, { stageId: id, toIndex: order_index })
    if (renumber.error) return dbError(renumber.error, 'Não foi possível reordenar as etapas.')
  }

  const { data, error } = await supabase.from('pipeline_stages').select('*').eq('id', id).single()
  if (error) return dbError(error, 'Não foi possível carregar a etapa.')
  return ok(data)
}

/**
 * DELETE /api/v1/stages/{id} — só etapa aberta e sem negócios. As etapas de
 * ganho e de perda não podem ser excluídas (o funil precisa delas).
 * Escopo: pipelines:write.
 */
export async function DELETE(request: Request, { params }: Params) {
  const auth = await authorize(request, SCOPES.PIPELINES_WRITE)
  if (!auth.ok) return auth.response
  const { supabase, workspaceId } = auth.value

  const { id } = await params
  if (!isUuid(id)) return notFound('Etapa')

  const stage = await getStageInWorkspace(supabase, workspaceId, id)
  if (!stage) return notFound('Etapa')

  if (stage.status_kind !== 'open') {
    return apiError('CONFLICT', 'As etapas de ganho e de perda não podem ser excluídas: todo funil precisa delas.', 409)
  }

  const { count: openCount } = await supabase
    .from('pipeline_stages')
    .select('id', { count: 'exact', head: true })
    .eq('pipeline_id', stage.pipeline_id)
    .eq('status_kind', 'open')
  if ((openCount ?? 0) <= 1) {
    return apiError('CONFLICT', 'Esta é a única etapa aberta do funil e não pode ser excluída.', 409)
  }

  const { count, error: countError } = await supabase
    .from('deals')
    .select('id', { count: 'exact', head: true })
    .eq('stage_id', id)
    .eq('workspace_id', workspaceId)
  if (countError) return dbError(countError, 'Não foi possível excluir a etapa.')
  if (count && count > 0) {
    return apiError('CONFLICT', `Não é possível excluir: a etapa tem ${count} negócio(s). Mova os negócios antes.`, 409)
  }

  const { error } = await supabase.from('pipeline_stages').delete().eq('id', id).eq('pipeline_id', stage.pipeline_id)
  if (error) return dbError(error, 'Não foi possível excluir a etapa.', { inUse: 'A etapa está em uso e não pode ser excluída.' })

  const renumber = await renumberStages(supabase, stage.pipeline_id)
  if (renumber.error) console.error('[api] falha ao reordenar etapas:', renumber.error.message)
  return noContent()
}
