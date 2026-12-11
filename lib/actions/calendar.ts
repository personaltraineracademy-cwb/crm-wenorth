'use server'

import { z } from 'zod'
import { requireMember } from '@/lib/auth/guards'
import { fetchAllRows, fetchByIds } from '@/lib/supabase/fetch-all'
import { getWorkspaceLocaleById } from '@/lib/supabase/workspace-locale'
import { dayRangeToUtc, diffInDays, isDayKey } from '@/lib/utils/locale'
import { toUserMessage } from '@/lib/utils/errors'

export interface CalendarActivity {
  id: string
  title: string
  activity_type: string
  /** Instante (timestamptz) do início agendado. */
  scheduled_start_at: string | null
  /** Instante (timestamptz) do prazo. Sem `scheduled_start_at`, a atividade é "só com prazo". */
  due_date: string | null
  completed_at: string | null
  assigned_to: string | null
  reminder_at: string | null
  notes: string | null
  script: string | null
  priority: string
  deal_id: string
  deal_title: string | null
  lead_name: string | null
  lead_id: string | null
  assignee_name: string | null
}

/**
 * Filtro de responsável:
 *  - ausente → só as atividades do usuário logado;
 *  - 'all'   → todas as que o banco deixa o usuário ver (Membro: só as dos negócios dele);
 *  - 'none'  → sem responsável;
 *  - uuid    → de um membro específico.
 */
export interface CalendarFilters {
  /** Primeiro dia do período, 'AAAA-MM-DD', no fuso do workspace. */
  from: string
  /** Último dia do período (incluído), 'AAAA-MM-DD', no fuso do workspace. */
  to: string
  assignee?: string
}

export type CalendarActivitiesResult = {
  data?: CalendarActivity[]
  error?: string
  /** true quando o período tinha mais atividades do que o limite de leitura. */
  truncated?: boolean
}

/** Mais que isso numa visão de calendário não é utilizável; avisamos na tela. */
const MAX_CALENDAR_ROWS = 5000
/** O calendário pede no máximo um mês (com folga para a grade do mês). */
const MAX_RANGE_DAYS = 62

const filtersSchema = z.object({
  from: z.string().refine(isDayKey, 'Data inicial inválida.'),
  to: z.string().refine(isDayKey, 'Data final inválida.'),
  assignee: z
    .union([z.literal('all'), z.literal('none'), z.string().uuid()])
    .optional(),
})

type ActivityRow = Omit<CalendarActivity, 'deal_title' | 'lead_name' | 'lead_id' | 'assignee_name'>

export async function getCalendarActivities(filters: CalendarFilters): Promise<CalendarActivitiesResult> {
  const parsed = filtersSchema.safeParse(filters)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Período inválido.' }
  const { from, to, assignee } = parsed.data

  const span = diffInDays(from, to)
  if (span < 0) return { error: 'A data final vem antes da inicial.' }
  if (span > MAX_RANGE_DAYS) return { error: 'Período longo demais para o calendário.' }

  const guard = await requireMember()
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId, userId } = guard.ctx

  // O dia do calendário é o dia no fuso do workspace, não o dia em UTC.
  const { timezone } = await getWorkspaceLocaleById(workspaceId)
  const { gte, lt } = dayRangeToUtc(from, to, timezone)

  // Atividade agendada cai no dia do início; atividade só com prazo cai no dia do prazo.
  const periodFilter =
    `and(scheduled_start_at.gte."${gte}",scheduled_start_at.lt."${lt}"),` +
    `and(scheduled_start_at.is.null,due_date.gte."${gte}",due_date.lt."${lt}")`

  const rowsRes = await fetchAllRows<ActivityRow>(
    (rangeFrom, rangeTo) => {
      let query = supabase
        .from('deal_activities')
        .select(
          'id, title, activity_type, scheduled_start_at, due_date, completed_at, assigned_to, reminder_at, notes, script, priority, deal_id'
        )
        .eq('workspace_id', workspaceId)
        .or(periodFilter)

      if (assignee === undefined) query = query.eq('assigned_to', userId)
      else if (assignee === 'none') query = query.is('assigned_to', null)
      else if (assignee !== 'all') query = query.eq('assigned_to', assignee)

      return query
        .order('scheduled_start_at', { ascending: true, nullsFirst: false })
        .order('due_date', { ascending: true, nullsFirst: false })
        .order('id', { ascending: true })
        .range(rangeFrom, rangeTo)
    },
    { maxRows: MAX_CALENDAR_ROWS }
  )

  if (rowsRes.error) {
    console.error('[getCalendarActivities] activities:', rowsRes.error)
    return { error: 'Não foi possível carregar as atividades do calendário.' }
  }

  const rows = rowsRes.data
  if (rows.length === 0) return { data: [], truncated: false }

  const dealIds = rows.map((r) => r.deal_id)
  const assigneeIds = rows.map((r) => r.assigned_to).filter((id): id is string => Boolean(id))

  const [dealsRes, profilesRes] = await Promise.all([
    fetchByIds<{ id: string; title: string; lead_id: string | null }>(dealIds, (ids, f, t) =>
      supabase.from('deals').select('id, title, lead_id').in('id', ids).order('id').range(f, t)
    ),
    fetchByIds<{ id: string; full_name: string | null }>(assigneeIds, (ids, f, t) =>
      supabase.from('profiles').select('id, full_name').in('id', ids).order('id').range(f, t)
    ),
  ])

  if (dealsRes.error || profilesRes.error) {
    console.error('[getCalendarActivities] lookups:', dealsRes.error ?? profilesRes.error)
    return { error: 'Não foi possível carregar os negócios das atividades.' }
  }

  const dealMap = new Map(dealsRes.data.map((d) => [d.id, d]))
  const leadIds = dealsRes.data.map((d) => d.lead_id).filter((id): id is string => Boolean(id))

  const leadsRes = await fetchByIds<{ id: string; name: string }>(leadIds, (ids, f, t) =>
    supabase.from('leads').select('id, name').in('id', ids).order('id').range(f, t)
  )
  if (leadsRes.error) {
    console.error('[getCalendarActivities] leads:', leadsRes.error)
    return { error: 'Não foi possível carregar os leads das atividades.' }
  }

  const leadMap = new Map(leadsRes.data.map((l) => [l.id, l.name]))
  const profileMap = new Map(profilesRes.data.map((p) => [p.id, p.full_name]))

  return {
    truncated: rowsRes.truncated,
    data: rows.map((row) => {
      const deal = dealMap.get(row.deal_id)
      return {
        ...row,
        deal_title: deal?.title ?? null,
        lead_id: deal?.lead_id ?? null,
        lead_name: deal?.lead_id ? leadMap.get(deal.lead_id) ?? null : null,
        assignee_name: row.assigned_to ? profileMap.get(row.assigned_to) ?? null : null,
      }
    }),
  }
}

export async function getCalendarMembers(): Promise<
  { data?: { id: string; name: string }[]; error?: string }
> {
  const guard = await requireMember()
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId } = guard.ctx

  const { data, error } = await supabase
    .from('workspace_members')
    .select('user_id')
    .eq('workspace_id', workspaceId)

  if (error) return { error: toUserMessage(error, 'Não foi possível carregar os membros.') }

  const userIds = (data ?? []).map((m) => m.user_id)
  if (userIds.length === 0) return { data: [] }

  const profilesRes = await fetchByIds<{ id: string; full_name: string | null }>(userIds, (ids, f, t) =>
    supabase.from('profiles').select('id, full_name').in('id', ids).order('id').range(f, t)
  )
  if (profilesRes.error) return { error: 'Não foi possível carregar os membros.' }

  const byId = new Map(profilesRes.data.map((p) => [p.id, p.full_name]))
  return {
    data: userIds
      .map((id) => ({ id, name: byId.get(id)?.trim() || 'Sem nome' }))
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
  }
}
