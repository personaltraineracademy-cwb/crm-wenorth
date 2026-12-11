/**
 * Fuso horário e moeda do workspace.
 *
 * Tudo aqui é puro (sem dependências e sem acesso a servidor), então serve igual
 * em Server Components, Server Actions, rotas de API e no navegador. Como o
 * resultado depende só do fuso do workspace (e não do fuso da máquina), o HTML
 * do servidor e o do navegador saem iguais.
 *
 * Conceitos:
 *  - "instante": um momento exato (Date ou texto ISO com hora, ex. created_at).
 *  - "dia" (dayKey): um dia de calendário no formato 'AAAA-MM-DD', sem hora
 *    (ex. due_date). Um dia nunca passa por conversão de fuso.
 */

export type WorkspaceLocale = {
  timezone: string
  currency: string
}

export const DEFAULT_TIMEZONE = 'America/Sao_Paulo'
export const DEFAULT_CURRENCY = 'BRL'
export const DEFAULT_LOCALE: WorkspaceLocale = { timezone: DEFAULT_TIMEZONE, currency: DEFAULT_CURRENCY }

/** Idioma da interface. Os números e datas seguem o padrão brasileiro. */
export const UI_LANGUAGE = 'pt-BR'

export const TIMEZONE_OPTIONS: { value: string; label: string }[] = [
  { value: 'America/Sao_Paulo', label: 'Brasília (UTC-3)' },
  { value: 'America/Manaus', label: 'Manaus (UTC-4)' },
  { value: 'America/Belem', label: 'Belém (UTC-3)' },
  { value: 'America/Fortaleza', label: 'Fortaleza (UTC-3)' },
  { value: 'America/Recife', label: 'Recife (UTC-3)' },
  { value: 'America/Bahia', label: 'Salvador (UTC-3)' },
  { value: 'America/Noronha', label: 'Noronha (UTC-2)' },
  { value: 'America/New_York', label: 'Nova York (UTC-5/-4)' },
  { value: 'America/Chicago', label: 'Chicago (UTC-6/-5)' },
  { value: 'America/Denver', label: 'Denver (UTC-7/-6)' },
  { value: 'America/Los_Angeles', label: 'Los Angeles (UTC-8/-7)' },
  { value: 'Europe/Lisbon', label: 'Lisboa (UTC+0/+1)' },
  { value: 'Europe/London', label: 'Londres (UTC+0/+1)' },
  { value: 'Europe/Paris', label: 'Paris (UTC+1/+2)' },
  { value: 'Europe/Berlin', label: 'Berlim (UTC+1/+2)' },
]

export const CURRENCY_OPTIONS: { value: string; label: string }[] = [
  { value: 'BRL', label: 'BRL — Real (R$)' },
  { value: 'USD', label: 'USD — Dólar (US$)' },
  { value: 'EUR', label: 'EUR — Euro (€)' },
  { value: 'GBP', label: 'GBP — Libra (£)' },
  { value: 'ARS', label: 'ARS — Peso argentino' },
  { value: 'MXN', label: 'MXN — Peso mexicano' },
  { value: 'COP', label: 'COP — Peso colombiano' },
]

// ─── Validação ───────────────────────────────────────────────────────────────

export function isValidTimezone(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0) return false
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value })
    return true
  } catch {
    return false
  }
}

export function isValidCurrency(value: unknown): value is string {
  if (typeof value !== 'string' || !/^[A-Z]{3}$/.test(value)) return false
  try {
    new Intl.NumberFormat('en-US', { style: 'currency', currency: value })
    return true
  } catch {
    return false
  }
}

/** Devolve sempre um fuso e uma moeda válidos (cai no padrão do Brasil). */
export function normalizeLocale(
  input?: { timezone?: string | null; currency?: string | null } | null
): WorkspaceLocale {
  return {
    timezone: isValidTimezone(input?.timezone) ? input.timezone : DEFAULT_TIMEZONE,
    currency: isValidCurrency(input?.currency) ? input.currency : DEFAULT_CURRENCY,
  }
}

// ─── Dias de calendário ('AAAA-MM-DD') ───────────────────────────────────────

const DAY_KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/

/**
 * true para 'AAAA-MM-DD' de um dia que existe no calendário (valor de coluna
 * do tipo date). '2026-13-45' e '2026-02-30' não passam: antes passavam só pelo
 * formato e viravam outro dia mais adiante.
 */
export function isDayKey(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const match = DAY_KEY_RE.exec(value)
  if (!match) return false
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (year < 1 || month < 1 || month > 12 || day < 1) return false
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
  const daysInMonth = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]
  return day <= daysInMonth
}

function pad(n: number, size = 2): string {
  return String(n).padStart(size, '0')
}

function dayKeyFromUtc(date: Date): string {
  return `${pad(date.getUTCFullYear(), 4)}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`
}

/** Dia → Date em UTC meio-dia (seguro para contas de calendário). */
function dayKeyToUtcNoon(dayKey: string): Date {
  const m = DAY_KEY_RE.exec(dayKey)
  if (!m) throw new Error(`Dia inválido: ${dayKey}`)
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0))
}

export function addDays(dayKey: string, amount: number): string {
  const d = dayKeyToUtcNoon(dayKey)
  d.setUTCDate(d.getUTCDate() + amount)
  return dayKeyFromUtc(d)
}

/** Soma meses mantendo o dia quando existe (31/01 + 1 mês = 28 ou 29/02). */
export function addMonths(dayKey: string, amount: number): string {
  const d = dayKeyToUtcNoon(dayKey)
  const day = d.getUTCDate()
  d.setUTCDate(1)
  d.setUTCMonth(d.getUTCMonth() + amount)
  const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0, 12)).getUTCDate()
  d.setUTCDate(Math.min(day, lastDay))
  return dayKeyFromUtc(d)
}

/** Quantos dias de `from` até `to` (positivo quando `to` é depois). */
export function diffInDays(from: string, to: string): number {
  return Math.round((dayKeyToUtcNoon(to).getTime() - dayKeyToUtcNoon(from).getTime()) / 86_400_000)
}

/** 0 = domingo … 6 = sábado. */
export function weekdayOf(dayKey: string): number {
  return dayKeyToUtcNoon(dayKey).getUTCDay()
}

export function startOfWeek(dayKey: string, weekStartsOn: 0 | 1 = 0): string {
  const diff = (weekdayOf(dayKey) - weekStartsOn + 7) % 7
  return addDays(dayKey, -diff)
}

export function endOfWeek(dayKey: string, weekStartsOn: 0 | 1 = 0): string {
  return addDays(startOfWeek(dayKey, weekStartsOn), 6)
}

export function startOfMonth(dayKey: string): string {
  return `${dayKey.slice(0, 8)}01`
}

export function endOfMonth(dayKey: string): string {
  const d = dayKeyToUtcNoon(startOfMonth(dayKey))
  d.setUTCMonth(d.getUTCMonth() + 1)
  d.setUTCDate(0)
  return dayKeyFromUtc(d)
}

export function startOfYear(dayKey: string): string {
  return `${dayKey.slice(0, 4)}-01-01`
}

export function endOfYear(dayKey: string): string {
  return `${dayKey.slice(0, 4)}-12-31`
}

// ─── Instantes × fuso ────────────────────────────────────────────────────────

export type ZonedParts = {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  second: number
}

const partsFormatters = new Map<string, Intl.DateTimeFormat>()

function getPartsFormatter(timeZone: string): Intl.DateTimeFormat {
  let fmt = partsFormatters.get(timeZone)
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
    partsFormatters.set(timeZone, fmt)
  }
  return fmt
}

function toDate(value: Date | string | number): Date {
  return value instanceof Date ? value : new Date(value)
}

/** Data e hora "de parede" de um instante no fuso informado. */
export function getZonedParts(value: Date | string | number, timeZone: string): ZonedParts {
  const date = toDate(value)
  const out: ZonedParts = { year: 0, month: 0, day: 0, hour: 0, minute: 0, second: 0 }
  for (const part of getPartsFormatter(timeZone).formatToParts(date)) {
    if (part.type === 'year') out.year = Number(part.value)
    else if (part.type === 'month') out.month = Number(part.value)
    else if (part.type === 'day') out.day = Number(part.value)
    else if (part.type === 'hour') out.hour = Number(part.value) % 24
    else if (part.type === 'minute') out.minute = Number(part.value)
    else if (part.type === 'second') out.second = Number(part.value)
  }
  return out
}

/**
 * Em que dia cai este valor no fuso informado.
 * Um dia puro ('AAAA-MM-DD') é devolvido como está.
 */
export function toDayKey(value: Date | string | number, timeZone: string): string {
  if (isDayKey(value)) return value
  const p = getZonedParts(value, timeZone)
  return `${pad(p.year, 4)}-${pad(p.month)}-${pad(p.day)}`
}

/** O dia de hoje no fuso informado. */
export function todayKey(timeZone: string, now: Date = new Date()): string {
  return toDayKey(now, timeZone)
}

/** Hora 'HH:mm' de um instante no fuso informado. */
export function toTimeKey(value: Date | string | number, timeZone: string): string {
  const p = getZonedParts(value, timeZone)
  return `${pad(p.hour)}:${pad(p.minute)}`
}

function offsetAt(utcMs: number, timeZone: string): number {
  const p = getZonedParts(new Date(utcMs), timeZone)
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second)
  return asUtc - Math.floor(utcMs / 1000) * 1000
}

/**
 * Converte data e hora "de parede" de um fuso no instante exato (Date em UTC).
 * Ex.: zonedTimeToUtc('2026-12-08', '09:30', 'America/Sao_Paulo') = 12:30Z.
 */
export function zonedTimeToUtc(dayKey: string, time: string, timeZone: string): Date {
  const m = DAY_KEY_RE.exec(dayKey)
  if (!m) throw new Error(`Dia inválido: ${dayKey}`)
  const [hh = '0', mm = '0', ss = '0'] = time.split(':')
  const wall = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(hh), Number(mm), Number(ss))

  // Duas passadas resolvem as viradas de horário de verão.
  let utc = wall - offsetAt(wall, timeZone)
  const adjusted = wall - offsetAt(utc, timeZone)
  if (adjusted !== utc) utc = adjusted
  return new Date(utc)
}

/** Primeiro instante do dia no fuso. */
export function startOfDayUtc(dayKey: string, timeZone: string): Date {
  return zonedTimeToUtc(dayKey, '00:00:00', timeZone)
}

/** Primeiro instante do dia SEGUINTE (use com "<", nunca com "<="). */
export function endOfDayUtcExclusive(dayKey: string, timeZone: string): Date {
  return zonedTimeToUtc(addDays(dayKey, 1), '00:00:00', timeZone)
}

/**
 * Intervalo de instantes [gte, lt) que cobre do dia `from` ao dia `to`
 * (os dois incluídos) no fuso. Pronto para filtros .gte('col', gte).lt('col', lt).
 */
export function dayRangeToUtc(from: string, to: string, timeZone: string): { gte: string; lt: string } {
  return {
    gte: startOfDayUtc(from, timeZone).toISOString(),
    lt: endOfDayUtcExclusive(to, timeZone).toISOString(),
  }
}

/** Valor para <input type="datetime-local"> a partir de um instante. */
export function toDateTimeLocalValue(value: Date | string | number, timeZone: string): string {
  return `${toDayKey(value, timeZone)}T${toTimeKey(value, timeZone)}`
}

/** Instante ISO a partir do valor de um <input type="datetime-local">. */
export function fromDateTimeLocalValue(value: string, timeZone: string): string | null {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}(?::\d{2})?)$/.exec(value.trim())
  if (!m) return null
  const date = zonedTimeToUtc(m[1], m[2], timeZone)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

// ─── Formatadores ────────────────────────────────────────────────────────────

type CurrencyOptions = {
  /** 'auto' (padrão) mostra centavos só quando existem; 'always' sempre; 'never' nunca. */
  cents?: 'auto' | 'always' | 'never'
  /** Forma curta para cartões e gráficos: R$ 12,5 mil. */
  compact?: boolean
}

export type Formatters = ReturnType<typeof createFormatters>

const EMPTY = '—'

export function createFormatters(input?: { timezone?: string | null; currency?: string | null } | null) {
  const { timezone, currency } = normalizeLocale(input)

  const dtf = new Map<string, Intl.DateTimeFormat>()
  function dateFormat(key: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
    let fmt = dtf.get(key)
    if (!fmt) {
      fmt = new Intl.DateTimeFormat(UI_LANGUAGE, options)
      dtf.set(key, fmt)
    }
    return fmt
  }

  const nf = new Map<string, Intl.NumberFormat>()
  function numberFormat(key: string, options: Intl.NumberFormatOptions): Intl.NumberFormat {
    let fmt = nf.get(key)
    if (!fmt) {
      fmt = new Intl.NumberFormat(UI_LANGUAGE, options)
      nf.set(key, fmt)
    }
    return fmt
  }

  const relative = new Intl.RelativeTimeFormat(UI_LANGUAGE, { numeric: 'auto' })

  function isBlank(value: unknown): value is null | undefined | '' {
    return value === null || value === undefined || value === ''
  }

  /**
   * Formata instante ou dia puro. Um dia puro é formatado em UTC (sem
   * deslocar), um instante é formatado no fuso do workspace.
   */
  function formatDatePart(
    value: Date | string | number,
    key: string,
    options: Intl.DateTimeFormatOptions
  ): string {
    if (isDayKey(value)) {
      return dateFormat(`${key}|utc`, { ...options, timeZone: 'UTC' }).format(dayKeyToUtcNoon(value))
    }
    const date = toDate(value)
    if (Number.isNaN(date.getTime())) return EMPTY
    return dateFormat(`${key}|tz`, { ...options, timeZone: timezone }).format(date)
  }

  return {
    timezone,
    currency,

    /** Símbolo da moeda do workspace (R$, US$, €…). */
    currencySymbol: (() => {
      const part = numberFormat('symbol', { style: 'currency', currency })
        .formatToParts(0)
        .find((p) => p.type === 'currency')
      return part?.value ?? currency
    })(),

    /** Dinheiro na moeda do workspace. Vazio vira "—". */
    currencyValue(value: number | string | null | undefined, options: CurrencyOptions = {}): string {
      if (isBlank(value)) return EMPTY
      const n = typeof value === 'number' ? value : Number(value)
      if (!Number.isFinite(n)) return EMPTY

      if (options.compact) {
        return numberFormat('compact', {
          style: 'currency',
          currency,
          notation: 'compact',
          maximumFractionDigits: 1,
        }).format(n)
      }

      const cents = options.cents ?? 'auto'
      const hasCents = Math.round(n * 100) % 100 !== 0
      const digits = cents === 'always' || (cents === 'auto' && hasCents) ? 2 : 0
      return numberFormat(`currency|${digits}`, {
        style: 'currency',
        currency,
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
      }).format(n)
    },

    /** Número com separador de milhar brasileiro. */
    number(value: number | string | null | undefined, maximumFractionDigits = 0): string {
      if (isBlank(value)) return EMPTY
      const n = typeof value === 'number' ? value : Number(value)
      if (!Number.isFinite(n)) return EMPTY
      return numberFormat(`number|${maximumFractionDigits}`, { maximumFractionDigits }).format(n)
    },

    /** Percentual a partir de uma fração (0.256 → "25,6%"). */
    percent(fraction: number | null | undefined, maximumFractionDigits = 1): string {
      if (fraction === null || fraction === undefined || !Number.isFinite(fraction)) return EMPTY
      return numberFormat(`percent|${maximumFractionDigits}`, {
        style: 'percent',
        maximumFractionDigits,
      }).format(fraction)
    },

    /** 08/12/2026 */
    date(value: Date | string | number | null | undefined): string {
      if (isBlank(value)) return EMPTY
      return formatDatePart(value, 'date', { day: '2-digit', month: '2-digit', year: 'numeric' })
    },

    /** 08/12 */
    dateShort(value: Date | string | number | null | undefined): string {
      if (isBlank(value)) return EMPTY
      return formatDatePart(value, 'dateShort', { day: '2-digit', month: '2-digit' })
    },

    /** 8 de dez. de 2026 */
    dateMedium(value: Date | string | number | null | undefined): string {
      if (isBlank(value)) return EMPTY
      return formatDatePart(value, 'dateMedium', { day: 'numeric', month: 'short', year: 'numeric' })
    },

    /** terça-feira, 8 de dezembro de 2026 */
    dateLong(value: Date | string | number | null | undefined): string {
      if (isBlank(value)) return EMPTY
      return formatDatePart(value, 'dateLong', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      })
    },

    /** dezembro de 2026 */
    monthYear(value: Date | string | number | null | undefined): string {
      if (isBlank(value)) return EMPTY
      return formatDatePart(value, 'monthYear', { month: 'long', year: 'numeric' })
    },

    /** ter. */
    weekdayShort(value: Date | string | number | null | undefined): string {
      if (isBlank(value)) return EMPTY
      return formatDatePart(value, 'weekdayShort', { weekday: 'short' })
    },

    /** 14:30 (no fuso do workspace) */
    time(value: Date | string | number | null | undefined): string {
      if (isBlank(value) || isDayKey(value)) return EMPTY
      const date = toDate(value)
      if (Number.isNaN(date.getTime())) return EMPTY
      return dateFormat('time', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: timezone }).format(date)
    },

    /** 08/12/2026 14:30 (no fuso do workspace) */
    dateTime(value: Date | string | number | null | undefined): string {
      if (isBlank(value)) return EMPTY
      if (isDayKey(value)) return formatDatePart(value, 'date', { day: '2-digit', month: '2-digit', year: 'numeric' })
      const date = toDate(value)
      if (Number.isNaN(date.getTime())) return EMPTY
      const d = dateFormat('date|tz', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: timezone }).format(date)
      const t = dateFormat('time', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: timezone }).format(date)
      return `${d} ${t}`
    },

    /** "há 3 dias", "em 2 horas", "agora". */
    relative(value: Date | string | number | null | undefined, now: Date = new Date()): string {
      if (isBlank(value)) return EMPTY

      if (isDayKey(value)) {
        return relative.format(diffInDays(todayKey(timezone, now), value), 'day')
      }

      const date = toDate(value)
      if (Number.isNaN(date.getTime())) return EMPTY
      const seconds = Math.round((date.getTime() - now.getTime()) / 1000)
      const abs = Math.abs(seconds)
      if (abs < 45) return 'agora'
      if (abs < 3600) return relative.format(Math.round(seconds / 60), 'minute')
      if (abs < 86_400) return relative.format(Math.round(seconds / 3600), 'hour')
      if (abs < 86_400 * 30) return relative.format(Math.round(seconds / 86_400), 'day')
      if (abs < 86_400 * 365) return relative.format(Math.round(seconds / (86_400 * 30)), 'month')
      return relative.format(Math.round(seconds / (86_400 * 365)), 'year')
    },

    /** Em que dia ('AAAA-MM-DD') cai o valor no fuso do workspace. */
    dayKey(value: Date | string | number): string {
      return toDayKey(value, timezone)
    },

    /** Hoje ('AAAA-MM-DD') no fuso do workspace. */
    today(now: Date = new Date()): string {
      return todayKey(timezone, now)
    },

    /** O valor cai hoje (no fuso do workspace)? */
    isToday(value: Date | string | number | null | undefined, now: Date = new Date()): boolean {
      if (isBlank(value)) return false
      return toDayKey(value, timezone) === todayKey(timezone, now)
    },

    /** O dia do valor já passou (no fuso do workspace)? Hoje não conta como atrasado. */
    isPastDay(value: Date | string | number | null | undefined, now: Date = new Date()): boolean {
      if (isBlank(value)) return false
      return toDayKey(value, timezone) < todayKey(timezone, now)
    },
  }
}
