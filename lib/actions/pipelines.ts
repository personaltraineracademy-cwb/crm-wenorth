'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { getActiveWorkspaceId } from '@/lib/supabase/workspace'
import { requireAdmin } from '@/lib/auth/guards'
import { toUserMessage } from '@/lib/utils/errors'
import { recordDealHistory } from '@/lib/services/history-service'
import { syncLeadStatusWithDeal } from '@/lib/services/deal-service'
import type { Database } from '@/types/supabase'

export type PipelineRow = Database['public']['Tables']['pipelines']['Row']
export type PipelineStageRow = Database['public']['Tables']['pipeline_stages']['Row']

export type PipelineWithStages = PipelineRow & {
  stages: PipelineStageRow[]
}

type StageStatusKind = 'open' | 'won' | 'lost'
type ServerClient = Awaited<ReturnType<typeof createClient>>

const ADMIN_PIPELINES = 'Apenas administradores podem criar, editar ou excluir funis.'
const PIPELINE_NOT_FOUND = 'Funil não encontrado.'

function colorForStatusKind(statusKind: StageStatusKind, fallback = 'slate') {
  if (statusKind === 'won') return 'emerald'
  if (statusKind === 'lost') return 'rose'
  return fallback
}

function kindOf(value: string): StageStatusKind {
  return value === 'won' || value === 'lost' ? value : 'open'
}

const KIND_LABEL: Record<StageStatusKind, string> = { open: 'aberta', won: 'de ganho', lost: 'de perda' }

export async function getPipelines(): Promise<PipelineWithStages[]> {
  const supabase = await createClient()
  const workspaceId = await getActiveWorkspaceId()

  const { data: pipelines, error } = await supabase
    .from('pipelines')
    .select('*')
    .eq('workspace_id', workspaceId)
    .order('created_at', { ascending: true })
    .order('id')

  if (error) {
    console.error('[getPipelines]', error.message)
    throw new Error('Não foi possível carregar os funis.')
  }
  if (!pipelines || pipelines.length === 0) return []

  const { data: stages, error: stagesError } = await supabase
    .from('pipeline_stages')
    .select('*')
    .in('pipeline_id', pipelines.map((p) => p.id))
    .order('order_index', { ascending: true })

  if (stagesError) {
    console.error('[getPipelines] etapas:', stagesError.message)
    throw new Error('Não foi possível carregar as etapas dos funis.')
  }

  return pipelines.map((p) => ({
    ...p,
    stages: (stages ?? []).filter((s) => s.pipeline_id === p.id),
  }))
}

const PipelineStageSchema = z.object({
  id: z.guid({ error: 'Etapa inválida.' }).optional(),
  name: z
    .string({ error: 'Dê um nome a cada etapa.' })
    .trim()
    .min(1, 'Dê um nome a cada etapa.')
    .max(100, 'O nome da etapa pode ter no máximo 100 caracteres.'),
  color: z.string().trim().min(1).max(30).optional(),
  order_index: z.number().int().min(0),
  status_kind: z.enum(['open', 'won', 'lost']).default('open'),
})

const PipelineSchema = z.object({
  name: z
    .string({ error: 'Dê um nome ao funil.' })
    .trim()
    .min(1, 'Dê um nome ao funil.')
    .max(100, 'O nome do funil pode ter no máximo 100 caracteres.'),
  stages: z
    .array(PipelineStageSchema)
    .min(2, 'Crie pelo menos duas etapas para definir ganho e perdido.')
    .max(50, 'Um funil pode ter no máximo 50 etapas.'),
}).superRefine((value, ctx) => {
  const wonCount = value.stages.filter((stage) => stage.status_kind === 'won').length
  const lostCount = value.stages.filter((stage) => stage.status_kind === 'lost').length

  if (wonCount !== 1) {
    ctx.addIssue({ code: 'custom', message: 'Escolha exatamente uma etapa como venda ganha.', path: ['stages'] })
  }
  if (lostCount !== 1) {
    ctx.addIssue({ code: 'custom', message: 'Escolha exatamente uma etapa como venda perdida.', path: ['stages'] })
  }

  const ids = value.stages.map((s) => s.id).filter(Boolean)
  if (new Set(ids).size !== ids.length) {
    ctx.addIssue({ code: 'custom', message: 'A mesma etapa apareceu duas vezes.', path: ['stages'] })
  }
})

export type SavePipelineInput = z.input<typeof PipelineSchema>

export async function createPipeline(input: SavePipelineInput): Promise<{ error?: string }> {
  const parsed = PipelineSchema.safeParse(input)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Dados inválidos.' }

  const guard = await requireAdmin(ADMIN_PIPELINES)
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId } = guard.ctx

  const { data: pipeline, error: pError } = await supabase
    .from('pipelines')
    .insert({ workspace_id: workspaceId, name: parsed.data.name })
    .select('id')
    .single()

  if (pError || !pipeline) return { error: toUserMessage(pError, 'Não foi possível criar o funil.') }

  const stagesToInsert = parsed.data.stages.map((stage, index) => ({
    pipeline_id: pipeline.id,
    name: stage.name,
    color: colorForStatusKind(stage.status_kind, stage.color),
    order_index: index,
    status_kind: stage.status_kind,
  }))

  const { error: sError } = await supabase.from('pipeline_stages').insert(stagesToInsert)

  if (sError) {
    const { error: undoError } = await supabase.from('pipelines').delete().eq('id', pipeline.id)
    if (undoError) console.error('[createPipeline] falha ao desfazer o funil incompleto:', undoError.message)
    return { error: toUserMessage(sError, 'Não foi possível criar as etapas do funil.') }
  }

  revalidatePath('/pipeline')
  revalidatePath('/settings/pipelines')
  return {}
}

// ─── Salvar funil ────────────────────────────────────────────────────────────

type StageState = { id: string; status_kind: StageStatusKind }

/**
 * Aplica os papéis (aberta/ganho/perda) respeitando os índices únicos "uma
 * etapa de ganho e uma de perda por funil": primeiro solta (vira aberta) quem
 * vai perder o papel, depois atribui os papéis novos.
 */
async function applyStageKinds(
  supabase: ServerClient,
  pipelineId: string,
  current: StageState[],
  target: Map<string, StageStatusKind>
): Promise<{ error?: Error | { message: string; code?: string } }> {
  for (const stage of current) {
    const next = target.get(stage.id)
    if (next === undefined || next === stage.status_kind || stage.status_kind === 'open') continue
    const { error } = await supabase
      .from('pipeline_stages')
      .update({ status_kind: 'open' })
      .eq('id', stage.id)
      .eq('pipeline_id', pipelineId)
    if (error) return { error }
  }
  for (const stage of current) {
    const next = target.get(stage.id)
    if (next === undefined || next === stage.status_kind || next === 'open') continue
    const { error } = await supabase
      .from('pipeline_stages')
      .update({ status_kind: next })
      .eq('id', stage.id)
      .eq('pipeline_id', pipelineId)
    if (error) return { error }
  }
  return {}
}

/**
 * Salva nome e etapas do funil sem deixar nada pela metade:
 *  1. valida tudo antes de gravar (etapas removidas não podem ter negócios;
 *     negócios abertos não viram ganho/perda sem confirmação);
 *  2. grava na ordem que respeita "uma etapa de ganho e uma de perda";
 *  3. negócios ganhos/perdidos de uma etapa que perdeu o papel vão para a nova
 *     etapa de ganho/perda, mantendo a data de fechamento;
 *  4. em erro, desfaz o que já tinha gravado.
 *
 * `options.confirmStatusChange`: true confirma que negócios abertos de uma
 * etapa que virou ganho/perda passam a contar como ganhos/perdidos.
 */
export async function updatePipeline(
  id: string,
  input: SavePipelineInput,
  options?: { confirmStatusChange?: boolean }
): Promise<{ error?: string; needsConfirmation?: boolean }> {
  const parsed = PipelineSchema.safeParse(input)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Dados inválidos.' }

  const guard = await requireAdmin(ADMIN_PIPELINES)
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId, userId } = guard.ctx

  const { data: pipeline } = await supabase
    .from('pipelines')
    .select('id, name')
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .maybeSingle()
  if (!pipeline) return { error: PIPELINE_NOT_FOUND }

  const { data: existingRows, error: existingError } = await supabase
    .from('pipeline_stages')
    .select('*')
    .eq('pipeline_id', id)
  if (existingError) return { error: toUserMessage(existingError, 'Não foi possível ler as etapas do funil.') }
  const existing = existingRows ?? []
  const existingById = new Map(existing.map((s) => [s.id, s]))

  const incoming = parsed.data.stages.map((stage, index) => ({ ...stage, order_index: index }))
  for (const stage of incoming) {
    if (stage.id && !existingById.has(stage.id)) {
      return { error: `A etapa "${stage.name}" não pertence a este funil. Recarregue a página e tente de novo.` }
    }
  }
  const keptIds = new Set(incoming.map((s) => s.id).filter((v): v is string => Boolean(v)))
  const removed = existing.filter((s) => !keptIds.has(s.id))

  // Negócios do funil por etapa (admin enxerga todos).
  const { data: dealRows, error: dealsError } = await supabase
    .from('deals')
    .select('id, stage_id, status, closed_at, lead_id')
    .eq('pipeline_id', id)
    .eq('workspace_id', workspaceId)
  if (dealsError) return { error: toUserMessage(dealsError, 'Não foi possível conferir os negócios do funil.') }
  const deals = dealRows ?? []
  const dealsIn = (stageId: string) => deals.filter((d) => d.stage_id === stageId)

  // 1a. Etapa removida com negócios: diz quantos e pede para mover.
  for (const stage of removed) {
    const count = dealsIn(stage.id).length
    if (count > 0) {
      return {
        error: `A etapa "${stage.name}" tem ${count} ${count === 1 ? 'negócio' : 'negócios'}. Mova-os para outra etapa do funil antes de removê-la.`,
      }
    }
  }

  // 1b. Mudança de papel das etapas que ficam.
  const kindChanges = incoming
    .filter((s): s is typeof s & { id: string } => Boolean(s.id))
    .map((s) => ({ stage: existingById.get(s.id)!, from: kindOf(existingById.get(s.id)!.status_kind), to: s.status_kind }))
    .filter((c) => c.from !== c.to)

  // Negócios abertos que passariam a ganho/perda: exigem confirmação.
  const flipping = kindChanges
    .filter((c) => c.to !== 'open')
    .flatMap((c) => dealsIn(c.stage.id).filter((d) => kindOf(d.status) !== c.to).map((d) => ({ deal: d, to: c.to })))
  if (flipping.length > 0 && !options?.confirmStatusChange) {
    const first = kindChanges.find((c) => c.to !== 'open' && dealsIn(c.stage.id).length > 0)!
    return {
      needsConfirmation: true,
      error: `A etapa "${first.stage.name}" vai virar a etapa ${KIND_LABEL[first.to]} e tem ${flipping.length} ${flipping.length === 1 ? 'negócio aberto que passaria' : 'negócios abertos que passariam'} a contar como ${first.to === 'won' ? 'ganho' : 'perdido'}. Mova esses negócios para outra etapa antes, ou confirme a mudança.`,
    }
  }

  // Negócios ganhos/perdidos numa etapa que perde o papel: seguem para a nova
  // etapa de ganho/perda, com a mesma data de fechamento.
  const preserved = kindChanges
    .filter((c) => c.from !== 'open')
    .flatMap((c) => dealsIn(c.stage.id).filter((d) => kindOf(d.status) === c.from))

  // ── Gravação, com desfazer ──────────────────────────────────────────────────
  const originalKinds: StageState[] = existing.map((s) => ({ id: s.id, status_kind: kindOf(s.status_kind) }))
  const insertedIds: string[] = []
  const movedDeals: { id: string; stage_id: string; closed_at: string | null }[] = []
  const movedNames: { dealId: string; from: string; to: string }[] = []
  let renamed = false

  async function rollback() {
    for (const moved of movedDeals) {
      await supabase.from('deals').update({ stage_id: moved.stage_id, closed_at: moved.closed_at }).eq('id', moved.id)
    }
    if (insertedIds.length > 0) {
      await supabase.from('pipeline_stages').delete().in('id', insertedIds)
    }
    const { data: nowRows } = await supabase.from('pipeline_stages').select('id, status_kind').eq('pipeline_id', id)
    const nowKinds: StageState[] = (nowRows ?? []).map((s) => ({ id: s.id, status_kind: kindOf(s.status_kind) }))
    await applyStageKinds(supabase, id, nowKinds, new Map(originalKinds.map((s) => [s.id, s.status_kind])))
    for (const stage of existing) {
      await supabase
        .from('pipeline_stages')
        .update({ name: stage.name, color: stage.color, order_index: stage.order_index })
        .eq('id', stage.id)
    }
    if (renamed) await supabase.from('pipelines').update({ name: pipeline!.name }).eq('id', id)
  }

  async function fail(error: { message?: string; code?: string } | null, fallback: string) {
    console.error('[updatePipeline]', error?.message)
    await rollback()
    return { error: toUserMessage(error, fallback) }
  }

  // 2a. Papéis: solta primeiro quem perde ganho/perda (inclusive etapas que vão sair).
  const target = new Map<string, StageStatusKind>()
  for (const stage of existing) target.set(stage.id, kindOf(stage.status_kind))
  for (const stage of removed) target.set(stage.id, 'open')
  for (const c of kindChanges) target.set(c.stage.id, c.to)

  const kinds = await applyStageKinds(supabase, id, originalKinds, target)
  if (kinds.error) return fail(kinds.error, 'Não foi possível salvar as etapas do funil.')

  // 2b. Nome, cor e ordem das etapas que ficam; etapas novas.
  for (const stage of incoming) {
    const color = colorForStatusKind(stage.status_kind, stage.color)
    if (stage.id) {
      const { error } = await supabase
        .from('pipeline_stages')
        .update({ name: stage.name, color, order_index: stage.order_index })
        .eq('id', stage.id)
        .eq('pipeline_id', id)
      if (error) return fail(error, `Não foi possível salvar a etapa "${stage.name}".`)
    } else {
      const { data: created, error } = await supabase
        .from('pipeline_stages')
        .insert({ pipeline_id: id, name: stage.name, color, order_index: stage.order_index, status_kind: stage.status_kind })
        .select('id')
        .single()
      if (error || !created) return fail(error, `Não foi possível criar a etapa "${stage.name}".`)
      insertedIds.push(created.id)
    }
  }

  // 3. Ganhos/perdidos de etapas que perderam o papel vão para a nova etapa do mesmo tipo.
  if (preserved.length > 0) {
    const { data: finalStages, error: finalError } = await supabase
      .from('pipeline_stages')
      .select('id, status_kind')
      .eq('pipeline_id', id)
    if (finalError) return fail(finalError, 'Não foi possível salvar as etapas do funil.')
    for (const deal of preserved) {
      const kind = kindOf(deal.status)
      const destination = (finalStages ?? []).find((s) => s.status_kind === kind)
      if (!destination || destination.id === deal.stage_id) continue
      const { error } = await supabase
        .from('deals')
        .update({ stage_id: destination.id })
        .eq('id', deal.id)
        .eq('workspace_id', workspaceId)
      if (error) return fail(error, 'Não foi possível manter os negócios ganhos/perdidos na etapa certa.')
      movedDeals.push({ id: deal.id, stage_id: deal.stage_id, closed_at: deal.closed_at })
      // Gravação separada: com a etapa e o status já certos, o banco mantém a
      // data de fechamento informada (a venda continua no mesmo dia).
      if (deal.closed_at) {
        const { error: dateError } = await supabase
          .from('deals')
          .update({ closed_at: deal.closed_at })
          .eq('id', deal.id)
          .eq('workspace_id', workspaceId)
        if (dateError) return fail(dateError, 'Não foi possível manter a data de fechamento dos negócios.')
      }
      movedNames.push({ dealId: deal.id, from: deal.stage_id, to: destination.id })
    }
  }

  // 4. Nome do funil.
  if (parsed.data.name !== pipeline.name) {
    const { error } = await supabase.from('pipelines').update({ name: parsed.data.name }).eq('id', id)
    if (error) return fail(error, 'Não foi possível renomear o funil.')
    renamed = true
  }

  // 5. Etapas removidas (já conferidas: sem negócios).
  if (removed.length > 0) {
    const { error } = await supabase
      .from('pipeline_stages')
      .delete()
      .in('id', removed.map((s) => s.id))
      .eq('pipeline_id', id)
    if (error) return fail(error, 'Não foi possível remover as etapas. Confira se algum negócio entrou nelas e tente de novo.')
  }

  // Histórico dos negócios levados para a nova etapa de ganho/perda.
  if (movedNames.length > 0) {
    const { data: names } = await supabase.from('pipeline_stages').select('id, name').eq('pipeline_id', id)
    const nameOf = (stageId: string) =>
      names?.find((s) => s.id === stageId)?.name ?? existingById.get(stageId)?.name ?? 'Etapa'
    for (const moved of movedNames) {
      await recordDealHistory(supabase, {
        dealId: moved.dealId,
        workspaceId,
        eventType: 'stage_change',
        details: `Negócio levado de "${nameOf(moved.from)}" para "${nameOf(moved.to)}" porque o funil mudou a etapa de ganho/perda.`,
        userId,
        oldValue: nameOf(moved.from),
        newValue: nameOf(moved.to),
      })
    }
  }

  // Histórico dos negócios que mudaram de resultado por causa do novo papel da etapa.
  for (const { deal, to } of flipping) {
    await recordDealHistory(supabase, {
      dealId: deal.id,
      workspaceId,
      eventType: 'status_change',
      details: `Negócio marcado como ${to === 'won' ? 'ganho' : 'perdido'} porque a etapa passou a ser a etapa ${KIND_LABEL[to]}.`,
      userId,
      oldValue: kindOf(deal.status),
      newValue: to,
    })
    await syncLeadStatusWithDeal(workspaceId, deal.lead_id, deal.id, to)
  }

  revalidatePath('/pipeline')
  revalidatePath('/settings/pipelines')
  return {}
}

/**
 * Exclui um funil. Recusa se ainda tiver negócios (a exclusão apagaria todos em
 * cascata) e nunca apaga o último funil do workspace.
 */
export async function deletePipeline(id: string): Promise<{ error?: string }> {
  const guard = await requireAdmin(ADMIN_PIPELINES)
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId } = guard.ctx

  const { data: existing } = await supabase
    .from('pipelines')
    .select('id')
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .maybeSingle()
  if (!existing) return { error: PIPELINE_NOT_FOUND }

  const { count: pipelineCount, error: pcError } = await supabase
    .from('pipelines')
    .select('id', { count: 'exact', head: true })
    .eq('workspace_id', workspaceId)
  if (pcError) return { error: toUserMessage(pcError, 'Não foi possível excluir o funil.') }
  if ((pipelineCount ?? 0) <= 1) {
    return { error: 'Este é o único funil do workspace e não pode ser excluído. Crie outro funil antes.' }
  }

  // Admin enxerga todos os negócios: a contagem é a real.
  const { count, error: cError } = await supabase
    .from('deals')
    .select('id', { count: 'exact', head: true })
    .eq('pipeline_id', id)
    .eq('workspace_id', workspaceId)
  if (cError) return { error: toUserMessage(cError, 'Não foi possível conferir os negócios do funil.') }
  if (count && count > 0) {
    return {
      error: `Não é possível excluir: este funil tem ${count} ${count === 1 ? 'negócio' : 'negócios'}. Mova-os para outro funil ou exclua-os primeiro.`,
    }
  }

  const { data: deleted, error } = await supabase
    .from('pipelines')
    .delete()
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .select('id')

  if (error) return { error: toUserMessage(error, 'Não foi possível excluir o funil.') }
  if (!deleted || deleted.length === 0) return { error: PIPELINE_NOT_FOUND }

  revalidatePath('/pipeline')
  revalidatePath('/settings/pipelines')
  return {}
}

// ─── Acesso de membros por funil ────────────────────────────────────────────
// Admins têm acesso a todos os funis automaticamente (via RLS). Membros só
// veem os funis em que estão explicitamente incluídos aqui.

export async function getPipelineMemberAssignments(): Promise<Record<string, string[]>> {
  const supabase = await createClient()
  const workspaceId = await getActiveWorkspaceId()

  const { data, error } = await supabase
    .from('pipeline_members')
    .select('pipeline_id, user_id')
    .eq('workspace_id', workspaceId)

  if (error) {
    console.error('[getPipelineMemberAssignments]', error.message)
    throw new Error('Não foi possível carregar o acesso dos membros aos funis.')
  }

  const map: Record<string, string[]> = {}
  for (const row of data ?? []) {
    if (!map[row.pipeline_id]) map[row.pipeline_id] = []
    map[row.pipeline_id].push(row.user_id)
  }
  return map
}

/**
 * Define exatamente quais funis o membro acessa. Valida tudo antes, grava
 * primeiro os acessos novos e só depois remove os que saíram (nunca deixa o
 * membro sem acesso por uma falha no meio).
 */
export async function setMemberPipelineAccess(
  memberId: string,
  pipelineIds: string[]
): Promise<{ error?: string }> {
  const guard = await requireAdmin('Apenas administradores podem gerenciar o acesso aos funis.')
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId } = guard.ctx

  const parsed = z
    .object({ memberId: z.guid(), pipelineIds: z.array(z.guid()).max(200) })
    .safeParse({ memberId, pipelineIds })
  if (!parsed.success) return { error: 'Dados inválidos. Recarregue a página e tente de novo.' }
  const wanted = Array.from(new Set(parsed.data.pipelineIds))

  const { data: member } = await supabase
    .from('workspace_members')
    .select('user_id')
    .eq('workspace_id', workspaceId)
    .eq('user_id', parsed.data.memberId)
    .maybeSingle()
  if (!member) return { error: 'Esta pessoa não faz parte do workspace.' }

  if (wanted.length > 0) {
    const { data: valid, error: validError } = await supabase
      .from('pipelines')
      .select('id')
      .eq('workspace_id', workspaceId)
      .in('id', wanted)
    if (validError) return { error: toUserMessage(validError, 'Não foi possível salvar o acesso aos funis.') }
    if ((valid ?? []).length !== wanted.length) {
      return { error: 'Um dos funis escolhidos não existe mais. Recarregue a página e tente de novo.' }
    }
  }

  const { data: currentRows, error: currentError } = await supabase
    .from('pipeline_members')
    .select('pipeline_id')
    .eq('workspace_id', workspaceId)
    .eq('user_id', parsed.data.memberId)
  if (currentError) return { error: toUserMessage(currentError, 'Não foi possível salvar o acesso aos funis.') }
  const current = new Set((currentRows ?? []).map((r) => r.pipeline_id))

  const toAdd = wanted.filter((pid) => !current.has(pid))
  const toRemove = Array.from(current).filter((pid) => !wanted.includes(pid))

  if (toAdd.length > 0) {
    const { error } = await supabase.from('pipeline_members').insert(
      toAdd.map((pipelineId) => ({ pipeline_id: pipelineId, user_id: parsed.data.memberId, workspace_id: workspaceId }))
    )
    if (error) return { error: toUserMessage(error, 'Não foi possível salvar o acesso aos funis.') }
  }

  if (toRemove.length > 0) {
    const { error } = await supabase
      .from('pipeline_members')
      .delete()
      .eq('workspace_id', workspaceId)
      .eq('user_id', parsed.data.memberId)
      .in('pipeline_id', toRemove)
    if (error) {
      // Desfaz o que foi acrescentado, para o resultado ser "tudo ou nada".
      if (toAdd.length > 0) {
        await supabase
          .from('pipeline_members')
          .delete()
          .eq('workspace_id', workspaceId)
          .eq('user_id', parsed.data.memberId)
          .in('pipeline_id', toAdd)
      }
      return { error: toUserMessage(error, 'Não foi possível salvar o acesso aos funis.') }
    }
  }

  revalidatePath('/settings/workspace')
  return {}
}
