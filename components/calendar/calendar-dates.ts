/**
 * Contas de dia/semana/mês do calendário.
 *
 * Tudo trabalha com dias 'AAAA-MM-DD' (dayKey) no fuso do workspace, por cima de
 * lib/utils/locale. Nada aqui depende do fuso da máquina: o servidor (UTC) e o
 * navegador (Brasil) chegam ao mesmo resultado.
 */
import {
  addDays,
  addMonths,
  endOfMonth,
  startOfMonth,
  startOfWeek,
  toDayKey,
  weekdayOf,
} from '@/lib/utils/locale'

export type CalendarViewMode = 'today' | 'week' | 'month' | 'list'

/** A semana do calendário começa na segunda-feira. */
export const WEEK_STARTS_ON = 1

/** Primeiro e último dia (incluídos) que a visão mostra para o dia escolhido. */
export function periodFor(view: CalendarViewMode, day: string): { from: string; to: string } {
  if (view === 'today') return { from: day, to: day }
  if (view === 'week') {
    const from = startOfWeek(day, WEEK_STARTS_ON)
    return { from, to: addDays(from, 6) }
  }
  return { from: startOfMonth(day), to: endOfMonth(day) }
}

/** Dia escolhido depois de "anterior" (-1) ou "próximo" (+1) na visão. */
export function navigate(view: CalendarViewMode, day: string, delta: number): string {
  if (view === 'today') return addDays(day, delta)
  if (view === 'week') return addDays(day, delta * 7)
  // Mês e Lista: 31/01 + 1 mês = 28 ou 29/02 (nunca pula para março).
  return addMonths(day, delta)
}

/** Os 7 dias (segunda a domingo) da semana que contém o dia. */
export function weekDays(day: string): string[] {
  const first = startOfWeek(day, WEEK_STARTS_ON)
  return Array.from({ length: 7 }, (_, i) => addDays(first, i))
}

/** Grade do mês (segunda a domingo), com null nas casas fora do mês. */
export function monthGrid(day: string): (string | null)[] {
  const first = startOfMonth(day)
  const last = endOfMonth(day)
  const pad = (weekdayOf(first) - WEEK_STARTS_ON + 7) % 7
  const cells: (string | null)[] = Array(pad).fill(null)
  for (let d = first; d <= last; d = addDays(d, 1)) cells.push(d)
  while (cells.length % 7 !== 0) cells.push(null)
  return cells
}

type DatedActivity = {
  scheduled_start_at: string | null
  due_date: string | null
  completed_at: string | null
}

/** Atividade sem horário agendado, só com prazo. */
export function isDueOnly(activity: DatedActivity): boolean {
  return !activity.scheduled_start_at && Boolean(activity.due_date)
}

/** Em que dia (no fuso do workspace) a atividade aparece no calendário. */
export function activityDay(activity: DatedActivity, timeZone: string): string | null {
  const ref = activity.scheduled_start_at ?? activity.due_date
  return ref ? toDayKey(ref, timeZone) : null
}

/**
 * Atrasada = não concluída e já passou.
 * Com horário: passou o horário. Só com prazo: passou o DIA do prazo (no dia ainda não está atrasada).
 */
export function isActivityOverdue(activity: DatedActivity, now: Date, timeZone: string): boolean {
  if (activity.completed_at) return false
  if (activity.scheduled_start_at) return new Date(activity.scheduled_start_at).getTime() < now.getTime()
  if (activity.due_date) return toDayKey(activity.due_date, timeZone) < toDayKey(now, timeZone)
  return false
}

/** "terça-feira, 8 de dezembro" → "Terça-feira, 8 de dezembro" (só a primeira letra). */
export function capitalizeFirst(text: string): string {
  return text.length > 0 ? text.charAt(0).toLocaleUpperCase('pt-BR') + text.slice(1) : text
}
