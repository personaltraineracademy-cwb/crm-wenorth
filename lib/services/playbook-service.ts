import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/supabase'
import { getWorkspaceLocaleById } from '@/lib/supabase/workspace-locale'
import { toUserMessage } from '@/lib/utils/errors'
import {
  addDays,
  getZonedParts,
  todayKey,
  toDayKey,
  toTimeKey,
  weekdayOf,
  zonedTimeToUtc,
} from '@/lib/utils/locale'
import { recordDealHistory } from './history-service'

type Client = SupabaseClient<Database>

// ─── Agenda das atividades geradas por modelo ────────────────────────────────
//
// Regra única para o playbook da etapa e para os modelos aplicados à mão:
//   • "Dia N" conta dias ÚTEIS (segunda a sexta) a partir do dia de início.
//   • Cada atividade fica às 09:00 no fuso do workspace.
//   • Se o início é hoje e as 09:00 já passaram, a atividade de hoje vai para a
//     próxima hora cheia; depois das 18:00 a cadência começa no próximo dia útil.
//   • O lembrete fica no horário da atividade, só quando ele está no futuro
//     (início escolhido no passado não dispara lembrete atrasado).

export const PLAYBOOK_DEFAULT_TIME = '09:00'
const LAST_START_HOUR = 18

export function isBusinessDay(dayKey: string): boolean {
  const weekday = weekdayOf(dayKey)
  return weekday !== 0 && weekday !== 6
}

/** O próprio dia, se for útil; senão o próximo dia útil. */
export function nextBusinessDay(dayKey: string): string {
  let day = dayKey
  while (!isBusinessDay(day)) day = addDays(day, 1)
  return day
}

/** Anda `amount` dias úteis (negativo volta). O ponto de partida é ajustado para dia útil. */
export function shiftBusinessDays(dayKey: string, amount: number): string {
  let day = nextBusinessDay(dayKey)
  const step = amount < 0 ? -1 : 1
  for (let moved = 0; moved < Math.abs(amount); moved++) {
    day = addDays(day, step)
    while (!isBusinessDay(day)) day = addDays(day, step)
  }
  return day
}

/** Dia que conta como "Dia 1" da cadência. */
export function resolvePlaybookStartDay(startDayKey: string, timeZone: string, now: Date = new Date()): string {
  let start = nextBusinessDay(startDayKey)
  const today = todayKey(timeZone, now)
  if (start === today && getZonedParts(now, timeZone).hour >= LAST_START_HOUR) {
    start = nextBusinessDay(addDays(today, 1))
  }
  return start
}

/** Instante da atividade do "Dia N" e o lembrete correspondente. */
export function computePlaybookSchedule(
  startDay: string,
  dayOffset: number,
  timeZone: string,
  now: Date = new Date()
): { at: string; reminderAt: string | null } {
  const day = shiftBusinessDays(startDay, Math.max(1, Math.trunc(dayOffset)) - 1)
  let at = zonedTimeToUtc(day, PLAYBOOK_DEFAULT_TIME, timeZone)

  if (at.getTime() <= now.getTime() && day === todayKey(timeZone, now)) {
    const nextHour = Math.ceil((now.getTime() + 60_000) / 3_600_000) * 3_600_000
    at = new Date(nextHour)
  }

  const iso = at.toISOString()
  return { at: iso, reminderAt: at.getTime() > now.getTime() ? iso : null }
}

/** Desloca um instante em `amount` dias úteis mantendo a hora de parede no fuso. */
export function shiftInstantByBusinessDays(iso: string | null, amount: number, timeZone: string): string | null {
  if (!iso || amount === 0) return iso
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  const day = shiftBusinessDays(toDayKey(date, timeZone), amount)
  return zonedTimeToUtc(day, toTimeKey(date, timeZone), timeZone).toISOString()
}

// ─── Playbook da etapa ───────────────────────────────────────────────────────

/**
 * Idempotent: creates deal_activities from pipeline stage templates.
 * Skips templates already instantiated for this deal (checked via source_template_id).
 * Accepts a pre-created Supabase client so it can be called from both
 * Server Actions (cookie client) and API routes (service client).
 */
export async function instantiateStagePlaybookForDeal(
  dealId: string,
  stageId: string,
  workspaceId: string,
  supabase: Client,
  stageEnteredAt: Date = new Date()
): Promise<{ error?: string }> {
  // O negócio precisa existir, ser deste workspace e estar no funil da etapa.
  const { data: deal, error: dealError } = await supabase
    .from('deals')
    .select('id, owner_id, pipeline_id')
    .eq('id', dealId)
    .eq('workspace_id', workspaceId)
    .maybeSingle()

  if (dealError) return { error: toUserMessage(dealError, 'Não foi possível gerar as atividades da etapa.') }
  if (!deal) return { error: 'Negócio não encontrado ou sem acesso.' }

  const { data: stage, error: stageError } = await supabase
    .from('pipeline_stages')
    .select('id, name, pipeline_id')
    .eq('id', stageId)
    .eq('pipeline_id', deal.pipeline_id)
    .maybeSingle()

  if (stageError) return { error: toUserMessage(stageError, 'Não foi possível gerar as atividades da etapa.') }
  if (!stage) return { error: 'A etapa não pertence ao funil deste negócio.' }

  const { data: templates, error: tErr } = await supabase
    .from('pipeline_stage_activities')
    .select('*')
    .eq('stage_id', stageId)
    .eq('workspace_id', workspaceId)
    .eq('is_active', true)
    .order('day_offset', { ascending: true })
    .order('order_index', { ascending: true })

  if (tErr) return { error: toUserMessage(tErr, 'Não foi possível ler o playbook da etapa.') }
  if (!templates || templates.length === 0) return {}

  const { data: existing, error: existingError } = await supabase
    .from('deal_activities')
    .select('source_template_id')
    .eq('deal_id', dealId)
    .eq('workspace_id', workspaceId)
    .in('source_template_id', templates.map((t) => t.id))

  if (existingError) return { error: toUserMessage(existingError, 'Não foi possível ler as atividades do negócio.') }

  const alreadyInstantiated = new Set((existing ?? []).map((a) => a.source_template_id))
  const pending = templates.filter((t) => !alreadyInstantiated.has(t.id))
  if (pending.length === 0) return {}

  const { timezone } = await getWorkspaceLocaleById(workspaceId)
  const now = new Date()
  const startDay = resolvePlaybookStartDay(toDayKey(stageEnteredAt, timezone), timezone, now)

  const toInsert = pending.map((t) => {
    const { at, reminderAt } = computePlaybookSchedule(startDay, t.day_offset, timezone, now)
    return {
      deal_id: dealId,
      workspace_id: workspaceId,
      title: t.title,
      activity_type: t.activity_type,
      icon_key: t.icon_key,
      script: t.script,
      action_label: t.action_label,
      day_offset: t.day_offset,
      order_index: t.order_index,
      due_date: at,
      scheduled_start_at: at,
      reminder_at: reminderAt,
      assigned_to: deal.owner_id,
      priority: 'normal',
      is_custom: false,
      source_template_id: t.id,
    }
  })

  const { error: iErr } = await supabase.from('deal_activities').insert(toInsert)
  if (iErr) return { error: toUserMessage(iErr, 'Não foi possível gerar as atividades da etapa.') }

  const { data: authData } = await supabase.auth.getUser().catch(() => ({ data: { user: null } }))
  await recordDealHistory(supabase, {
    dealId,
    workspaceId,
    eventType: 'playbook_applied',
    details: `Playbook da etapa "${stage.name}" aplicado (${toInsert.length} ${toInsert.length === 1 ? 'atividade gerada' : 'atividades geradas'}).`,
    userId: authData?.user?.id ?? null,
  })

  return {}
}
