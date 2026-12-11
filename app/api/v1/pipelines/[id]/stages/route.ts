export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { z } from 'zod'
import { authorize, dbError, isUuid, notFound, readBody } from '@/lib/api/http'
import { ok, created } from '@/lib/api/response'
import { SCOPES } from '@/lib/api/scopes'
import { COLORS, requiredName } from '@/lib/api/schemas'
import { pipelineInWorkspace } from '@/lib/api/references'
import { defaultOpenStageIndex, renumberStages } from '@/lib/api/stages'

/** Etapas criadas pela API são sempre abertas: cada funil tem exatamente uma de ganho e uma de perda. */
const CreateStageSchema = z
  .object({
    name: requiredName(100),
    color: z.enum(COLORS).default('slate'),
    order_index: z.number().int().min(0).max(1000).optional(),
  })
  .strict()

type Params = { params: Promise<{ id: string }> }

/** GET /api/v1/pipelines/{id}/stages — etapas em ordem. Escopo: pipelines:read. */
export async function GET(request: Request, { params }: Params) {
  const auth = await authorize(request, SCOPES.PIPELINES_READ)
  if (!auth.ok) return auth.response
  const { supabase, workspaceId } = auth.value

  const { id: pipelineId } = await params
  if (!isUuid(pipelineId)) return notFound('Funil')
  if (!(await pipelineInWorkspace(supabase, workspaceId, pipelineId))) return notFound('Funil')

  const { data, error } = await supabase
    .from('pipeline_stages')
    .select('*')
    .eq('pipeline_id', pipelineId)
    .order('order_index', { ascending: true })
    .order('id', { ascending: true })

  if (error) return dbError(error, 'Não foi possível listar as etapas.')
  return ok(data ?? [])
}

/**
 * POST /api/v1/pipelines/{id}/stages — cria uma etapa aberta na posição order_index
 * (sem ela, antes das etapas de ganho/perda). As demais são reordenadas.
 * Escopo: pipelines:write.
 */
export async function POST(request: Request, { params }: Params) {
  const auth = await authorize(request, SCOPES.PIPELINES_WRITE)
  if (!auth.ok) return auth.response
  const { supabase, workspaceId } = auth.value

  const { id: pipelineId } = await params
  if (!isUuid(pipelineId)) return notFound('Funil')

  const body = await readBody(request, CreateStageSchema)
  if (!body.ok) return body.response

  if (!(await pipelineInWorkspace(supabase, workspaceId, pipelineId))) return notFound('Funil')

  const position = body.value.order_index ?? (await defaultOpenStageIndex(supabase, pipelineId))

  const { data, error } = await supabase
    .from('pipeline_stages')
    .insert({
      name: body.value.name,
      color: body.value.color,
      status_kind: 'open',
      order_index: 100_000,
      pipeline_id: pipelineId,
    })
    .select()
    .single()

  if (error) return dbError(error, 'Não foi possível criar a etapa.')

  const renumber = await renumberStages(supabase, pipelineId, { stageId: data.id, toIndex: position })
  if (renumber.error) return dbError(renumber.error, 'A etapa foi criada, mas não foi possível reordenar o funil.')

  const { data: fresh } = await supabase.from('pipeline_stages').select('*').eq('id', data.id).single()
  return created(fresh ?? data)
}
