export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { z } from 'zod'
import { authorize, dbError, pageResponse, pagination, readBody } from '@/lib/api/http'
import { created } from '@/lib/api/response'
import { SCOPES } from '@/lib/api/scopes'
import { COLORS, requiredName } from '@/lib/api/schemas'

const StageInput = z
  .object({
    name: requiredName(100),
    color: z.enum(COLORS).optional(),
    status_kind: z.enum(['open', 'won', 'lost']).default('open'),
    order_index: z.number().int().min(0).max(1000).optional(),
  })
  .strict()

const CreatePipelineSchema = z
  .object({
    name: requiredName(100),
    stages: z.array(StageInput).min(3, 'Inclua pelo menos 3 etapas (uma aberta, uma de ganho e uma de perda).').max(30).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (!value.stages) return
    const count = (kind: string) => value.stages?.filter((s) => s.status_kind === kind).length ?? 0
    if (count('won') !== 1) ctx.addIssue({ code: 'custom', message: 'Inclua exatamente uma etapa de ganho (status_kind "won").', path: ['stages'] })
    if (count('lost') !== 1) ctx.addIssue({ code: 'custom', message: 'Inclua exatamente uma etapa de perda (status_kind "lost").', path: ['stages'] })
    if (count('open') < 1) ctx.addIssue({ code: 'custom', message: 'Inclua pelo menos uma etapa aberta.', path: ['stages'] })
  })

const DEFAULT_STAGES = [
  { name: 'Novo Lead', color: 'blue', status_kind: 'open' },
  { name: 'Contato Realizado', color: 'cyan', status_kind: 'open' },
  { name: 'Proposta Enviada', color: 'amber', status_kind: 'open' },
  { name: 'Negociação', color: 'orange', status_kind: 'open' },
  { name: 'Ganho', color: 'emerald', status_kind: 'won' },
  { name: 'Perdido', color: 'rose', status_kind: 'lost' },
] as const

function colorFor(kind: 'open' | 'won' | 'lost', color: string | undefined): string {
  if (color) return color
  return kind === 'won' ? 'emerald' : kind === 'lost' ? 'rose' : 'slate'
}

/** GET /api/v1/pipelines — funis com as etapas em ordem. Escopo: pipelines:read. */
export async function GET(request: Request) {
  const auth = await authorize(request, SCOPES.PIPELINES_READ)
  if (!auth.ok) return auth.response
  const { supabase, workspaceId } = auth.value

  const page = pagination(new URL(request.url))
  if (!page.ok) return page.response
  const p = page.value

  const result = await supabase
    .from('pipelines')
    .select('*, pipeline_stages(*)', { count: 'exact' })
    .eq('workspace_id', workspaceId)
    .order('created_at', { ascending: true })
    .order('id', { ascending: true })
    .order('order_index', { referencedTable: 'pipeline_stages', ascending: true })
    .range(p.offset, p.offset + p.limit - 1)

  return pageResponse(
    result,
    p,
    () => supabase.from('pipelines').select('id', { count: 'exact', head: true }).eq('workspace_id', workspaceId),
    'Não foi possível listar os funis.'
  )
}

/**
 * POST /api/v1/pipelines — cria um funil. Sem "stages", usa as etapas padrão.
 * A ordem das etapas segue order_index (ou a ordem da lista) e é regravada 0, 1, 2...
 * Escopo: pipelines:write.
 */
export async function POST(request: Request) {
  const auth = await authorize(request, SCOPES.PIPELINES_WRITE)
  if (!auth.ok) return auth.response
  const { supabase, workspaceId } = auth.value

  const body = await readBody(request, CreatePipelineSchema)
  if (!body.ok) return body.response

  const stageInput = body.value.stages
    ? body.value.stages
        .map((s, i) => ({ ...s, position: s.order_index ?? i, i }))
        .sort((a, b) => a.position - b.position || a.i - b.i)
    : DEFAULT_STAGES.map((s, i) => ({ ...s, position: i, i }))

  const { data: pipeline, error: pipeErr } = await supabase
    .from('pipelines')
    .insert({ name: body.value.name, workspace_id: workspaceId })
    .select()
    .single()

  if (pipeErr) return dbError(pipeErr, 'Não foi possível criar o funil.')

  const { data: stages, error: stageErr } = await supabase
    .from('pipeline_stages')
    .insert(
      stageInput.map((stage, index) => ({
        name: stage.name,
        status_kind: stage.status_kind,
        color: colorFor(stage.status_kind, stage.color),
        order_index: index,
        pipeline_id: pipeline.id,
      }))
    )
    .select()
    .order('order_index', { ascending: true })

  if (stageErr) {
    await supabase.from('pipelines').delete().eq('id', pipeline.id).eq('workspace_id', workspaceId)
    return dbError(stageErr, 'Não foi possível criar as etapas do funil.')
  }

  return created({ ...pipeline, pipeline_stages: stages })
}
