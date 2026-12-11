'use server'

import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { fetchAllRows } from '@/lib/supabase/fetch-all'
import { requireAdmin, requireMember } from '@/lib/auth/guards'
import { toUserMessage } from '@/lib/utils/errors'
import { isDayKey, zonedTimeToUtc } from '@/lib/utils/locale'
import { getWorkspaceLocaleById } from '@/lib/supabase/workspace-locale'
import type { Database, DealActivity, PipelineStageActivity, PlaybookActivityType } from '@/types/supabase'
import { WEBHOOK_EVENTS } from '@/lib/webhooks/events'
import { recordDealHistory } from '@/lib/services/history-service'
import { safeDispatchEvent } from '@/lib/services/deal-service'

type DealActivityUpdate = Database['public']['Tables']['deal_activities']['Update']
type ServerClient = Awaited<ReturnType<typeof createClient>>

const ACTIVITY_NOT_FOUND = 'Atividade não encontrada, ou você não tem acesso a ela.'
const DEAL_NOT_FOUND = 'Negócio não encontrado, ou você não tem acesso a ele.'

// ── Validação ──────────────────────────────────────────────────────────────────

const ACTIVITY_TYPES = ['call', 'email', 'whatsapp', 'instagram', 'meeting', 'task', 'social', 'proposal', 'closure'] as const

function emptyToNull(value: unknown): unknown {
  return typeof value === 'string' && value.trim() === '' ? null : value
}

function optionalText(max: number, label: string) {
  return z.preprocess(
    emptyToNull,
    z.string({ error: `${label}: valor inválido.` }).trim().max(max, `${label} pode ter no máximo ${max} caracteres.`).nullable().optional()
  )
}

/** Instante (ISO com hora). Vazio = sem data. */
function optionalInstant(label: string) {
  return z.preprocess(
    emptyToNull,
    z
      .string({ error: `${label}: data inválida.` })
      .trim()
      .refine((v) => !Number.isNaN(Date.parse(v)), `${label}: data inválida.`)
      // Dia sem hora ('AAAA-MM-DD') fica como está e vira meio-dia no fuso do
      // workspace em resolveDayOnly; o resto vira instante ISO.
      .transform((v) => (isDayKey(v) ? v : new Date(v).toISOString()))
      .nullable()
      .optional()
  )
}

const ActivityFieldsSchema = z.object({
  title: z.string({ error: 'Dê um título à atividade.' }).trim().min(1, 'Dê um título à atividade.').max(255, 'O título pode ter no máximo 255 caracteres.'),
  activity_type: z.enum(ACTIVITY_TYPES, { error: 'Tipo de atividade inválido.' }),
  icon_key: optionalText(50, 'Ícone'),
  script: optionalText(10000, 'Roteiro'),
  action_label: optionalText(60, 'Texto do botão'),
  due_date: optionalInstant('Prazo'),
  scheduled_start_at: optionalInstant('Início'),
  scheduled_end_at: optionalInstant('Fim'),
  reminder_at: optionalInstant('Lembrete'),
  assigned_to: z.preprocess(emptyToNull, z.guid({ error: 'Responsável inválido.' }).nullable().optional()),
  priority: z.enum(['low', 'normal', 'high', 'urgent'], { error: 'Prioridade inválida.' }).optional(),
  notes: optionalText(5000, 'Observações'),
  day_offset: z.number({ error: 'Dia inválido.' }).int('Dia inválido.').min(0, 'Dia inválido.').max(365, 'Dia inválido.').optional(),
  order_index: z.number().int().min(0).max(10_000).optional(),
})

/** Hora usada quando chega só o dia: meio-dia no fuso do workspace (nunca vira o dia anterior). */
const DAY_ONLY_TIME = '12:00'

async function resolveDayOnly<T extends Record<string, unknown>>(
  data: T,
  keys: (keyof T)[],
  workspaceId: string
): Promise<T> {
  if (!keys.some((key) => isDayKey(data[key]))) return data
  const { timezone } = await getWorkspaceLocaleById(workspaceId)
  const out = { ...data }
  for (const key of keys) {
    const value = out[key]
    if (typeof value === 'string' && isDayKey(value)) {
      Object.assign(out, { [key]: zonedTimeToUtc(value, DAY_ONLY_TIME, timezone).toISOString() })
    }
  }
  return out
}

function firstIssue(error: z.ZodError): string {
  return error.issues[0]?.message ?? 'Dados inválidos.'
}

function ms(value: string | null | undefined): number | null {
  if (!value) return null
  const t = new Date(value).getTime()
  return Number.isNaN(t) ? null : t
}

/** Fim antes do início e lembrete depois do horário da atividade são recusados. */
function validateSchedule(values: {
  start: string | null
  end: string | null
  due: string | null
  reminder: string | null
}): string | null {
  const start = ms(values.start)
  const end = ms(values.end)
  if (start !== null && end !== null && end < start) return 'O fim da atividade precisa ser depois do início.'
  const reference = start ?? ms(values.due)
  const reminder = ms(values.reminder)
  if (reminder !== null && reference !== null && reminder > reference) {
    return 'O lembrete precisa ser antes (ou no horário) da atividade.'
  }
  return null
}

/** Responsável precisa ser membro do workspace. */
async function isWorkspaceMemberId(workspaceId: string, userId: string): Promise<boolean> {
  const service = createServiceClient()
  const { data } = await service
    .from('workspace_members')
    .select('user_id')
    .eq('workspace_id', workspaceId)
    .eq('user_id', userId)
    .maybeSingle()
  return Boolean(data)
}

async function findStageInWorkspace(supabase: ServerClient, workspaceId: string, stageId: string): Promise<boolean> {
  const { data: stage } = await supabase.from('pipeline_stages').select('id, pipeline_id').eq('id', stageId).maybeSingle()
  if (!stage) return false
  const { data: pipeline } = await supabase
    .from('pipelines')
    .select('id')
    .eq('id', stage.pipeline_id)
    .eq('workspace_id', workspaceId)
    .maybeSingle()
  return Boolean(pipeline)
}

// ── Queries ────────────────────────────────────────────────────────────────────

export async function getDealActivities(dealId: string): Promise<DealActivity[]> {
  // Sem sessão: responde sem redirecionar, para a tela avisar e manter o que foi digitado.
  const guard = await requireMember()
  if (!guard.ok) throw new Error(guard.error)
  const { supabase, workspaceId } = guard.ctx

  // Todas as páginas: o PostgREST corta em 1.000 linhas sem avisar e o
  // contador "X de Y concluídas" ficava errado. O .order('id') deixa a paginação estável.
  const { data, error } = await fetchAllRows<DealActivity>((from, to) =>
    supabase
      .from('deal_activities')
      .select('*')
      .eq('deal_id', dealId)
      .eq('workspace_id', workspaceId)
      .order('day_offset', { ascending: true })
      .order('order_index', { ascending: true })
      .order('id')
      .range(from, to)
  )

  if (error) {
    console.error('[getDealActivities]', error)
    throw new Error('Não foi possível carregar as atividades do negócio.')
  }
  return data
}

export async function getPipelineStageActivities(stageId: string): Promise<PipelineStageActivity[]> {
  // Sem sessão: responde sem redirecionar, para a tela avisar e manter o que foi digitado.
  const guard = await requireMember()
  if (!guard.ok) throw new Error(guard.error)
  const { supabase, workspaceId } = guard.ctx

  const { data, error } = await supabase
    .from('pipeline_stage_activities')
    .select('*')
    .eq('stage_id', stageId)
    .eq('workspace_id', workspaceId)
    .eq('is_active', true)
    .order('day_offset', { ascending: true })
    .order('order_index', { ascending: true })

  if (error) {
    console.error('[getPipelineStageActivities]', error.message)
    throw new Error('Não foi possível carregar o playbook da etapa.')
  }
  return data ?? []
}

// ── Deal Activity Mutations ────────────────────────────────────────────────────

export async function toggleDealActivity(
  activityId: string,
  complete: boolean
): Promise<{ error?: string }> {
  const guard = await requireMember()
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId, userId } = guard.ctx
  if (!z.guid().safeParse(activityId).success) return { error: ACTIVITY_NOT_FOUND }

  const { data: activity, error } = await supabase
    .from('deal_activities')
    .update({
      completed_at: complete ? new Date().toISOString() : null,
      completed_by: complete ? userId : null,
    })
    .eq('id', activityId)
    .eq('workspace_id', workspaceId)
    .select('id, deal_id, title')
    .maybeSingle()

  if (error) return { error: toUserMessage(error, 'Não foi possível atualizar a atividade.') }
  if (!activity) return { error: ACTIVITY_NOT_FOUND }

  await recordDealHistory(supabase, {
    dealId: activity.deal_id,
    workspaceId,
    eventType: 'activity_completed',
    details: complete ? `Atividade concluída: "${activity.title}"` : `Atividade reaberta: "${activity.title}"`,
    userId,
    oldValue: complete ? 'Pendente' : 'Concluída',
    newValue: complete ? 'Concluída' : 'Pendente',
  })

  if (complete) {
    await safeDispatchEvent(workspaceId, WEBHOOK_EVENTS.ACTIVITY_COMPLETED, { id: activityId, deal_id: activity.deal_id })
  }
  return {}
}

const CreateActivitySchema = ActivityFieldsSchema.extend({
  deal_id: z.guid({ error: DEAL_NOT_FOUND }),
  is_custom: z.boolean().optional(),
})

export async function createDealActivity(input: {
  deal_id: string
  title: string
  activity_type: PlaybookActivityType
  icon_key?: string
  script?: string
  /** Texto do botão principal (vazio = padrão do tipo). */
  action_label?: string | null
  due_date?: string
  scheduled_start_at?: string
  scheduled_end_at?: string
  /** undefined = dono do negócio; null = sem responsável. */
  assigned_to?: string | null
  /** undefined = lembrete no horário (se for no futuro); null = sem lembrete. */
  reminder_at?: string | null
  priority?: string
  notes?: string
  day_offset?: number
  order_index?: number
  is_custom?: boolean
  source_template_id?: string
}): Promise<{ data?: DealActivity; error?: string }> {
  // Só os campos permitidos: qualquer outra coluna enviada é descartada.
  const parsed = CreateActivitySchema.safeParse(input)
  if (!parsed.success) return { error: firstIssue(parsed.error) }

  const guard = await requireMember()
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId, userId } = guard.ctx
  const data = await resolveDayOnly(parsed.data, ['due_date', 'scheduled_start_at', 'scheduled_end_at', 'reminder_at'], workspaceId)

  const { data: deal } = await supabase
    .from('deals')
    .select('id, owner_id')
    .eq('id', data.deal_id)
    .eq('workspace_id', workspaceId)
    .maybeSingle()
  if (!deal) return { error: DEAL_NOT_FOUND }

  // Com prazo e sem início explícito, o início espelha o prazo (aparece no calendário).
  const scheduledStart = data.scheduled_start_at ?? data.due_date ?? null
  const dueDate = data.due_date ?? scheduledStart

  // Sem responsável informado vai para o dono do negócio; "Nenhum" (null) é respeitado.
  const assignedTo = data.assigned_to === undefined ? deal.owner_id : data.assigned_to
  if (assignedTo && assignedTo !== deal.owner_id && !(await isWorkspaceMemberId(workspaceId, assignedTo))) {
    return { error: 'O responsável escolhido não faz parte do workspace.' }
  }

  // Lembrete padrão no horário da atividade, só se ainda for no futuro.
  const reminderAt =
    data.reminder_at === undefined
      ? scheduledStart && (ms(scheduledStart) ?? 0) > Date.now()
        ? scheduledStart
        : null
      : data.reminder_at

  const scheduleError = validateSchedule({
    start: scheduledStart,
    end: data.scheduled_end_at ?? null,
    due: dueDate,
    reminder: reminderAt,
  })
  if (scheduleError) return { error: scheduleError }

  const { data: created, error } = await supabase
    .from('deal_activities')
    .insert({
      deal_id: data.deal_id,
      workspace_id: workspaceId,
      title: data.title,
      activity_type: data.activity_type,
      icon_key: data.icon_key ?? null,
      script: data.script ?? null,
      action_label: data.action_label ?? null,
      due_date: dueDate,
      scheduled_start_at: scheduledStart,
      scheduled_end_at: data.scheduled_end_at ?? null,
      reminder_at: reminderAt,
      assigned_to: assignedTo,
      priority: data.priority ?? 'normal',
      notes: data.notes ?? null,
      is_custom: data.is_custom ?? true,
      day_offset: data.day_offset ?? 0,
      order_index: data.order_index ?? 0,
    })
    .select('*')
    .single()

  if (error || !created) return { error: toUserMessage(error, 'Não foi possível criar a atividade.') }

  await recordDealHistory(supabase, {
    dealId: data.deal_id,
    workspaceId,
    eventType: 'activity_created',
    details: `Nova atividade adicionada: "${data.title}"`,
    userId,
  })
  await safeDispatchEvent(workspaceId, WEBHOOK_EVENTS.ACTIVITY_CREATED, { ...created })

  return { data: created }
}

const UpdateActivitySchema = ActivityFieldsSchema.partial()

export async function updateDealActivity(
  id: string,
  input: {
    title?: string
    activity_type?: PlaybookActivityType
    icon_key?: string | null
    script?: string | null
    action_label?: string | null
    day_offset?: number
    due_date?: string | null
    order_index?: number
    scheduled_start_at?: string | null
    scheduled_end_at?: string | null
    assigned_to?: string | null
    reminder_at?: string | null
    priority?: string
    notes?: string | null
  }
): Promise<{ error?: string }> {
  // Só os campos permitidos (workspace_id, deal_id, completed_by... são descartados).
  const parsed = UpdateActivitySchema.safeParse(input)
  if (!parsed.success) return { error: firstIssue(parsed.error) }

  const guard = await requireMember()
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId } = guard.ctx
  const data = await resolveDayOnly(parsed.data, ['due_date', 'scheduled_start_at', 'scheduled_end_at', 'reminder_at'], workspaceId)
  if (!z.guid().safeParse(id).success) return { error: ACTIVITY_NOT_FOUND }

  const { data: current, error: currentError } = await supabase
    .from('deal_activities')
    .select('id, deal_id, due_date, scheduled_start_at, scheduled_end_at, reminder_at, reminder_sent_at, assigned_to')
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .maybeSingle()
  if (currentError) return { error: toUserMessage(currentError, 'Não foi possível salvar a atividade.') }
  if (!current) return { error: ACTIVITY_NOT_FOUND }

  const patch: DealActivityUpdate = {}
  for (const key of Object.keys(data) as (keyof typeof data)[]) {
    const value = data[key]
    if (value !== undefined) Object.assign(patch, { [key]: value })
  }

  if (data.assigned_to && data.assigned_to !== current.assigned_to && !(await isWorkspaceMemberId(workspaceId, data.assigned_to))) {
    return { error: 'O responsável escolhido não faz parte do workspace.' }
  }

  const nextStart = data.scheduled_start_at !== undefined ? data.scheduled_start_at : current.scheduled_start_at
  const nextDue = data.due_date !== undefined ? data.due_date : current.due_date
  const reference = nextStart ?? nextDue
  const oldReference = current.scheduled_start_at ?? current.due_date
  const scheduleMoved = ms(reference) !== ms(oldReference)

  // Lembrete não informado acompanha o novo horário quando era "no horário"
  // ou quando ficaria depois da atividade.
  if (data.reminder_at === undefined && scheduleMoved && current.reminder_at) {
    const followsSchedule = ms(current.reminder_at) === ms(oldReference)
    const afterNew = reference !== null && (ms(current.reminder_at) ?? 0) > (ms(reference) ?? 0)
    if (followsSchedule || afterNew) {
      patch.reminder_at = reference && (ms(reference) ?? 0) > Date.now() ? reference : null
    }
  }

  const nextReminder = patch.reminder_at !== undefined ? patch.reminder_at : current.reminder_at
  if (data.reminder_at !== undefined || data.scheduled_start_at !== undefined || data.scheduled_end_at !== undefined || data.due_date !== undefined) {
    const scheduleError = validateSchedule({
      start: nextStart,
      end: data.scheduled_end_at !== undefined ? data.scheduled_end_at : current.scheduled_end_at,
      due: nextDue,
      reminder: nextReminder,
    })
    if (scheduleError) return { error: scheduleError }
  }

  // Reagendou: o lembrete novo precisa poder disparar de novo.
  if (current.reminder_sent_at && (ms(nextReminder) !== ms(current.reminder_at) || scheduleMoved)) {
    patch.reminder_sent_at = null
  }

  if (Object.keys(patch).length === 0) return {}

  const { data: updated, error } = await supabase
    .from('deal_activities')
    .update(patch)
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .select('id')
    .maybeSingle()

  if (error) return { error: toUserMessage(error, 'Não foi possível salvar a atividade.') }
  if (!updated) return { error: ACTIVITY_NOT_FOUND }
  return {}
}

export async function deleteDealActivity(id: string): Promise<{ error?: string }> {
  const guard = await requireMember()
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId } = guard.ctx
  if (!z.guid().safeParse(id).success) return { error: ACTIVITY_NOT_FOUND }

  const { data, error } = await supabase
    .from('deal_activities')
    .delete()
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .select('id')

  if (error) return { error: toUserMessage(error, 'Não foi possível excluir a atividade.') }
  if (!data || data.length === 0) return { error: ACTIVITY_NOT_FOUND }
  return {}
}

export async function clearDealActivities(dealId: string): Promise<{ error?: string }> {
  const guard = await requireMember()
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId, userId } = guard.ctx
  if (!z.guid().safeParse(dealId).success) return { error: DEAL_NOT_FOUND }

  const { data: deal } = await supabase
    .from('deals')
    .select('id')
    .eq('id', dealId)
    .eq('workspace_id', workspaceId)
    .maybeSingle()
  if (!deal) return { error: DEAL_NOT_FOUND }

  const { data, error } = await supabase
    .from('deal_activities')
    .delete()
    .eq('deal_id', dealId)
    .eq('workspace_id', workspaceId)
    .select('id')

  if (error) return { error: toUserMessage(error, 'Não foi possível remover as atividades.') }

  const count = data?.length ?? 0
  if (count > 0) {
    await recordDealHistory(supabase, {
      dealId,
      workspaceId,
      eventType: 'activity_updated',
      details: `${count} ${count === 1 ? 'atividade removida' : 'atividades removidas'} de uma vez.`,
      userId,
    })
  }
  return {}
}

// ── Stage Template Mutations ───────────────────────────────────────────────────

const StageTemplateSchema = z.object({
  id: z.guid().optional(),
  stage_id: z.guid({ error: 'Etapa inválida.' }),
  title: ActivityFieldsSchema.shape.title,
  activity_type: ActivityFieldsSchema.shape.activity_type,
  icon_key: optionalText(50, 'Ícone'),
  action_label: optionalText(60, 'Texto do botão'),
  day_offset: z.number({ error: 'Dia inválido.' }).int('Dia inválido.').min(1, 'O dia precisa ser 1 ou mais.').max(365, 'Dia inválido.'),
  script: optionalText(10000, 'Roteiro'),
  order_index: z.number().int().min(0).max(10_000),
})

export async function upsertStageActivityTemplate(input: {
  id?: string
  stage_id: string
  title: string
  activity_type: PlaybookActivityType
  icon_key?: string
  action_label?: string
  day_offset: number
  script?: string
  order_index: number
}): Promise<{ error?: string }> {
  const parsed = StageTemplateSchema.safeParse(input)
  if (!parsed.success) return { error: firstIssue(parsed.error) }
  const data = parsed.data

  const guard = await requireAdmin('Apenas administradores podem editar o playbook das etapas.')
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId } = guard.ctx

  if (!(await findStageInWorkspace(supabase, workspaceId, data.stage_id))) return { error: 'Etapa não encontrada neste workspace.' }

  const values = {
    title: data.title,
    activity_type: data.activity_type,
    icon_key: data.icon_key ?? null,
    action_label: data.action_label ?? null,
    day_offset: data.day_offset,
    script: data.script ?? null,
    order_index: data.order_index,
  }

  if (data.id) {
    const { data: updated, error } = await supabase
      .from('pipeline_stage_activities')
      .update(values)
      .eq('id', data.id)
      .eq('stage_id', data.stage_id)
      .eq('workspace_id', workspaceId)
      .select('id')
      .maybeSingle()
    if (error) return { error: toUserMessage(error, 'Não foi possível salvar a atividade do playbook.') }
    if (!updated) return { error: 'Atividade do playbook não encontrada.' }
  } else {
    const { error } = await supabase
      .from('pipeline_stage_activities')
      .insert({ ...values, stage_id: data.stage_id, workspace_id: workspaceId })
    if (error) return { error: toUserMessage(error, 'Não foi possível salvar a atividade do playbook.') }
  }

  return {}
}

// ── SDR Cadence Template ───────────────────────────────────────────────────────

type TemplateEntry = {
  title: string
  activity_type: PlaybookActivityType
  day_offset: number
  order_index: number
  script?: string
  action_label?: string
}

const SDR_CADENCE_6_DAYS: TemplateEntry[] = [
  // Dia 1
  {
    title: 'Tentativa de contato 1', activity_type: 'call', day_offset: 1, order_index: 0,
    action_label: 'Ligar',
    script: 'Olá [NOME DO LEAD], tudo bem? Eu sou [SEU NOME] da [NOME DA EMPRESA].\n\nVi que você demonstrou interesse em [PRODUTO/SERVIÇO] e gostaria de entender melhor o seu momento.\n\nTem 5 minutinhos para conversarmos agora?',
  },
  {
    title: 'Abordagem inicial', activity_type: 'whatsapp', day_offset: 1, order_index: 1,
    action_label: 'Enviar WhatsApp',
    script: 'Olá [NOME DO LEAD]! 👋\n\nSou [SEU NOME] da [NOME DA EMPRESA]. Entrei em contato pois percebi que você tem interesse em [PRODUTO/SERVIÇO].\n\nFaz sentido conversarmos sobre como podemos te ajudar com [PRINCIPAL DOR]?\n\nQual o melhor horário para você?',
  },
  {
    title: 'E-mail de apresentação', activity_type: 'email', day_offset: 1, order_index: 2,
    action_label: 'Enviar E-mail',
    script: 'Assunto: [NOME DO LEAD], sobre [PRODUTO/SERVIÇO]\n\nOlá [NOME DO LEAD],\n\nMeu nome é [SEU NOME] e trabalho na [NOME DA EMPRESA].\n\nEntramos em contato porque empresas como a [EMPRESA DO LEAD] frequentemente enfrentam desafios com [PRINCIPAL DOR]. Ajudamos nossos clientes a [PRINCIPAL BENEFÍCIO].\n\nPosso te apresentar como faríamos isso?\n\nAbraços,\n[SEU NOME]',
  },
  // Dia 2
  {
    title: 'Tentativa de contato 2', activity_type: 'call', day_offset: 2, order_index: 0,
    action_label: 'Ligar',
    script: 'Olá [NOME DO LEAD], tentei falar com você ontem, mas não consegui.\n\nSou [SEU NOME] da [NOME DA EMPRESA]. Gostaria apenas de entender se [PRODUTO/SERVIÇO] ainda é uma prioridade para você.\n\nPodemos conversar agora?',
  },
  {
    title: 'Mensagem de contexto e dor', activity_type: 'whatsapp', day_offset: 2, order_index: 1,
    action_label: 'Enviar WhatsApp',
    script: 'Oi [NOME DO LEAD]!\n\nOntem tentei te ligar e vi que estava ocupado.\n\nSó uma pergunta rápida: qual é o seu maior desafio hoje com [ÁREA RELACIONADA AO PRODUTO]?\n\nÉ para entender se posso ajudar de verdade. 🙏',
  },
  // Dia 3
  {
    title: 'Tentativa de contato 3', activity_type: 'call', day_offset: 3, order_index: 0,
    action_label: 'Ligar',
    script: 'Olá [NOME DO LEAD], terceira tentativa de contato.\n\nSei que você está ocupado, mas acredito que posso te ajudar com [PRINCIPAL DOR].\n\nSe não for o momento certo, tudo bem me dizer e eu paro de ligar. Mas se ainda faz sentido, posso apresentar uma solução em 10 minutos. Fala aí!',
  },
  {
    title: 'WhatsApp vácuo', activity_type: 'whatsapp', day_offset: 3, order_index: 1,
    action_label: 'Enviar WhatsApp',
    script: '[NOME DO LEAD]... 👀',
  },
  {
    title: 'Tentativa de conexão social', activity_type: 'social', day_offset: 3, order_index: 2,
    action_label: 'Conectar',
    script: 'Enviar pedido de conexão no LinkedIn com a seguinte mensagem:\n\n"Olá [NOME DO LEAD]! Vi o seu perfil e trabalho com [ÁREA]. Tenho algo que pode ser relevante para você e [NOME DA EMPRESA DO LEAD]. Posso compartilhar?"',
  },
  // Dia 4
  {
    title: 'Tentativa de contato 4', activity_type: 'call', day_offset: 4, order_index: 0,
    action_label: 'Ligar',
    script: 'Olá [NOME DO LEAD], aqui é [SEU NOME] da [NOME DA EMPRESA]. Insistente, eu sei! 😄\n\nMas é porque tenho um case de sucesso de uma empresa parecida com a sua que gostaria de te mostrar.\n\nConsegue 10 minutos essa semana?',
  },
  {
    title: 'Conteúdo ou prova social', activity_type: 'email', day_offset: 4, order_index: 1,
    action_label: 'Enviar E-mail',
    script: 'Assunto: Como [EMPRESA CASE] resolveu [PRINCIPAL DOR]\n\nOlá [NOME DO LEAD],\n\nSei que você está ocupado, então vou ser direto:\n\nA [EMPRESA CASE], que atua em [SEGMENTO SIMILAR], conseguiu [RESULTADO ESPECÍFICO] em [TEMPO] usando [PRODUTO/SERVIÇO].\n\nAcredito que podemos replicar isso para a [EMPRESA DO LEAD].\n\nPosso te mostrar como em uma conversa de 20 minutos?\n\n[SEU NOME]',
  },
  {
    title: 'Interação social', activity_type: 'social', day_offset: 4, order_index: 2,
    action_label: 'Interagir',
    script: 'Curtir e comentar uma publicação recente do [NOME DO LEAD] ou da empresa dele no LinkedIn.\n\nComentário sugerido: "[Comentário genuíno sobre o conteúdo deles relacionado ao seu produto/serviço]"',
  },
  // Dia 5
  {
    title: 'Tentativa de contato 5', activity_type: 'call', day_offset: 5, order_index: 0,
    action_label: 'Ligar',
    script: 'Oi [NOME DO LEAD]! [SEU NOME] da [NOME DA EMPRESA].\n\nÚltima ligação antes de encerrar por aqui. Só quero saber: [PRODUTO/SERVIÇO] ainda é uma prioridade para você ou devo entrar em contato em outro momento?\n\nSem compromisso, só me ajuda a entender. 🙏',
  },
  {
    title: 'Pergunta direta de prioridade', activity_type: 'whatsapp', day_offset: 5, order_index: 1,
    action_label: 'Enviar WhatsApp',
    script: 'Oi [NOME DO LEAD], [SEU NOME] aqui.\n\nPergunta direta: resolver [PRINCIPAL DOR] ainda é uma prioridade para você agora?\n\nSe sim, adoraria conversar. Se não é o momento, tudo bem também — só me avisa! 😊',
  },
  // Dia 6
  {
    title: 'Tentativa de contato 6', activity_type: 'call', day_offset: 6, order_index: 0,
    action_label: 'Ligar',
    script: 'Olá [NOME DO LEAD]. [SEU NOME] da [NOME DA EMPRESA], última tentativa.\n\nNão quero ser insistente além do que já fui. Se ainda faz sentido conversar, estou aqui. Se preferir que eu entre em contato em outro momento, é só me dizer.\n\nObrigado pela atenção!',
  },
  {
    title: 'WhatsApp encerramento', activity_type: 'whatsapp', day_offset: 6, order_index: 1,
    action_label: 'Enviar WhatsApp',
    script: 'Olá [NOME DO LEAD]!\n\nEsta será minha última mensagem por aqui para não tomar mais o seu tempo.\n\nCaso o cenário mude e queira conversar sobre [PRODUTO/SERVIÇO], estarei à disposição.\n\nFoi um prazer! 🤝\n[SEU NOME] — [NOME DA EMPRESA]',
  },
  {
    title: 'E-mail encerramento', activity_type: 'email', day_offset: 6, order_index: 2,
    action_label: 'Enviar E-mail',
    script: 'Assunto: Encerrando por aqui, [NOME DO LEAD]\n\nOlá [NOME DO LEAD],\n\nFiz diversas tentativas de contato nas últimas semanas e não consegui te alcançar — certamente você está muito ocupado, o que entendo perfeitamente.\n\nVou encerrar minhas tentativas por ora, mas caso o cenário mude ou queira retomar a conversa sobre como podemos ajudar com [PRINCIPAL DOR], estarei aqui.\n\nFoi um prazer,\n[SEU NOME]\n[NOME DA EMPRESA] | [TELEFONE]',
  },
]

/** Idempotent: seeds the SDR 6-day cadence into a stage. Won't duplicate if already seeded. */
export async function seedSDRCadenceTemplate(stageId: string): Promise<{ error?: string; created: number }> {
  const guard = await requireAdmin('Apenas administradores podem editar o playbook das etapas.')
  if (!guard.ok) return { error: guard.error, created: 0 }
  const { supabase, workspaceId } = guard.ctx

  if (!z.guid().safeParse(stageId).success || !(await findStageInWorkspace(supabase, workspaceId, stageId))) {
    return { error: 'Etapa não encontrada neste workspace.', created: 0 }
  }

  const { data: existing, error: existingError } = await supabase
    .from('pipeline_stage_activities')
    .select('title')
    .eq('stage_id', stageId)
    .eq('workspace_id', workspaceId)
  if (existingError) return { error: toUserMessage(existingError, 'Não foi possível ler o playbook da etapa.'), created: 0 }

  const existingTitles = new Set((existing ?? []).map((e) => e.title))
  const toInsert = SDR_CADENCE_6_DAYS.filter((t) => !existingTitles.has(t.title))

  if (toInsert.length === 0) return { created: 0 }

  const { error } = await supabase.from('pipeline_stage_activities').insert(
    toInsert.map((t) => ({
      stage_id: stageId,
      workspace_id: workspaceId,
      title: t.title,
      activity_type: t.activity_type,
      day_offset: t.day_offset,
      order_index: t.order_index,
      script: t.script,
      action_label: t.action_label,
      is_active: true,
    }))
  )

  if (error) return { error: toUserMessage(error, 'Não foi possível criar a cadência na etapa.'), created: 0 }

  return { created: toInsert.length }
}

// ── Idempotent stage playbook instantiation ────────────────────────────────────

/** Creates deal activities from stage templates. Skips templates already instantiated. */
export async function instantiateStagePlaybook(
  dealId: string,
  stageId: string,
  stageEnteredAt: Date = new Date()
): Promise<{ error?: string }> {
  const guard = await requireMember()
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId } = guard.ctx

  const { instantiateStagePlaybookForDeal } = await import('@/lib/services/playbook-service')
  return instantiateStagePlaybookForDeal(dealId, stageId, workspaceId, supabase, stageEnteredAt)
}
