'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { getActiveWorkspaceId } from '@/lib/supabase/workspace'
import { fetchAllRows, fetchByIds } from '@/lib/supabase/fetch-all'
import { requireAdmin, requireMember } from '@/lib/auth/guards'
import type { SessionContext } from '@/lib/auth/guards'
import { toUserMessage } from '@/lib/utils/errors'
import { MAX_MONEY_VALUE, roundToCents } from '@/lib/utils/money'
import { addDays, isDayKey } from '@/lib/utils/locale'
import type { Database } from '@/types/supabase'
import { WEBHOOK_EVENTS } from '@/lib/webhooks/events'
import { addHistoryNoteService, MAX_NOTE_LENGTH, recordDealHistory } from '@/lib/services/history-service'
import { SEARCH_COLUMN, literalSearchPattern } from '@/lib/utils/search'
import { recordDealStageChange, safeDispatchEvent, type DealStageSnapshot } from '@/lib/services/deal-service'

export type DbDealStage = string

type DealTableRow = Database['public']['Tables']['deals']['Row']
type DealInsert = Database['public']['Tables']['deals']['Insert']
type DealUpdate = Database['public']['Tables']['deals']['Update']
type ServerClient = Awaited<ReturnType<typeof createClient>>

const DEAL_NOT_FOUND = 'Negócio não encontrado, ou você não tem acesso a ele.'

export type DealRow = DealTableRow & {
  owner_profile: { full_name: string | null } | null
  lead: { name: string; company: string | null; phone: string | null; email: string | null } | null
  /** Nome da empresa do próprio negócio (pode ser diferente da do contato). */
  company_name: string | null
  activities_total: number
  activities_done: number
  /** Data/hora da atividade pendente mais próxima (null = nada planejado). */
  next_activity_at: string | null
  /** true quando existe atividade pendente cujo horário já passou. */
  has_overdue_activity: boolean
  tags: { id: string; name: string; color: string }[]
}

// ─── Leitura ─────────────────────────────────────────────────────────────────

export async function getDeals(pipelineId?: string): Promise<DealRow[]> {
  const supabase = await createClient()
  const workspaceId = await getActiveWorkspaceId()

  // Lê todas as páginas: o PostgREST corta em 1.000 linhas sem avisar.
  const dealsRes = await fetchAllRows<DealTableRow>((from, to) => {
    let query = supabase.from('deals').select('*').eq('workspace_id', workspaceId)
    if (pipelineId) query = query.eq('pipeline_id', pipelineId)
    return query.order('created_at', { ascending: true }).order('id').range(from, to)
  })

  if (dealsRes.error) {
    console.error('[getDeals] negócios:', dealsRes.error)
    throw new Error('Não foi possível carregar os negócios. Recarregue a página.')
  }
  const rows = dealsRes.data
  if (rows.length === 0) return []

  const ownerIds = rows.map((r) => r.owner_id)
  const leadIds = rows.map((r) => r.lead_id).filter((id): id is string => id !== null)
  const dealIds = rows.map((r) => r.id)
  const companyIds = Array.from(new Set(rows.map((r) => r.company_id).filter((id): id is string => id !== null)))

  type TagJoin = { deal_id: string; tag_id: string; tags: { id: string; name: string; color: string } | null }

  // Cruzamentos em lotes: um .in() com centenas de ids estoura a URL (erro 414).
  const [profilesRes, leadsRes, activitiesRes, tagsRes, companiesRes] = await Promise.all([
    fetchByIds(ownerIds, (ids, from, to) =>
      supabase.from('profiles').select('id, full_name').in('id', ids).order('id').range(from, to)
    ),
    fetchByIds(leadIds, (ids, from, to) =>
      supabase.from('leads').select('id, name, company, phone, email').in('id', ids).order('id').range(from, to)
    ),
    fetchByIds(dealIds, (ids, from, to) =>
      supabase
        .from('deal_activities')
        .select('id, deal_id, completed_at, scheduled_start_at, due_date')
        .in('deal_id', ids)
        .order('deal_id')
        .order('id')
        .range(from, to)
    ),
    fetchByIds(dealIds, (ids, from, to) =>
      supabase
        .from('deal_tags')
        .select('deal_id, tag_id, tags!deal_tags_tag_id_fkey(id, name, color)')
        .in('deal_id', ids)
        .order('deal_id')
        .order('tag_id')
        .range(from, to)
        .returns<TagJoin[]>()
    ),
    fetchByIds(companyIds, (ids, from, to) =>
      supabase.from('companies').select('id, name').in('id', ids).order('id').range(from, to)
    ),
  ])

  const failed = [profilesRes, leadsRes, activitiesRes, tagsRes, companiesRes].find((r) => r.error)
  if (failed) {
    console.error('[getDeals] dados complementares:', failed.error)
    throw new Error('Não foi possível carregar os dados dos negócios. Recarregue a página.')
  }

  const profileMap = new Map(profilesRes.data.map((p) => [p.id, p.full_name]))
  const companyMap = new Map(companiesRes.data.map((c) => [c.id, c.name]))
  const leadMap = new Map(
    leadsRes.data.map((l) => [l.id, { name: l.name, company: l.company, phone: l.phone, email: l.email }])
  )

  const actTotalMap = new Map<string, number>()
  const actDoneMap = new Map<string, number>()
  const nextActivityMap = new Map<string, { iso: string; ms: number }>()
  const overdueMap = new Map<string, boolean>()
  const nowMs = Date.now()

  for (const act of activitiesRes.data) {
    actTotalMap.set(act.deal_id, (actTotalMap.get(act.deal_id) ?? 0) + 1)
    if (act.completed_at) {
      actDoneMap.set(act.deal_id, (actDoneMap.get(act.deal_id) ?? 0) + 1)
      continue
    }
    // Pendente: a referência é o agendamento (ou o prazo, na falta dele).
    // Compara instantes em milissegundos, não texto (formatos 'Z' x '+00:00').
    const refDate = act.scheduled_start_at ?? act.due_date
    if (!refDate) continue
    const refMs = new Date(refDate).getTime()
    if (Number.isNaN(refMs)) continue
    if (refMs < nowMs) overdueMap.set(act.deal_id, true)
    const current = nextActivityMap.get(act.deal_id)
    if (!current || refMs < current.ms) nextActivityMap.set(act.deal_id, { iso: refDate, ms: refMs })
  }

  const tagMap = new Map<string, { id: string; name: string; color: string }[]>()
  for (const row of tagsRes.data) {
    if (!row.tags) continue
    const existing = tagMap.get(row.deal_id) ?? []
    existing.push(row.tags)
    tagMap.set(row.deal_id, existing)
  }

  return rows.map((row) => ({
    ...row,
    owner_profile: { full_name: profileMap.get(row.owner_id) ?? null },
    lead: row.lead_id ? (leadMap.get(row.lead_id) ?? null) : null,
    company_name: row.company_id ? (companyMap.get(row.company_id) ?? null) : null,
    activities_total: actTotalMap.get(row.id) ?? 0,
    activities_done: actDoneMap.get(row.id) ?? 0,
    next_activity_at: nextActivityMap.get(row.id)?.iso ?? null,
    has_overdue_activity: overdueMap.get(row.id) ?? false,
    tags: tagMap.get(row.id) ?? [],
  }))
}

// ─── Validação de entrada ────────────────────────────────────────────────────

/** Texto vazio (ou só espaços) vira null = "limpar o campo". */
function emptyToNull(value: unknown): unknown {
  return typeof value === 'string' && value.trim() === '' ? null : value
}

function optionalText(max: number, label: string) {
  return z.preprocess(
    emptyToNull,
    z
      .string({ error: `${label}: valor inválido.` })
      .trim()
      .max(max, `${label} pode ter no máximo ${max} caracteres.`)
      .nullable()
      .optional()
  )
}

function optionalId(message: string) {
  return z.preprocess(emptyToNull, z.guid({ error: message }).nullable().optional())
}

function isRealDay(value: string): boolean {
  return isDayKey(value) && addDays(value, 0) === value
}

function optionalDay(label: string) {
  return z.preprocess(
    emptyToNull,
    z
      .string({ error: `${label}: data inválida.` })
      .trim()
      .refine(isRealDay, `${label}: data inválida. Use o formato dia/mês/ano.`)
      .nullable()
      .optional()
  )
}

const DealSchema = z.object({
  title: z
    .string({ error: 'Informe o título do negócio.' })
    .trim()
    .min(1, 'Informe o título do negócio.')
    .max(255, 'O título pode ter no máximo 255 caracteres.'),
  value: z
    .number({ error: 'Valor inválido.' })
    .min(0, 'O valor não pode ser negativo.')
    .max(MAX_MONEY_VALUE, 'Valor alto demais.')
    .nullable()
    .optional(),
  pipeline_id: z.guid({ error: 'Funil inválido.' }),
  stage_id: z.guid({ error: 'Etapa inválida.' }),
  lead_id: optionalId('Contato inválido.'),
  company_id: optionalId('Empresa inválida.'),
  status: z.enum(['open', 'won', 'lost'], { error: 'Status inválido.' }).optional(),
  product_name: optionalText(255, 'Produto'),
  temperature: z.preprocess(
    emptyToNull,
    z.enum(['cold', 'warm', 'hot'], { error: 'Temperatura inválida.' }).nullable().optional()
  ),
  lost_reason: optionalText(1000, 'Motivo da perda'),
  expected_close_date: optionalDay('Previsão de fechamento'),
  utm_source: optionalText(500, 'UTM source'),
  utm_medium: optionalText(500, 'UTM medium'),
  utm_campaign: optionalText(500, 'UTM campaign'),
  utm_content: optionalText(500, 'UTM content'),
  acquisition_channel: optionalText(255, 'Canal de aquisição'),
  landing_page_url: optionalText(2000, 'Página de entrada'),
  proposal_url: optionalText(2000, 'Link da proposta'),
  payment_url: optionalText(2000, 'Link de pagamento'),
  scheduling_url: optionalText(2000, 'Link de agendamento'),
  contract_url: optionalText(2000, 'Link do contrato'),
  due_date: optionalDay('Prazo'),
  notes: optionalText(MAX_NOTE_LENGTH, 'Notas'),
})

type ParsedDeal = z.infer<typeof DealSchema>

export interface CreateDealInput {
  title: string
  /** null = sem valor. A tela converte o texto com parseMoneyInput. */
  value?: number | null
  pipeline_id: string
  stage_id: string
  lead_id?: string | null
  company_id?: string | null
  /** Ignorado na criação: o status vem do papel da etapa. */
  status?: string
  due_date?: string | null
  product_name?: string | null
  temperature?: string | null
  lost_reason?: string | null
  expected_close_date?: string | null
  utm_source?: string | null
  utm_medium?: string | null
  utm_campaign?: string | null
  utm_content?: string | null
  acquisition_channel?: string | null
  landing_page_url?: string | null
  proposal_url?: string | null
  payment_url?: string | null
  scheduling_url?: string | null
  contract_url?: string | null
  /** Nota inicial: vira um evento "nota" no histórico do negócio criado. */
  notes?: string | null
}

function firstIssue(error: z.ZodError): string {
  return error.issues[0]?.message ?? 'Dados inválidos.'
}

/** Colunas editáveis do negócio (sem notes/status, que têm tratamento próprio). */
function toDealColumns(data: Partial<ParsedDeal>): DealUpdate {
  const out: DealUpdate = {}
  if (data.title !== undefined) out.title = data.title
  if (data.value !== undefined) out.value = data.value === null ? null : roundToCents(data.value)
  if (data.pipeline_id !== undefined) out.pipeline_id = data.pipeline_id
  if (data.stage_id !== undefined) out.stage_id = data.stage_id
  if (data.lead_id !== undefined) out.lead_id = data.lead_id
  if (data.company_id !== undefined) out.company_id = data.company_id
  if (data.product_name !== undefined) out.product_name = data.product_name
  if (data.temperature !== undefined) out.temperature = data.temperature
  if (data.lost_reason !== undefined) out.lost_reason = data.lost_reason
  if (data.expected_close_date !== undefined) out.expected_close_date = data.expected_close_date
  if (data.utm_source !== undefined) out.utm_source = data.utm_source
  if (data.utm_medium !== undefined) out.utm_medium = data.utm_medium
  if (data.utm_campaign !== undefined) out.utm_campaign = data.utm_campaign
  if (data.utm_content !== undefined) out.utm_content = data.utm_content
  if (data.acquisition_channel !== undefined) out.acquisition_channel = data.acquisition_channel
  if (data.landing_page_url !== undefined) out.landing_page_url = data.landing_page_url
  if (data.proposal_url !== undefined) out.proposal_url = data.proposal_url
  if (data.payment_url !== undefined) out.payment_url = data.payment_url
  if (data.scheduling_url !== undefined) out.scheduling_url = data.scheduling_url
  if (data.contract_url !== undefined) out.contract_url = data.contract_url
  if (data.due_date !== undefined) out.due_date = data.due_date
  return out
}

/** A etapa existe, é do funil informado e o funil é do workspace? */
async function findStageInPipeline(
  supabase: ServerClient,
  workspaceId: string,
  pipelineId: string,
  stageId: string
): Promise<{ id: string; status_kind: string } | null> {
  const { data: pipeline } = await supabase
    .from('pipelines')
    .select('id')
    .eq('id', pipelineId)
    .eq('workspace_id', workspaceId)
    .maybeSingle()
  if (!pipeline) return null

  const { data: stage } = await supabase
    .from('pipeline_stages')
    .select('id, status_kind')
    .eq('id', stageId)
    .eq('pipeline_id', pipelineId)
    .maybeSingle()
  return stage ?? null
}

/** Contato e empresa (quando informados) existem neste workspace? */
async function validateLinks(
  supabase: ServerClient,
  workspaceId: string,
  links: { lead_id?: string | null; company_id?: string | null }
): Promise<string | null> {
  if (links.lead_id) {
    const { data } = await supabase
      .from('leads')
      .select('id')
      .eq('id', links.lead_id)
      .eq('workspace_id', workspaceId)
      .maybeSingle()
    if (!data) return 'Contato não encontrado neste workspace.'
  }
  if (links.company_id) {
    const { data } = await supabase
      .from('companies')
      .select('id')
      .eq('id', links.company_id)
      .eq('workspace_id', workspaceId)
      .maybeSingle()
    if (!data) return 'Empresa não encontrada neste workspace.'
  }
  return null
}

function snapshot(row: Pick<DealTableRow, 'id' | 'stage_id' | 'status' | 'pipeline_id' | 'lead_id'>): DealStageSnapshot {
  return { id: row.id, stage_id: row.stage_id, status: row.status, pipeline_id: row.pipeline_id, lead_id: row.lead_id }
}

/** Efeitos de um negócio recém-criado: histórico, nota, playbook e webhook. */
async function afterDealCreated(
  supabase: ServerClient,
  workspaceId: string,
  userId: string,
  deal: DealTableRow,
  origin: string,
  notes?: string | null
): Promise<void> {
  await recordDealHistory(supabase, {
    dealId: deal.id,
    workspaceId,
    eventType: 'deal_created',
    details: `Negócio "${deal.title}" criado ${origin}.`,
    userId,
  })

  if (notes) {
    const note = await addHistoryNoteService(deal.id, workspaceId, notes, userId, supabase)
    if (note.error) console.error(`[createDeal] nota inicial do negócio ${deal.id}: ${note.error}`)
  }

  // Criado direto numa etapa de ganho/perda: registra o resultado e o lead acompanha.
  // (O "antes" é aberto na mesma etapa, para não gerar um "movido de etapa".)
  await recordDealStageChange(supabase, {
    workspaceId,
    userId,
    before: { ...snapshot(deal), status: 'open' },
    after: snapshot(deal),
    lostReason: deal.lost_reason,
  })

  const { instantiateStagePlaybookForDeal } = await import('@/lib/services/playbook-service')
  const playbook = await instantiateStagePlaybookForDeal(deal.id, deal.stage_id, workspaceId, supabase)
  if (playbook.error) console.error(`[playbook] negócio ${deal.id}: ${playbook.error}`)

  await safeDispatchEvent(workspaceId, WEBHOOK_EVENTS.DEAL_CREATED, { ...deal })
}

// ─── Criação ─────────────────────────────────────────────────────────────────

export async function findDuplicateDeals(title: string, pipelineId: string): Promise<{ id: string; title: string; status: string; stage_id: string }[]> {
  // Sem sessão: responde sem redirecionar, para a tela avisar e manter o que foi digitado.
  const guard = await requireMember()
  if (!guard.ok) return []
  const { supabase, workspaceId } = guard.ctx
  const clean = title.trim()
  if (!clean) return []
  const { data } = await supabase
    .from('deals')
    .select('id, title, status, stage_id')
    .eq('workspace_id', workspaceId)
    .eq('pipeline_id', pipelineId)
    // Ignora acento e maiúsculas ("negocio" acha "Negócio"); searchPattern escapa % e _.
    .ilike(SEARCH_COLUMN, literalSearchPattern(clean))
    .limit(5)
  return data ?? []
}

export async function createDeal(input: CreateDealInput): Promise<{ error?: string }> {
  const parsed = DealSchema.safeParse(input)
  if (!parsed.success) return { error: firstIssue(parsed.error) }

  const guard = await requireMember()
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId, userId, defaultOwnerId } = guard.ctx
  const data = parsed.data

  const stage = await findStageInPipeline(supabase, workspaceId, data.pipeline_id, data.stage_id)
  if (!stage) return { error: 'Funil ou etapa inválidos para este workspace.' }

  const linkError = await validateLinks(supabase, workspaceId, data)
  if (linkError) return { error: linkError }

  const columns = toDealColumns(data)
  // O status, a entrada na etapa e a data de fechamento vêm do gatilho do banco.
  const insert: DealInsert = {
    ...columns,
    title: data.title,
    pipeline_id: data.pipeline_id,
    stage_id: data.stage_id,
    lost_reason: stage.status_kind === 'lost' ? (data.lost_reason ?? null) : null,
    workspace_id: workspaceId,
    owner_id: defaultOwnerId,
  }

  const { data: created, error } = await supabase.from('deals').insert(insert).select('*').single()
  if (error || !created) return { error: toUserMessage(error, 'Não foi possível criar o negócio.') }

  await afterDealCreated(supabase, workspaceId, userId, created, 'no funil', data.notes)

  revalidatePath('/pipeline')
  return {}
}

const DealFromLeadSchema = z.object({
  title: DealSchema.shape.title,
  value: DealSchema.shape.value,
  lead_id: z.guid({ error: 'Contato inválido.' }),
})

export async function createDealFromLead(input: {
  title: string
  value?: number | null
  lead_id: string
}): Promise<{ error?: string }> {
  const parsed = DealFromLeadSchema.safeParse(input)
  if (!parsed.success) return { error: firstIssue(parsed.error) }

  const guard = await requireMember()
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId, userId, defaultOwnerId } = guard.ctx

  const { data: lead } = await supabase
    .from('leads')
    .select('id, company_id')
    .eq('id', parsed.data.lead_id)
    .eq('workspace_id', workspaceId)
    .maybeSingle()
  if (!lead) return { error: 'Contato não encontrado neste workspace.' }

  // Funil principal = o mais antigo que a pessoa pode usar (Membro: só os liberados).
  const { data: pipelines, error: pipeError } = await supabase
    .from('pipelines')
    .select('id')
    .eq('workspace_id', workspaceId)
    .order('created_at', { ascending: true })
    .order('id')
    .limit(1)
  if (pipeError) return { error: toUserMessage(pipeError, 'Não foi possível encontrar o funil.') }
  if (!pipelines || pipelines.length === 0) {
    return { error: 'Nenhum funil disponível para você. Peça a um administrador para criar ou liberar um funil.' }
  }
  const pipelineId = pipelines[0].id

  // Primeira etapa aberta do funil (nunca nasce direto em ganho/perda).
  const { data: stages, error: stageError } = await supabase
    .from('pipeline_stages')
    .select('id')
    .eq('pipeline_id', pipelineId)
    .eq('status_kind', 'open')
    .order('order_index', { ascending: true })
    .limit(1)
  if (stageError) return { error: toUserMessage(stageError, 'Não foi possível encontrar a etapa inicial.') }
  if (!stages || stages.length === 0) return { error: 'O funil não tem nenhuma etapa aberta.' }

  const { data: created, error } = await supabase
    .from('deals')
    .insert({
      title: parsed.data.title,
      value: parsed.data.value == null ? null : roundToCents(parsed.data.value),
      lead_id: lead.id,
      company_id: lead.company_id ?? null,
      pipeline_id: pipelineId,
      stage_id: stages[0].id,
      workspace_id: workspaceId,
      owner_id: defaultOwnerId,
    })
    .select('*')
    .single()

  if (error || !created) return { error: toUserMessage(error, 'Não foi possível criar o negócio.') }

  await afterDealCreated(supabase, workspaceId, userId, created, 'a partir de um contato')

  revalidatePath('/pipeline')
  return {}
}

// ─── Edição ──────────────────────────────────────────────────────────────────

/**
 * Atualiza o negócio. Campo ausente = não mexe; null ou '' = limpar.
 * Trocar de funil exige a etapa do novo funil. Mudar só o status leva o
 * negócio para a etapa de ganho/perda do funil (regra do banco).
 */
export async function updateDeal(
  id: string,
  input: Partial<CreateDealInput>
): Promise<{ error?: string }> {
  const parsed = DealSchema.partial().safeParse(input)
  if (!parsed.success) return { error: firstIssue(parsed.error) }
  if (!z.guid().safeParse(id).success) return { error: DEAL_NOT_FOUND }

  const guard = await requireMember()
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId, userId } = guard.ctx
  const data = parsed.data

  const { data: current, error: currentError } = await supabase
    .from('deals')
    .select('*')
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .maybeSingle()
  if (currentError) return { error: toUserMessage(currentError, 'Não foi possível salvar o negócio.') }
  if (!current) return { error: DEAL_NOT_FOUND }

  const pipelineChanged = data.pipeline_id !== undefined && data.pipeline_id !== current.pipeline_id
  if (pipelineChanged && !data.stage_id) {
    return { error: 'Para trocar de funil, escolha também a etapa no novo funil.' }
  }

  // Status final, quando a edição mexe na etapa ou no status.
  let targetKind: string | null = null
  if (data.stage_id !== undefined && data.stage_id !== current.stage_id) {
    const pipelineId = data.pipeline_id ?? current.pipeline_id
    const stage = await findStageInPipeline(supabase, workspaceId, pipelineId, data.stage_id)
    if (!stage) return { error: 'Esta etapa não pertence ao funil do negócio.' }
    targetKind = stage.status_kind
  } else if (data.status !== undefined && data.status !== current.status) {
    targetKind = data.status
  }

  const linkError = await validateLinks(supabase, workspaceId, data)
  if (linkError) return { error: linkError }

  const payload = toDealColumns(data)
  if (data.stage_id === current.stage_id) delete payload.stage_id
  if (data.pipeline_id === current.pipeline_id) delete payload.pipeline_id
  // Status só vai para o banco sozinho: com etapa nova, a etapa manda.
  if (targetKind !== null && payload.stage_id === undefined && data.status !== undefined) {
    payload.status = data.status
  }
  // Saiu da perda (ou nunca esteve nela) e ninguém mandou motivo: limpa o motivo.
  if (targetKind !== null && targetKind !== 'lost' && data.lost_reason === undefined && current.lost_reason) {
    payload.lost_reason = null
  }

  if (Object.keys(payload).length === 0) return {}

  const { data: updated, error } = await supabase
    .from('deals')
    .update(payload)
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .select('*')
    .maybeSingle()

  if (error) return { error: toUserMessage(error, 'Não foi possível salvar o negócio.') }
  if (!updated) return { error: DEAL_NOT_FOUND }

  await recordDealStageChange(supabase, {
    workspaceId,
    userId,
    before: snapshot(current),
    after: snapshot(updated),
    lostReason: updated.lost_reason,
  })

  if (updated.value !== current.value) {
    await recordDealHistory(supabase, {
      dealId: id,
      workspaceId,
      eventType: 'field_updated',
      details: 'Valor do negócio alterado.',
      userId,
      oldValue: current.value === null ? '' : String(current.value),
      newValue: updated.value === null ? '' : String(updated.value),
    })
  }
  if (updated.title !== current.title) {
    await recordDealHistory(supabase, {
      dealId: id,
      workspaceId,
      eventType: 'field_updated',
      details: 'Título do negócio alterado.',
      userId,
      oldValue: current.title,
      newValue: updated.title,
    })
  }

  await safeDispatchEvent(workspaceId, WEBHOOK_EVENTS.DEAL_UPDATED, { ...updated })

  // Sem revalidatePath: a UI aplica a edição de forma otimista. Revalidar aqui
  // re-renderizava o layout inteiro (10+ queries) a cada salvamento de campo.
  return {}
}

export async function reassignDealOwner(
  id: string,
  newOwnerId: string
): Promise<{ error?: string; warning?: string; leadMoved?: boolean }> {
  const guard = await requireAdmin('Apenas administradores podem trocar o responsável do negócio.')
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId, userId } = guard.ctx

  if (!z.guid().safeParse(id).success) return { error: DEAL_NOT_FOUND }
  if (!z.guid().safeParse(newOwnerId).success) return { error: 'Escolha um responsável válido.' }

  const { data: current } = await supabase
    .from('deals')
    .select('id, owner_id, pipeline_id, lead_id')
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .maybeSingle()
  if (!current) return { error: DEAL_NOT_FOUND }
  if (current.owner_id === newOwnerId) return {}

  const service = createServiceClient()
  const { data: target } = await service
    .from('workspace_members')
    .select('user_id, role')
    .eq('workspace_id', workspaceId)
    .eq('user_id', newOwnerId)
    .maybeSingle()
  if (!target) return { error: 'Esta pessoa não faz parte do workspace.' }

  const { data: profiles } = await service
    .from('profiles')
    .select('id, full_name')
    .in('id', [current.owner_id, newOwnerId])
  const nameOf = (uid: string) => profiles?.find((p) => p.id === uid)?.full_name?.trim() || 'Sem nome'

  // Membro só enxerga negócios dos funis liberados para ele.
  if (target.role !== 'admin') {
    const { data: access } = await service
      .from('pipeline_members')
      .select('user_id')
      .eq('pipeline_id', current.pipeline_id)
      .eq('user_id', newOwnerId)
      .maybeSingle()
    if (!access) {
      return {
        error: `${nameOf(newOwnerId)} não tem acesso a este funil e deixaria de ver o negócio. Libere o funil para essa pessoa em Configurações > Workspace antes de passar o negócio.`,
      }
    }
  }

  const { data: updated, error } = await supabase
    .from('deals')
    .update({ owner_id: newOwnerId })
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .select('*')
    .maybeSingle()

  if (error) return { error: toUserMessage(error, 'Não foi possível trocar o responsável.') }
  if (!updated) return { error: DEAL_NOT_FOUND }

  // Atividades pendentes que eram do responsável antigo seguem o negócio.
  const { error: actError } = await supabase
    .from('deal_activities')
    .update({ assigned_to: newOwnerId })
    .eq('deal_id', id)
    .eq('workspace_id', workspaceId)
    .eq('assigned_to', current.owner_id)
    .is('completed_at', null)
  if (actError) console.error(`[reassignDealOwner] atividades do negócio ${id}:`, actError.message)

  await recordDealHistory(supabase, {
    dealId: id,
    workspaceId,
    eventType: 'owner_change',
    details: `Responsável alterado de ${nameOf(current.owner_id)} para ${nameOf(newOwnerId)}.`,
    userId,
    oldValue: nameOf(current.owner_id),
    newValue: nameOf(newOwnerId),
  })

  await safeDispatchEvent(workspaceId, WEBHOOK_EVENTS.DEAL_UPDATED, { ...updated })

  // O contato segue o negócio: membro só vê o lead que é dele, e sem isso
  // recebia o negócio sem nome, telefone nem e-mail. Só não segue quando o lead
  // tem outros negócios em aberto com outra pessoa (ela deixaria de vê-lo).
  if (current.lead_id && target.role !== 'admin') {
    const contact = await followDealWithLead(supabase, workspaceId, current.lead_id, id, newOwnerId)
    if (contact === 'moved') {
      revalidatePath('/leads')
      return { leadMoved: true }
    }
    if (contact === 'kept') {
      return {
        warning: `O contato continua com o responsável atual, porque tem outros negócios em aberto com outra pessoa. ${nameOf(newOwnerId)} verá este negócio sem os dados do contato. Para passar tudo, troque o responsável no lead.`,
      }
    }
  }
  return {}
}

async function followDealWithLead(
  supabase: SessionContext['supabase'],
  workspaceId: string,
  leadId: string,
  dealId: string,
  newOwnerId: string
): Promise<'moved' | 'kept' | 'same' | 'failed'> {
  const { data: lead } = await supabase
    .from('leads')
    .select('id, owner_id')
    .eq('id', leadId)
    .eq('workspace_id', workspaceId)
    .maybeSingle()
  if (!lead) return 'failed'
  if (lead.owner_id === newOwnerId) return 'same'

  const { data: others, error: othersError } = await supabase
    .from('deals')
    .select('id')
    .eq('workspace_id', workspaceId)
    .eq('lead_id', leadId)
    .eq('status', 'open')
    .neq('id', dealId)
    .neq('owner_id', newOwnerId)
    .limit(1)
  if (othersError) return 'failed'
  if (others && others.length > 0) return 'kept'

  const { error } = await supabase
    .from('leads')
    .update({ owner_id: newOwnerId })
    .eq('id', leadId)
    .eq('workspace_id', workspaceId)
  if (error) {
    console.error(`[reassignDealOwner] lead ${leadId}:`, error.message)
    return 'failed'
  }
  return 'moved'
}

export async function deleteDeal(id: string): Promise<{ error?: string }> {
  const guard = await requireMember()
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId } = guard.ctx
  if (!z.guid().safeParse(id).success) return { error: DEAL_NOT_FOUND }

  const { data, error } = await supabase
    .from('deals')
    .delete()
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .select('id')

  if (error) return { error: toUserMessage(error, 'Não foi possível excluir o negócio.') }
  if (!data || data.length === 0) return { error: DEAL_NOT_FOUND }

  await safeDispatchEvent(workspaceId, WEBHOOK_EVENTS.DEAL_DELETED, { id })
  revalidatePath('/pipeline')
  return {}
}

/**
 * Move o negócio para outra etapa do MESMO funil.
 * Indo para a etapa de perda grava o motivo (opcional); indo para qualquer
 * outra etapa, o motivo é apagado. Devolve a linha relida (status,
 * stage_entered_at e closed_at já ajustados pelo banco).
 */
export async function moveDeal(
  id: string,
  newStageId: string,
  options?: { lostReason?: string | null }
): Promise<{ error?: string; deal?: DealTableRow }> {
  const guard = await requireMember()
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId, userId } = guard.ctx

  if (!z.guid().safeParse(id).success) return { error: DEAL_NOT_FOUND }
  if (!z.guid().safeParse(newStageId).success) return { error: 'Etapa inválida.' }

  const rawReason = options?.lostReason
  if (rawReason !== undefined && rawReason !== null && typeof rawReason !== 'string') {
    return { error: 'Motivo da perda inválido.' }
  }
  const reason = typeof rawReason === 'string' ? rawReason.trim() : ''
  if (reason.length > 1000) return { error: 'O motivo da perda pode ter no máximo 1000 caracteres.' }

  const { data: current, error: currentError } = await supabase
    .from('deals')
    .select('*')
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .maybeSingle()
  if (currentError) return { error: toUserMessage(currentError, 'Não foi possível mover o negócio.') }
  if (!current) return { error: DEAL_NOT_FOUND }

  const stage = await findStageInPipeline(supabase, workspaceId, current.pipeline_id, newStageId)
  if (!stage) {
    return { error: 'Esta etapa não pertence ao funil do negócio. Abra o negócio no funil dele e tente de novo.' }
  }

  const lostReason = stage.status_kind === 'lost' ? (reason || null) : null
  if (current.stage_id === newStageId && (current.lost_reason ?? null) === lostReason) {
    return { deal: current }
  }

  const { data: updated, error } = await supabase
    .from('deals')
    .update({ stage_id: newStageId, lost_reason: lostReason })
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .select('*')
    .maybeSingle()

  if (error) return { error: toUserMessage(error, 'Não foi possível mover o negócio.') }
  if (!updated) return { error: DEAL_NOT_FOUND }

  await recordDealStageChange(supabase, {
    workspaceId,
    userId,
    before: snapshot(current),
    after: snapshot(updated),
    lostReason,
  })

  // Sem revalidatePath: o board move o card de forma otimista no drag-and-drop.
  return { deal: updated }
}

export async function getOtherDealsOfContact(contactId: string, currentDealId: string): Promise<DealTableRow[]> {
  // Sem sessão: responde sem redirecionar, para a tela avisar e manter o que foi digitado.
  const guard = await requireMember()
  if (!guard.ok) throw new Error(guard.error)
  const { supabase, workspaceId } = guard.ctx
  const { data, error } = await supabase
    .from('deals')
    .select('*')
    .eq('lead_id', contactId)
    .neq('id', currentDealId)
    .eq('workspace_id', workspaceId)
    .order('created_at', { ascending: false })

  if (error) {
    console.error('[getOtherDealsOfContact]', error.message)
    throw new Error('Não foi possível carregar os outros negócios do contato.')
  }
  return data
}

export type DealForSelect = { id: string; title: string; lead_name: string | null }

/**
 * Negócios abertos para escolher numa lista. Sem busca, traz os 200 mais
 * recentes; com `search`, procura pelo título em todos os abertos.
 */
export async function getDealsForSelect(search?: string): Promise<DealForSelect[]> {
  // Falha lança erro (nunca lista vazia): quem chama distingue "falhou" de
  // "nenhum negócio aberto". Sem sessão também lança, sem redirecionar.
  const guard = await requireMember()
  if (!guard.ok) throw new Error(guard.error)
  const { supabase, workspaceId } = guard.ctx

  let query = supabase
    .from('deals')
    .select('id, title, lead_id')
    .eq('workspace_id', workspaceId)
    .eq('status', 'open')

  const term = typeof search === 'string' ? search.trim() : ''
  if (term) query = query.ilike(SEARCH_COLUMN, literalSearchPattern(term))

  const { data: rows, error } = await query
    .order('created_at', { ascending: false })
    .order('id')
    .limit(200)

  if (error || !rows) {
    if (error) console.error('[getDealsForSelect]', error.message)
    throw new Error('Não foi possível carregar os negócios. Tente de novo.')
  }

  const leadIds = rows.map((r) => r.lead_id).filter((leadId): leadId is string => leadId !== null)
  const { data: leads, error: leadsError } = await fetchByIds(leadIds, (ids, from, to) =>
    supabase.from('leads').select('id, name').in('id', ids).order('id').range(from, to)
  )
  // Sem os nomes dos leads a lista ainda serve: segue só com os títulos.
  if (leadsError) console.error('[getDealsForSelect] leads:', leadsError)
  const leadMap = new Map(leads.map((l) => [l.id, l.name]))

  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    lead_name: r.lead_id ? (leadMap.get(r.lead_id) ?? null) : null,
  }))
}

export interface DealPanelData {
  title: string
  value: number | null
  status: string
  stage_id: string | null
  pipeline_id: string | null
  stage_name: string | null
  pipeline_name: string | null
}

export async function getDealForPanel(dealId: string): Promise<DealPanelData | null> {
  // Sem sessão: responde sem redirecionar, para a tela avisar e manter o que foi digitado.
  const guard = await requireMember()
  if (!guard.ok) return null
  const { supabase, workspaceId } = guard.ctx

  const { data: deal } = await supabase
    .from('deals')
    .select('title, value, status, stage_id, pipeline_id')
    .eq('id', dealId)
    .eq('workspace_id', workspaceId)
    .maybeSingle()

  if (!deal) return null

  const [stageRes, pipeRes] = await Promise.all([
    supabase.from('pipeline_stages').select('name').eq('id', deal.stage_id).maybeSingle(),
    supabase.from('pipelines').select('name').eq('id', deal.pipeline_id).maybeSingle(),
  ])

  return {
    title: deal.title,
    value: deal.value,
    status: deal.status,
    stage_id: deal.stage_id,
    pipeline_id: deal.pipeline_id,
    stage_name: stageRes.data?.name ?? null,
    pipeline_name: pipeRes.data?.name ?? null,
  }
}
