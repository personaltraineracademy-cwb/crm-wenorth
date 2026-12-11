'use server'

import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { requireMember } from '@/lib/auth/guards'
import { toUserMessage } from '@/lib/utils/errors'
import { addDays, isDayKey, todayKey, toDayKey, zonedTimeToUtc } from '@/lib/utils/locale'
import { getWorkspaceLocaleById } from '@/lib/supabase/workspace-locale'
import {
  computePlaybookSchedule,
  PLAYBOOK_DEFAULT_TIME,
  resolvePlaybookStartDay,
  shiftBusinessDays,
  shiftInstantByBusinessDays,
} from '@/lib/services/playbook-service'
import { recordDealHistory } from '@/lib/services/history-service'
import type { Database, DealActivity, Playbook, PlaybookActivity } from '@/types/supabase'

type SupabaseServerClient = Awaited<ReturnType<typeof createClient>>
type InsertDealActivity = Database['public']['Tables']['deal_activities']['Insert']
type CopiedDealActivity = Pick<
  DealActivity,
  | 'id'
  | 'deal_id'
  | 'day_offset'
  | 'order_index'
  | 'due_date'
  | 'scheduled_start_at'
  | 'scheduled_end_at'
  | 'reminder_at'
  | 'assigned_to'
  | 'priority'
  | 'icon_key'
  | 'script'
  | 'action_label'
>

const ACTIVITY_TYPES = ['call', 'email', 'whatsapp', 'instagram', 'meeting', 'task', 'social', 'proposal', 'closure'] as const
const TEMPLATE_NOT_FOUND = 'Modelo não encontrado neste workspace.'
const TEMPLATE_ACTIVITY_NOT_FOUND = 'Atividade do modelo não encontrada.'

function emptyToNull(value: unknown): unknown {
  return typeof value === 'string' && value.trim() === '' ? null : value
}

function optionalText(max: number, label: string) {
  return z.preprocess(
    emptyToNull,
    z.string({ error: `${label}: valor inválido.` }).trim().max(max, `${label} pode ter no máximo ${max} caracteres.`).nullable().optional()
  )
}

function firstIssue(error: z.ZodError): string {
  return error.issues[0]?.message ?? 'Dados inválidos.'
}

const TemplateActivitySchema = z.object({
  title: z.string({ error: 'Dê um título à atividade.' }).trim().min(1, 'Dê um título à atividade.').max(255, 'O título pode ter no máximo 255 caracteres.'),
  activity_type: z.enum(ACTIVITY_TYPES, { error: 'Tipo de atividade inválido.' }),
  day_offset: z.number({ error: 'Dia inválido.' }).int('Dia inválido.').min(1, 'O dia precisa ser 1 ou mais.').max(365, 'Dia inválido.'),
  order_index: z.number().int().min(0).max(10_000),
  script: optionalText(10000, 'Roteiro'),
  action_label: optionalText(60, 'Texto do botão'),
  icon_key: optionalText(50, 'Ícone'),
})

function ms(value: string | null): number | null {
  if (!value) return null
  const t = new Date(value).getTime()
  return Number.isNaN(t) ? null : t
}

/** Data da nova atividade a partir de uma atividade já copiada do mesmo modelo (dias úteis, 09:00 no fuso). */
function buildDateFromAnchor(anchor: CopiedDealActivity, dayOffset: number, timeZone: string) {
  const source = anchor.scheduled_start_at ?? anchor.due_date
  const anchorDay = source && ms(source) !== null ? toDayKey(source, timeZone) : todayKey(timeZone)
  const day = shiftBusinessDays(anchorDay, dayOffset - anchor.day_offset)
  return zonedTimeToUtc(day, PLAYBOOK_DEFAULT_TIME, timeZone).toISOString()
}

async function findCopiedDealActivities(
  supabase: SupabaseServerClient,
  workspaceId: string,
  template: PlaybookActivity,
  options: { includeCompleted?: boolean } = {}
): Promise<{ data: CopiedDealActivity[]; error?: string }> {
  let query = supabase
    .from('deal_activities')
    .select('id, deal_id, day_offset, order_index, due_date, scheduled_start_at, scheduled_end_at, reminder_at, assigned_to, priority, icon_key, script, action_label')
    .eq('workspace_id', workspaceId)
    .eq('is_custom', false)
    .eq('title', template.title)
    .eq('activity_type', template.activity_type)
    .eq('order_index', template.order_index)

  if (!options.includeCompleted) {
    query = query.is('completed_at', null)
  }

  query = template.icon_key === null ? query.is('icon_key', null) : query.eq('icon_key', template.icon_key)
  query = template.action_label === null ? query.is('action_label', null) : query.eq('action_label', template.action_label)

  const { data, error } = await query
  if (error) return { data: [], error: toUserMessage(error, 'Não foi possível ler as atividades copiadas do modelo.') }
  return { data: (data ?? []).filter((activity) => activity.script === template.script) }
}

async function syncUpdatedPlaybookActivity(
  supabase: SupabaseServerClient,
  workspaceId: string,
  previous: PlaybookActivity,
  next: PlaybookActivity
): Promise<{ count: number; error?: string }> {
  const copied = await findCopiedDealActivities(supabase, workspaceId, previous)
  if (copied.error) return { count: 0, error: copied.error }
  if (copied.data.length === 0) return { count: 0 }

  const dayDelta = next.day_offset - previous.day_offset
  const { timezone } = await getWorkspaceLocaleById(workspaceId)
  let count = 0

  for (const activity of copied.data) {
    const { error } = await supabase
      .from('deal_activities')
      .update({
        title: next.title,
        activity_type: next.activity_type,
        icon_key: next.icon_key,
        script: next.script,
        action_label: next.action_label,
        day_offset: activity.day_offset + dayDelta,
        order_index: next.order_index,
        due_date: shiftInstantByBusinessDays(activity.due_date, dayDelta, timezone),
        scheduled_start_at: shiftInstantByBusinessDays(activity.scheduled_start_at, dayDelta, timezone),
        scheduled_end_at: shiftInstantByBusinessDays(activity.scheduled_end_at, dayDelta, timezone),
        reminder_at: shiftInstantByBusinessDays(activity.reminder_at, dayDelta, timezone),
        // Remarcou: o lembrete novo precisa poder disparar.
        ...(dayDelta !== 0 ? { reminder_sent_at: null } : {}),
      })
      .eq('id', activity.id)
      .eq('workspace_id', workspaceId)

    if (error) return { count, error: toUserMessage(error, 'Não foi possível atualizar as atividades copiadas do modelo.') }
    count += 1
  }

  return { count }
}

async function syncDeletedPlaybookActivity(
  supabase: SupabaseServerClient,
  workspaceId: string,
  template: PlaybookActivity
): Promise<{ count: number; error?: string }> {
  const copied = await findCopiedDealActivities(supabase, workspaceId, template)
  if (copied.error) return { count: 0, error: copied.error }
  const ids = copied.data.map((activity) => activity.id)
  if (ids.length === 0) return { count: 0 }

  const { error } = await supabase
    .from('deal_activities')
    .delete()
    .eq('workspace_id', workspaceId)
    .in('id', ids)

  if (error) return { count: 0, error: toUserMessage(error, 'Não foi possível remover as atividades copiadas do modelo.') }
  return { count: ids.length }
}

async function syncNewPlaybookActivityToCopiedDeals(
  supabase: SupabaseServerClient,
  workspaceId: string,
  newActivity: PlaybookActivity
): Promise<{ count: number; error?: string }> {
  const { data: siblingTemplates, error: siblingError } = await supabase
    .from('playbook_activities')
    .select('*')
    .eq('workspace_id', workspaceId)
    .eq('playbook_id', newActivity.playbook_id)
    .neq('id', newActivity.id)

  if (siblingError) return { count: 0, error: toUserMessage(siblingError, 'Não foi possível ler o modelo.') }
  if (!siblingTemplates || siblingTemplates.length === 0) return { count: 0 }

  const existingNew = await findCopiedDealActivities(supabase, workspaceId, newActivity, { includeCompleted: true })
  if (existingNew.error) return { count: 0, error: existingNew.error }
  const dealsAlreadyWithNewActivity = new Set(existingNew.data.map((activity) => activity.deal_id))

  const matchesByDeal = new Map<string, {
    matchedTemplateIds: Set<string>
    anchor: { activity: CopiedDealActivity; template: PlaybookActivity } | null
  }>()

  for (const template of siblingTemplates) {
    const copied = await findCopiedDealActivities(supabase, workspaceId, template, { includeCompleted: true })
    if (copied.error) return { count: 0, error: copied.error }

    for (const activity of copied.data) {
      const existing = matchesByDeal.get(activity.deal_id) ?? {
        matchedTemplateIds: new Set<string>(),
        anchor: null,
      }

      existing.matchedTemplateIds.add(template.id)
      if (!existing.anchor || activity.day_offset < existing.anchor.activity.day_offset) {
        existing.anchor = { activity, template }
      }

      matchesByDeal.set(activity.deal_id, existing)
    }
  }

  const minimumMatches = siblingTemplates.length <= 1 ? 1 : 2
  const toInsert: InsertDealActivity[] = []
  const { timezone } = await getWorkspaceLocaleById(workspaceId)
  const now = Date.now()

  matchesByDeal.forEach((match, dealId) => {
    if (dealsAlreadyWithNewActivity.has(dealId) || match.matchedTemplateIds.size < minimumMatches || !match.anchor) {
      return
    }

    const offsetShift = match.anchor.activity.day_offset - match.anchor.template.day_offset
    const dayOffset = Math.max(1, newActivity.day_offset + offsetShift)
    const dateIso = buildDateFromAnchor(match.anchor.activity, dayOffset, timezone)

    toInsert.push({
      deal_id: dealId,
      workspace_id: workspaceId,
      title: newActivity.title,
      activity_type: newActivity.activity_type,
      icon_key: newActivity.icon_key,
      script: newActivity.script,
      action_label: newActivity.action_label,
      day_offset: dayOffset,
      order_index: newActivity.order_index,
      due_date: dateIso,
      scheduled_start_at: dateIso,
      reminder_at: (ms(dateIso) ?? 0) > now ? dateIso : null,
      assigned_to: match.anchor.activity.assigned_to,
      priority: match.anchor.activity.priority ?? 'normal',
      is_custom: false,
    })
  })

  if (toInsert.length === 0) return { count: 0 }

  const { error } = await supabase.from('deal_activities').insert(toInsert)
  if (error) return { count: 0, error: toUserMessage(error, 'Não foi possível copiar a atividade nova para os negócios.') }

  return { count: toInsert.length }
}

export async function getPlaybooks(): Promise<(Playbook & { activities: PlaybookActivity[] })[]> {
  // Sem sessão: responde sem redirecionar, para a tela avisar e manter o que foi digitado.
  const guard = await requireMember()
  if (!guard.ok) throw new Error(guard.error)
  const { supabase, workspaceId } = guard.ctx

  const { data: playbooks, error: pbErr } = await supabase
    .from('playbooks')
    .select('*')
    .eq('workspace_id', workspaceId)
    .order('created_at', { ascending: true })

  if (pbErr) {
    console.error('[getPlaybooks]', pbErr.message)
    throw new Error('Não foi possível carregar os modelos de atividades.')
  }

  const { data: activities, error: actErr } = await supabase
    .from('playbook_activities')
    .select('*')
    .eq('workspace_id', workspaceId)
    .order('day_offset', { ascending: true })
    .order('order_index', { ascending: true })

  if (actErr) {
    console.error('[getPlaybooks] atividades:', actErr.message)
    throw new Error('Não foi possível carregar os modelos de atividades.')
  }

  return (playbooks ?? []).map((pb) => ({
    ...pb,
    activities: (activities ?? []).filter((a) => a.playbook_id === pb.id),
  }))
}

// ── Application to Deals ───────────────────────────────────────────────────────

const ApplySchema = z.object({
  deal_id: z.guid({ error: 'Negócio não encontrado.' }),
  playbook_id: z.guid({ error: TEMPLATE_NOT_FOUND }),
  mode: z.enum(['replace', 'append'], { error: 'Escolha entre substituir ou adicionar.' }),
  startDate: z.preprocess(
    emptyToNull,
    z
      .string()
      .refine((v) => isDayKey(v) && addDays(v, 0) === v, 'Data de início inválida.')
      .nullable()
      .optional()
  ),
})

/**
 * Aplica um modelo ao negócio. Tudo é montado e validado antes de gravar.
 * "Substituir": cria as novas e só então apaga as pendentes antigas (se a
 * criação falhar, nada se perde). "Adicionar": recusa reaplicar um modelo que
 * já tem tarefas pendentes no negócio.
 */
export async function applyPlaybookToDeal(input: {
  deal_id: string
  playbook_id: string
  mode: 'replace' | 'append'
  startDate?: string // 'AAAA-MM-DD' no fuso do workspace; padrão = hoje
}): Promise<{ error?: string }> {
  const parsed = ApplySchema.safeParse(input)
  if (!parsed.success) return { error: firstIssue(parsed.error) }
  const { deal_id: dealId, playbook_id: playbookId, mode, startDate } = parsed.data

  const guard = await requireMember()
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId, userId } = guard.ctx

  const { data: deal } = await supabase
    .from('deals')
    .select('id, owner_id')
    .eq('id', dealId)
    .eq('workspace_id', workspaceId)
    .maybeSingle()
  if (!deal) return { error: 'Negócio não encontrado, ou você não tem acesso a ele.' }

  const { data: playbook } = await supabase
    .from('playbooks')
    .select('id, name')
    .eq('id', playbookId)
    .eq('workspace_id', workspaceId)
    .maybeSingle()
  if (!playbook) return { error: TEMPLATE_NOT_FOUND }

  const { data: templates, error: tErr } = await supabase
    .from('playbook_activities')
    .select('*')
    .eq('playbook_id', playbookId)
    .eq('workspace_id', workspaceId)
    .order('day_offset', { ascending: true })
    .order('order_index', { ascending: true })

  if (tErr) return { error: toUserMessage(tErr, 'Não foi possível ler o modelo.') }
  if (!templates || templates.length === 0) return { error: 'Este modelo não tem atividades.' }

  const { data: existing, error: existingError } = await supabase
    .from('deal_activities')
    .select('id, title, activity_type, day_offset, completed_at, is_custom')
    .eq('deal_id', dealId)
    .eq('workspace_id', workspaceId)
  if (existingError) return { error: toUserMessage(existingError, 'Não foi possível ler as atividades do negócio.') }
  const current = existing ?? []
  const pending = current.filter((a) => !a.completed_at)

  let offsetShift = 0
  if (mode === 'append') {
    const repeated = pending.filter(
      (a) => !a.is_custom && templates.some((t) => t.title === a.title && t.activity_type === a.activity_type)
    )
    if (repeated.length > 0) {
      return {
        error: `Este modelo já foi aplicado: o negócio tem ${repeated.length} ${repeated.length === 1 ? 'tarefa pendente' : 'tarefas pendentes'} dele. Use "Substituir atividades atuais" para recriar.`,
      }
    }
    offsetShift = Math.max(0, ...current.map((a) => a.day_offset))
  }

  // Datas no fuso do workspace: "Dia N" em dias úteis, às 09:00, nunca no passado.
  const { timezone } = await getWorkspaceLocaleById(workspaceId)
  const now = new Date()
  const startDay = resolvePlaybookStartDay(startDate ?? todayKey(timezone, now), timezone, now)

  const toInsert: InsertDealActivity[] = templates.map((t) => {
    const dayOffset = t.day_offset + offsetShift
    const { at, reminderAt } = computePlaybookSchedule(startDay, dayOffset, timezone, now)
    return {
      deal_id: dealId,
      workspace_id: workspaceId,
      title: t.title,
      activity_type: t.activity_type,
      icon_key: t.icon_key,
      script: t.script,
      action_label: t.action_label,
      day_offset: dayOffset,
      order_index: t.order_index,
      due_date: at,
      scheduled_start_at: at,
      reminder_at: reminderAt,
      assigned_to: deal.owner_id,
      priority: 'normal',
      is_custom: false,
    }
  })

  const { data: inserted, error: iErr } = await supabase.from('deal_activities').insert(toInsert).select('id')
  if (iErr) return { error: toUserMessage(iErr, 'Não foi possível aplicar o modelo.') }

  if (mode === 'replace' && pending.length > 0) {
    const { error: dErr } = await supabase
      .from('deal_activities')
      .delete()
      .eq('workspace_id', workspaceId)
      .in('id', pending.map((a) => a.id))
    if (dErr) {
      // Desfaz: volta ao estado anterior (sem as novas).
      const newIds = (inserted ?? []).map((a) => a.id)
      if (newIds.length > 0) await supabase.from('deal_activities').delete().in('id', newIds)
      return { error: toUserMessage(dErr, 'Não foi possível substituir as atividades atuais.') }
    }
  }

  await recordDealHistory(supabase, {
    dealId,
    workspaceId,
    eventType: 'playbook_applied',
    details: `Modelo "${playbook.name}" aplicado (${toInsert.length} ${toInsert.length === 1 ? 'atividade' : 'atividades'}${mode === 'replace' && pending.length > 0 ? `, ${pending.length} pendentes substituídas` : ''}).`,
    userId,
  })

  return {}
}

// ── Default Seeding ──────────────────────────────────────────────────────────

const SEED_TEMPLATES = [
  {
    name: 'Cadência SDR Inbound - 6 dias',
    description: 'Sequência multicanal para leads que demonstraram interesse, baixaram material, preencheram formulário ou levantaram a mão.',
    activities: [
      // Dia 1
      {
        title: 'Tentativa de contato 1', activity_type: 'call', day_offset: 1, order_index: 0,
        action_label: 'Ligar',
        script: 'Olá, [NOME DO LEAD], tudo bem? Vi que você demonstrou interesse em [PRODUTO/SERVIÇO] e queria entender melhor o que você está buscando. Hoje o principal desafio é [DOR DO LEAD] ou existe outro ponto mais urgente?',
      },
      {
        title: 'Abordagem inicial', activity_type: 'whatsapp', day_offset: 1, order_index: 1,
        action_label: 'Enviar WhatsApp',
        script: 'Oi, [NOME DO LEAD], tudo bem? Aqui é [NOME DO VENDEDOR]. Vi seu interesse em [PRODUTO/SERVIÇO] e queria entender rapidinho seu cenário para ver se consigo te ajudar. Faz sentido conversarmos por aqui?',
      },
      {
        title: 'E-mail de apresentação', activity_type: 'email', day_offset: 1, order_index: 2,
        action_label: 'Enviar E-mail',
        script: 'Assunto: Sobre seu interesse em [PRODUTO/SERVIÇO]\n\nOlá, [NOME DO LEAD], tudo bem?\n\nVi que você demonstrou interesse em [PRODUTO/SERVIÇO]. Quero entender melhor seu momento e ver se conseguimos ajudar com [BENEFÍCIO PRINCIPAL].\n\nVocê tem disponibilidade para uma conversa rápida esta semana?',
      },
      // Dia 2
      {
        title: 'Tentativa de contato 2', activity_type: 'call', day_offset: 2, order_index: 0,
        action_label: 'Ligar',
        script: 'Olá, [NOME DO LEAD]. Estou tentando falar com você para entender melhor seu interesse em [PRODUTO/SERVIÇO]. É rápido, só quero confirmar se faz sentido avançarmos.',
      },
      {
        title: 'Mensagem de contexto e dor', activity_type: 'whatsapp', day_offset: 2, order_index: 1,
        action_label: 'Enviar WhatsApp',
        script: 'Oi, [NOME DO LEAD]. Muitas empresas procuram a gente quando estão enfrentando [DOR 1], [DOR 2] ou [DOR 3]. Algum desses pontos faz sentido para você hoje?',
      },
      // Dia 3
      {
        title: 'Tentativa de contato 3', activity_type: 'call', day_offset: 3, order_index: 0,
        action_label: 'Ligar',
        script: 'Olá, [NOME DO LEAD]. Passando só para tentar contato novamente. Quero entender se [PRODUTO/SERVIÇO] ainda é prioridade para você neste momento.',
      },
      {
        title: 'WhatsApp vácuo', activity_type: 'whatsapp', day_offset: 3, order_index: 1,
        action_label: 'Enviar WhatsApp',
        script: '[NOME DO LEAD], imagino que sua rotina esteja corrida. Só queria confirmar: ainda faz sentido falarmos sobre [PRODUTO/SERVIÇO] ou prefere que eu retome em outro momento?',
      },
      {
        title: 'Pesquisar contexto do lead', activity_type: 'task', day_offset: 3, order_index: 2,
        action_label: 'Concluir Tarefa',
        script: 'Verificar empresa, segmento, cargo, origem do lead, possíveis dores e histórico antes da próxima tentativa.',
      },
      // Dia 4
      {
        title: 'Tentativa de contato 4', activity_type: 'call', day_offset: 4, order_index: 0,
        action_label: 'Ligar',
        script: 'Olá, [NOME DO LEAD]. Queria te mostrar rapidamente como outras empresas estão resolvendo [DOR PRINCIPAL]. Podemos falar por alguns minutos?',
      },
      {
        title: 'Enviar prova social', activity_type: 'email', day_offset: 4, order_index: 1,
        action_label: 'Enviar E-mail',
        script: 'Assunto: Exemplo prático sobre [DOR PRINCIPAL]\n\nOlá, [NOME DO LEAD].\n\nSeparei um exemplo que pode fazer sentido para o seu cenário. Empresas parecidas com a sua usam [PRODUTO/SERVIÇO] para [RESULTADO ESPERADO].\n\nSe fizer sentido, posso te mostrar em uma conversa rápida.',
      },
      // Dia 5
      {
        title: 'Tentativa de contato 5', activity_type: 'call', day_offset: 5, order_index: 0,
        action_label: 'Ligar',
        script: 'Olá, [NOME DO LEAD]. Estou fazendo uma última tentativa antes de encerrar meu contato por agora. Ainda faz sentido conversarmos?',
      },
      {
        title: 'Pergunta direta de prioridade', activity_type: 'whatsapp', day_offset: 5, order_index: 1,
        action_label: 'Enviar WhatsApp',
        script: '[NOME DO LEAD], para eu não te incomodar: resolver [DOR PRINCIPAL] ainda é prioridade para você ou posso encerrar meu contato por enquanto?',
      },
      // Dia 6
      {
        title: 'WhatsApp encerramento', activity_type: 'whatsapp', day_offset: 6, order_index: 0,
        action_label: 'Enviar WhatsApp',
        script: 'Oi, [NOME DO LEAD]. Como não consegui falar com você, vou encerrar meu contato por agora. Se [DOR PRINCIPAL] voltar a ser prioridade, fico à disposição por aqui.',
      },
      {
        title: 'E-mail encerramento', activity_type: 'email', day_offset: 6, order_index: 1,
        action_label: 'Enviar E-mail',
        script: 'Assunto: Encerrando meu contato por enquanto\n\nOlá, [NOME DO LEAD].\n\nTentei falar com você algumas vezes, mas imagino que agora não seja o melhor momento.\n\nVou encerrar meu contato por enquanto. Quando fizer sentido retomar sobre [PRODUTO/SERVIÇO], fico à disposição.',
      },
    ]
  },
  {
    name: 'Follow-up Comercial / Proposta - 6 dias',
    description: 'Sequência para leads que já conversaram, receberam proposta ou precisam avançar para decisão.',
    activities: [
      // Dia 1
      {
        title: 'Confirmar recebimento da proposta', activity_type: 'whatsapp', day_offset: 1, order_index: 0,
        action_label: 'Enviar WhatsApp',
        script: 'Oi, [NOME DO LEAD]. Conseguiu ver a proposta que te enviei? Queria confirmar se ficou alguma dúvida sobre valores, escopo ou próximos passos.',
      },
      {
        title: 'Registrar pontos da reunião', activity_type: 'task', day_offset: 1, order_index: 1,
        action_label: 'Concluir Tarefa',
        script: 'Revisar anotações da reunião, principais dores, objeções, prazo de decisão e envolvidos na compra.',
      },
      // Dia 2
      {
        title: 'Follow-up de dúvidas', activity_type: 'call', day_offset: 2, order_index: 0,
        action_label: 'Ligar',
        script: 'Olá, [NOME DO LEAD]. Queria entender se a proposta fez sentido e se existe algum ponto que precisamos ajustar para avançar.',
      },
      {
        title: 'Resumo de valor', activity_type: 'email', day_offset: 2, order_index: 1,
        action_label: 'Enviar E-mail',
        script: 'Assunto: Resumo dos próximos passos\n\nOlá, [NOME DO LEAD].\n\nReforçando os principais pontos que conversamos:\n- Dor principal: [DOR PRINCIPAL]\n- Objetivo: [OBJETIVO DO LEAD]\n- Solução proposta: [SOLUÇÃO]\n- Próximo passo: [PRÓXIMO PASSO]\n\nFico à disposição para ajustar qualquer ponto.',
      },
      // Dia 3
      {
        title: 'Quebra de objeção', activity_type: 'whatsapp', day_offset: 3, order_index: 0,
        action_label: 'Enviar WhatsApp',
        script: '[NOME DO LEAD], pensando no que conversamos, ficou alguma objeção em relação a preço, prazo, prioridade ou aprovação interna?',
      },
      {
        title: 'Mapear decisores', activity_type: 'task', day_offset: 3, order_index: 1,
        action_label: 'Concluir Tarefa',
        script: 'Confirmar quem participa da decisão, quem aprova orçamento e qual o prazo real para fechamento.',
      },
      // Dia 4
      {
        title: 'Alinhamento com decisor', activity_type: 'call', day_offset: 4, order_index: 0,
        action_label: 'Ligar',
        script: 'Olá, [NOME DO LEAD]. Para facilitar a decisão, faz sentido envolver [DECISOR] em uma conversa rápida para alinharmos dúvidas finais?',
      },
      {
        title: 'Enviar material de apoio', activity_type: 'email', day_offset: 4, order_index: 1,
        action_label: 'Enviar E-mail',
        script: 'Assunto: Material complementar para decisão\n\nOlá, [NOME DO LEAD].\n\nEnvio este material para ajudar na avaliação interna. Ele reforça os principais benefícios, diferenciais e resultados esperados com [PRODUTO/SERVIÇO].',
      },
      // Dia 5
      {
        title: 'Prazo de decisão', activity_type: 'whatsapp', day_offset: 5, order_index: 0,
        action_label: 'Enviar WhatsApp',
        script: '[NOME DO LEAD], você acredita que conseguimos ter uma definição até [DATA]? Se precisar, posso te ajudar com algum ponto para facilitar a aprovação.',
      },
      {
        title: 'Tentativa de fechamento', activity_type: 'call', day_offset: 5, order_index: 1,
        action_label: 'Ligar',
        script: 'Olá, [NOME DO LEAD]. Queria entender se já temos caminho para avançar ou se ainda existe algum bloqueio que preciso ajudar a resolver.',
      },
      // Dia 6
      {
        title: 'Encerramento com porta aberta', activity_type: 'whatsapp', day_offset: 6, order_index: 0,
        action_label: 'Enviar WhatsApp',
        script: '[NOME DO LEAD], como não tivemos avanço, vou deixar essa negociação em pausa por enquanto. Se fizer sentido retomar, posso te ajudar por aqui.',
      },
      {
        title: 'Registrar motivo e próximo contato', activity_type: 'task', day_offset: 6, order_index: 1,
        action_label: 'Concluir Tarefa',
        script: 'Registrar motivo da pausa/perda, objeções principais, data de retomada e próximos passos recomendados.',
      },
    ]
  }
] as const

/**
 * Cria os modelos padrão quando o workspace não tem nenhum. Sem trava no
 * banco, duas chamadas ao mesmo tempo poderiam criar cópias: depois de gravar,
 * confere e remove a cópia mais nova de cada nome.
 */
export async function seedPlaybooksIfEmpty(): Promise<{ error?: string; seeded: boolean }> {
  const guard = await requireMember()
  if (!guard.ok) return { error: guard.error, seeded: false }
  const { supabase, workspaceId } = guard.ctx

  const { data: existing, error: existingError } = await supabase
    .from('playbooks')
    .select('id')
    .eq('workspace_id', workspaceId)
    .limit(1)

  if (existingError) return { error: toUserMessage(existingError, 'Não foi possível ler os modelos.'), seeded: false }
  if (existing && existing.length > 0) return { seeded: false }

  for (const t of SEED_TEMPLATES) {
    const { data: pb, error: pbErr } = await supabase
      .from('playbooks')
      .insert({ workspace_id: workspaceId, name: t.name, description: t.description })
      .select('id, created_at')
      .single()

    // O banco tem índice único por nome: se outra chamada simultânea já criou
    // este modelo, ela cuida dos demais. Quem chamou só precisa reler a lista.
    if (pbErr?.code === '23505') return { seeded: true }
    if (pbErr || !pb) return { error: toUserMessage(pbErr, 'Não foi possível criar os modelos padrão.'), seeded: false }

    const acts = t.activities.map((a) => ({
      ...a,
      playbook_id: pb.id,
      workspace_id: workspaceId,
    }))

    const { error: actErr } = await supabase.from('playbook_activities').insert(acts)
    if (actErr) {
      // Não deixa um modelo vazio para trás.
      await supabase.from('playbooks').delete().eq('id', pb.id)
      return { error: toUserMessage(actErr, 'Não foi possível criar os modelos padrão.'), seeded: false }
    }

    // Outra chamada simultânea criou o mesmo modelo? Fica só o mais antigo.
    const { data: same } = await supabase
      .from('playbooks')
      .select('id, created_at')
      .eq('workspace_id', workspaceId)
      .eq('name', t.name)
      .order('created_at', { ascending: true })
      .order('id')
    if (same && same.length > 1 && same[0].id !== pb.id) {
      await supabase.from('playbooks').delete().eq('id', pb.id)
    }
  }

  return { seeded: true }
}

const PlaybookSchema = z.object({
  name: z.string({ error: 'Dê um nome ao modelo.' }).trim().min(1, 'Dê um nome ao modelo.').max(120, 'O nome pode ter no máximo 120 caracteres.'),
  description: optionalText(1000, 'Descrição'),
})

export async function createPlaybook(input: {
  name: string
  description?: string
}): Promise<{ data?: Playbook; error?: string }> {
  const parsed = PlaybookSchema.safeParse(input)
  if (!parsed.success) return { error: firstIssue(parsed.error) }

  const guard = await requireMember()
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId } = guard.ctx

  const { data, error } = await supabase
    .from('playbooks')
    .insert({
      workspace_id: workspaceId,
      name: parsed.data.name,
      description: parsed.data.description ?? null,
    })
    .select()
    .single()

  if (error || !data) return { error: toUserMessage(error, 'Não foi possível criar o modelo.') }
  return { data }
}

export async function deletePlaybook(playbookId: string): Promise<{ error?: string }> {
  const guard = await requireMember()
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId } = guard.ctx
  if (!z.guid().safeParse(playbookId).success) return { error: TEMPLATE_NOT_FOUND }

  const { data, error } = await supabase
    .from('playbooks')
    .delete()
    .eq('id', playbookId)
    .eq('workspace_id', workspaceId)
    .select('id')

  if (error) return { error: toUserMessage(error, 'Não foi possível excluir o modelo.') }
  if (!data || data.length === 0) return { error: TEMPLATE_NOT_FOUND }
  return {}
}

// ── Playbook Activity CRUD ────────────────────────────────────────────────────

export async function addPlaybookActivity(input: {
  playbook_id: string
  title: string
  activity_type: PlaybookActivity['activity_type']
  day_offset: number
  order_index: number
  script?: string
  action_label?: string
  icon_key?: string
}): Promise<{ data?: PlaybookActivity; syncedDeals?: number; syncError?: string; error?: string }> {
  const parsed = TemplateActivitySchema.extend({ playbook_id: z.guid({ error: TEMPLATE_NOT_FOUND }) }).safeParse(input)
  if (!parsed.success) return { error: firstIssue(parsed.error) }
  const data = parsed.data

  const guard = await requireMember()
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId } = guard.ctx

  const { data: pb } = await supabase
    .from('playbooks')
    .select('id')
    .eq('id', data.playbook_id)
    .eq('workspace_id', workspaceId)
    .maybeSingle()
  if (!pb) return { error: TEMPLATE_NOT_FOUND }

  const { data: created, error } = await supabase
    .from('playbook_activities')
    .insert({
      playbook_id: data.playbook_id,
      workspace_id: workspaceId,
      title: data.title,
      activity_type: data.activity_type,
      day_offset: data.day_offset,
      order_index: data.order_index,
      script: data.script ?? null,
      action_label: data.action_label ?? null,
      icon_key: data.icon_key ?? null,
    })
    .select()
    .single()

  if (error || !created) return { error: toUserMessage(error, 'Não foi possível criar a atividade do modelo.') }
  const sync = await syncNewPlaybookActivityToCopiedDeals(supabase, workspaceId, created)
  if (sync.error) console.error('[addPlaybookActivity] sincronização:', sync.error)
  return { data: created, syncedDeals: sync.count, syncError: sync.error }
}

export async function updatePlaybookActivity(
  activityId: string,
  input: {
    title?: string
    activity_type?: PlaybookActivity['activity_type']
    day_offset?: number
    order_index?: number
    script?: string | null
    action_label?: string | null
    icon_key?: string | null
  }
): Promise<{ data?: PlaybookActivity; syncedActivities?: number; syncError?: string; error?: string }> {
  // Só os campos do modelo: workspace_id, playbook_id etc. enviados são descartados.
  const parsed = TemplateActivitySchema.partial().safeParse(input)
  if (!parsed.success) return { error: firstIssue(parsed.error) }

  const guard = await requireMember()
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId } = guard.ctx
  if (!z.guid().safeParse(activityId).success) return { error: TEMPLATE_ACTIVITY_NOT_FOUND }

  const { data: previous, error: previousError } = await supabase
    .from('playbook_activities')
    .select('*')
    .eq('id', activityId)
    .eq('workspace_id', workspaceId)
    .maybeSingle()

  if (previousError) return { error: toUserMessage(previousError, 'Não foi possível salvar a atividade do modelo.') }
  if (!previous) return { error: TEMPLATE_ACTIVITY_NOT_FOUND }

  const patch: Database['public']['Tables']['playbook_activities']['Update'] = {}
  for (const key of Object.keys(parsed.data) as (keyof typeof parsed.data)[]) {
    const value = parsed.data[key]
    if (value !== undefined) Object.assign(patch, { [key]: value })
  }
  if (Object.keys(patch).length === 0) return { data: previous, syncedActivities: 0 }

  const { data, error } = await supabase
    .from('playbook_activities')
    .update(patch)
    .eq('id', activityId)
    .eq('workspace_id', workspaceId)
    .select()
    .maybeSingle()

  if (error) return { error: toUserMessage(error, 'Não foi possível salvar a atividade do modelo.') }
  if (!data) return { error: TEMPLATE_ACTIVITY_NOT_FOUND }
  const sync = await syncUpdatedPlaybookActivity(supabase, workspaceId, previous, data)
  if (sync.error) console.error('[updatePlaybookActivity] sincronização:', sync.error)
  return { data, syncedActivities: sync.count, syncError: sync.error }
}

export async function deletePlaybookActivity(activityId: string): Promise<{ syncedActivities?: number; syncError?: string; error?: string }> {
  const guard = await requireMember()
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId } = guard.ctx
  if (!z.guid().safeParse(activityId).success) return { error: TEMPLATE_ACTIVITY_NOT_FOUND }

  const { data: template, error: templateError } = await supabase
    .from('playbook_activities')
    .select('*')
    .eq('id', activityId)
    .eq('workspace_id', workspaceId)
    .maybeSingle()

  if (templateError) return { error: toUserMessage(templateError, 'Não foi possível excluir a atividade do modelo.') }
  if (!template) return { error: TEMPLATE_ACTIVITY_NOT_FOUND }

  // Apaga o modelo primeiro: se falhar, as cópias nos negócios continuam intactas.
  const { data: deleted, error } = await supabase
    .from('playbook_activities')
    .delete()
    .eq('id', activityId)
    .eq('workspace_id', workspaceId)
    .select('id')

  if (error) return { error: toUserMessage(error, 'Não foi possível excluir a atividade do modelo.') }
  if (!deleted || deleted.length === 0) return { error: TEMPLATE_ACTIVITY_NOT_FOUND }

  const sync = await syncDeletedPlaybookActivity(supabase, workspaceId, template)
  if (sync.error) console.error('[deletePlaybookActivity] sincronização:', sync.error)
  return { syncedActivities: sync.count, syncError: sync.error }
}
