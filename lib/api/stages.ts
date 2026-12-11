import type { ServiceClient } from './http'

/**
 * Ordem das etapas: sempre 0, 1, 2... sem repetição. Depois de criar, mover ou
 * excluir uma etapa, regrava a ordem do funil inteiro.
 */
export async function renumberStages(
  sb: ServiceClient,
  pipelineId: string,
  move?: { stageId: string; toIndex: number }
): Promise<{ error?: { code?: string; message?: string } }> {
  const { data: stages, error } = await sb
    .from('pipeline_stages')
    .select('id, order_index')
    .eq('pipeline_id', pipelineId)
    .order('order_index', { ascending: true })
    .order('created_at', { ascending: true })
    .order('id', { ascending: true })
  if (error) return { error }

  const ordered = (stages ?? []).map((s) => s.id)
  if (move) {
    const from = ordered.indexOf(move.stageId)
    if (from >= 0) {
      ordered.splice(from, 1)
      const to = Math.max(0, Math.min(move.toIndex, ordered.length))
      ordered.splice(to, 0, move.stageId)
    }
  }

  const current = new Map((stages ?? []).map((s) => [s.id, s.order_index]))
  for (let index = 0; index < ordered.length; index++) {
    const id = ordered[index]
    if (current.get(id) === index) continue
    const { error: updateError } = await sb.from('pipeline_stages').update({ order_index: index }).eq('id', id)
    if (updateError) return { error: updateError }
  }
  return {}
}

/** Posição padrão de uma etapa aberta nova: antes da primeira etapa de ganho/perda. */
export async function defaultOpenStageIndex(sb: ServiceClient, pipelineId: string): Promise<number> {
  const { data } = await sb
    .from('pipeline_stages')
    .select('order_index, status_kind')
    .eq('pipeline_id', pipelineId)
    .order('order_index', { ascending: true })
  const list = data ?? []
  const firstClosed = list.findIndex((s) => s.status_kind !== 'open')
  return firstClosed === -1 ? list.length : firstClosed
}
