/**
 * Período e filtros do painel (puro: serve no servidor e no navegador).
 *
 * Os filtros que a pessoa escolhe na tela ficam na URL (?periodo=&de=&ate=&funil=),
 * e não no registro do painel, que é compartilhado pelo workspace inteiro.
 * Todo limite de dia é calculado no fuso do workspace.
 */

import { z } from 'zod'
import {
  addDays,
  dayRangeToUtc,
  diffInDays,
  endOfMonth,
  isDayKey,
  startOfMonth,
  startOfYear,
  todayKey,
} from '@/lib/utils/locale'

export const OVERVIEW_PERIODS = ['today', '7d', '30d', 'month', 'last_month', 'year', 'custom'] as const
export type OverviewPeriod = (typeof OVERVIEW_PERIODS)[number]

/** Períodos aceitos nos widgets (API). */
export const WIDGET_PERIODS = ['today', '7d', '30d', '90d', 'month', 'last_month', 'quarter', 'year', 'all', 'custom'] as const
export type WidgetPeriod = (typeof WIDGET_PERIODS)[number]

export const DEFAULT_OVERVIEW_PERIOD: OverviewPeriod = 'month'

export const PERIOD_LABELS: Record<OverviewPeriod, string> = {
  today: 'Hoje',
  '7d': 'Últimos 7 dias',
  '30d': 'Últimos 30 dias',
  month: 'Este mês',
  last_month: 'Mês passado',
  year: 'Este ano',
  custom: 'Período personalizado',
}

/** Valor do parâmetro `funil` que significa "todos os funis". */
export const ALL_PIPELINES = 'todos'

/** Maior período personalizado aceito (evita consultas absurdas). */
const MAX_CUSTOM_DAYS = 366 * 5

export interface OverviewQuery {
  period: OverviewPeriod
  /** Só no período personalizado: 'AAAA-MM-DD'. */
  from?: string
  to?: string
  /** null = todos os funis que a pessoa pode ver. */
  pipelineId: string | null
}

export const DEFAULT_OVERVIEW_QUERY: OverviewQuery = { period: DEFAULT_OVERVIEW_PERIOD, pipelineId: null }

/** 'AAAA-MM-DD' que existe no calendário (recusa 2026-02-31). */
export function isValidDayKey(value: unknown): value is string {
  if (!isDayKey(value)) return false
  const year = Number(value.slice(0, 4))
  if (year < 2000 || year > 2100) return false
  try {
    return addDays(value, 0) === value
  } catch {
    return false
  }
}

export const dayKeySchema = z.string().refine(isValidDayKey, 'Data inválida.')

type SearchParamsInput = Record<string, string | string[] | undefined> | URLSearchParams | null | undefined

function readParam(params: SearchParamsInput, key: string): string | undefined {
  if (!params) return undefined
  if (params instanceof URLSearchParams) return params.get(key) ?? undefined
  const value = params[key]
  return Array.isArray(value) ? value[0] : value
}

const uuidSchema = z.string().uuid()

/**
 * Lê os filtros da URL. Qualquer valor inválido cai no padrão, sem erro:
 * período desconhecido, data que não existe, período invertido ou longo demais,
 * funil que não é um id.
 */
export function parseOverviewQuery(params: SearchParamsInput): OverviewQuery {
  const rawPeriod = readParam(params, 'periodo')
  const rawPipeline = readParam(params, 'funil')
  const pipelineId = rawPipeline && uuidSchema.safeParse(rawPipeline).success ? rawPipeline : null

  const period = (OVERVIEW_PERIODS as readonly string[]).includes(rawPeriod ?? '')
    ? (rawPeriod as OverviewPeriod)
    : DEFAULT_OVERVIEW_PERIOD

  if (period !== 'custom') return { period, pipelineId }

  const from = readParam(params, 'de')
  const to = readParam(params, 'ate')
  if (!isValidDayKey(from) || !isValidDayKey(to) || from > to || diffInDays(from, to) > MAX_CUSTOM_DAYS) {
    return { period: DEFAULT_OVERVIEW_PERIOD, pipelineId }
  }
  return { period, from, to, pipelineId }
}

/** Monta a query string da URL (sem os valores padrão). */
export function overviewQueryToSearch(query: OverviewQuery): string {
  const params = new URLSearchParams()
  if (query.period !== DEFAULT_OVERVIEW_PERIOD) params.set('periodo', query.period)
  if (query.period === 'custom' && query.from && query.to) {
    params.set('de', query.from)
    params.set('ate', query.to)
  }
  if (query.pipelineId) params.set('funil', query.pipelineId)
  const text = params.toString()
  return text ? `?${text}` : ''
}

export interface DayRange {
  /** Primeiro dia (incluído), 'AAAA-MM-DD'. */
  fromKey: string
  /** Último dia (incluído), 'AAAA-MM-DD'. */
  toKey: string
  /** Instante inicial (incluído), ISO. */
  gte: string
  /** Instante final (excluído), ISO. */
  lt: string
}

/**
 * Dias do período no fuso. Devolve null para "todo o período".
 * "Este mês" e "Este ano" vão até hoje; "Mês passado" é o mês inteiro.
 */
export function periodToDayKeys(
  period: WidgetPeriod,
  today: string,
  customStart?: string,
  customEnd?: string
): { fromKey: string; toKey: string } | null {
  switch (period) {
    case 'all':
      return null
    case 'today':
      return { fromKey: today, toKey: today }
    case '7d':
      return { fromKey: addDays(today, -6), toKey: today }
    case '30d':
      return { fromKey: addDays(today, -29), toKey: today }
    case '90d':
      return { fromKey: addDays(today, -89), toKey: today }
    case 'month':
      return { fromKey: startOfMonth(today), toKey: today }
    case 'last_month': {
      const lastDay = addDays(startOfMonth(today), -1)
      return { fromKey: startOfMonth(lastDay), toKey: lastDay }
    }
    case 'quarter': {
      const month = Number(today.slice(5, 7))
      const firstMonth = Math.floor((month - 1) / 3) * 3 + 1
      return { fromKey: `${today.slice(0, 4)}-${String(firstMonth).padStart(2, '0')}-01`, toKey: today }
    }
    case 'year':
      return { fromKey: startOfYear(today), toKey: today }
    case 'custom':
      if (isValidDayKey(customStart) && isValidDayKey(customEnd) && customStart <= customEnd) {
        return { fromKey: customStart, toKey: customEnd }
      }
      return { fromKey: addDays(today, -29), toKey: today }
  }
}

export function toDayRange(keys: { fromKey: string; toKey: string }, timeZone: string): DayRange {
  const { gte, lt } = dayRangeToUtc(keys.fromKey, keys.toKey, timeZone)
  return { ...keys, gte, lt }
}

/** Intervalo do painel principal no fuso do workspace. */
export function resolveOverviewRange(query: OverviewQuery, timeZone: string, now: Date = new Date()): DayRange {
  const today = todayKey(timeZone, now)
  const keys = periodToDayKeys(query.period, today, query.from, query.to) ?? { fromKey: today, toKey: today }
  return toDayRange(keys, timeZone)
}

export interface GoalPeriod {
  month: number
  year: number
  /** Dias do mês. */
  totalDays: number
  /** Dias que faltam contando hoje (0 se o mês já acabou; o mês inteiro se ainda não começou). */
  remainingDays: number
  isCurrentMonth: boolean
  isClosed: boolean
}

/**
 * As metas são mensais. Só existe comparação com meta quando o período é um mês:
 * "Este mês", "Mês passado" ou um período personalizado que cobre um mês inteiro.
 */
export function goalPeriodFor(query: OverviewQuery, range: DayRange, timeZone: string, now: Date = new Date()): GoalPeriod | null {
  const today = todayKey(timeZone, now)
  const first = startOfMonth(range.fromKey)
  const last = endOfMonth(range.fromKey)
  const coversMonth =
    query.period === 'month' ||
    query.period === 'last_month' ||
    (query.period === 'custom' && range.fromKey === first && range.toKey === last)
  if (!coversMonth) return null

  const totalDays = diffInDays(first, last) + 1
  const isClosed = today > last
  const notStarted = today < first
  const remainingDays = isClosed ? 0 : notStarted ? totalDays : diffInDays(today, last) + 1
  return {
    month: Number(first.slice(5, 7)),
    year: Number(first.slice(0, 4)),
    totalDays,
    remainingDays,
    isCurrentMonth: !isClosed && !notStarted,
    isClosed,
  }
}

/** O instante cai no intervalo [gte, lt)? */
export function isInstantInRange(value: string | null | undefined, range: { gte: string; lt: string } | null): boolean {
  if (!value) return false
  if (!range) return true
  const time = new Date(value).getTime()
  if (Number.isNaN(time)) return false
  return time >= new Date(range.gte).getTime() && time < new Date(range.lt).getTime()
}
