/**
 * Contas do painel mestre: busca, ordem, números dos cartões e texto dos acessos.
 * Puro e sem imports, para rodar direto nos testes (tests/unit).
 */

export type SortKey = 'activity' | 'leads' | 'newest' | 'name'

export const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: 'activity', label: 'Última atividade' },
  { value: 'leads', label: 'Mais leads' },
  { value: 'newest', label: 'Mais novas' },
  { value: 'name', label: 'Nome (A a Z)' },
]

/** Campos de `platform_accounts()` usados nas contas feitas aqui. */
export interface AccountFacts {
  name: string
  plan: string
  created_at: string
  owner_name: string | null
  owner_email: string | null
  leads: number
  leads_30d: number
  last_activity_at: string | null
  is_test: boolean
}

export function splitByKind<T extends AccountFacts>(accounts: readonly T[]): { clients: T[]; tests: T[] } {
  return {
    clients: accounts.filter((a) => !a.is_test),
    tests: accounts.filter((a) => a.is_test),
  }
}

/** `fold` tira acentos e maiúsculas (foldAccents de lib/utils/search). */
export function filterAccounts<T extends AccountFacts>(
  accounts: readonly T[],
  term: string,
  fold: (text: string) => string
): T[] {
  const needle = fold(term.trim())
  if (!needle) return [...accounts]
  return accounts.filter((a) =>
    [a.name, a.owner_name, a.owner_email].some((field) => field && fold(field).includes(needle))
  )
}

const byName = (a: AccountFacts, b: AccountFacts) => a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' })

const time = (iso: string | null) => (iso ? Date.parse(iso) : 0)

export function sortAccounts<T extends AccountFacts>(accounts: readonly T[], sort: SortKey): T[] {
  const compare: Record<SortKey, (a: T, b: T) => number> = {
    activity: (a, b) => time(b.last_activity_at) - time(a.last_activity_at),
    leads: (a, b) => b.leads - a.leads,
    newest: (a, b) => time(b.created_at) - time(a.created_at),
    name: byName,
  }
  return [...accounts].sort((a, b) => compare[sort](a, b) || byName(a, b))
}

const WEEK_MS = 7 * 24 * 60 * 60 * 1000

/** Números dos cartões: só contas de clientes. */
export function summarizeAccounts(accounts: readonly AccountFacts[], nowMs: number) {
  const { clients } = splitByKind(accounts)
  return {
    accounts: clients.length,
    active7d: clients.filter((a) => a.last_activity_at && nowMs - time(a.last_activity_at) <= WEEK_MS).length,
    leads30d: clients.reduce((total, a) => total + a.leads_30d, 0),
    pro: clients.filter((a) => a.plan === 'pro').length,
  }
}

// ─── Últimos acessos ─────────────────────────────────────────────────────────

export function durationText(ms: number): string {
  const minutes = Math.floor(ms / 60_000)
  if (minutes < 1) return 'menos de 1 min'
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`
}

export type AccessStatus = 'open' | 'left' | 'switched' | 'expired'

const STATUS_LABEL: Record<AccessStatus, string> = {
  open: 'ainda dentro',
  left: 'saiu',
  switched: 'trocou de conta',
  expired: 'passou das 12 horas',
}

export interface AccessTimes {
  entered_at: string
  expires_at: string
  ended_at: string | null
  ended_reason: string | null
}

/** Como (e quando) uma entrada terminou. O acesso nunca passa da hora de vencimento. */
export function accessOutcome(session: AccessTimes, nowMs: number) {
  const expired = session.ended_at === null && time(session.expires_at) <= nowMs
  let status: AccessStatus = 'open'
  if (expired || session.ended_reason === 'expirou') status = 'expired'
  else if (session.ended_reason === 'trocou') status = 'switched'
  else if (session.ended_at !== null) status = 'left'

  let endedAt = expired ? session.expires_at : session.ended_at
  if (endedAt !== null && time(endedAt) > time(session.expires_at)) endedAt = session.expires_at

  return {
    status,
    label: STATUS_LABEL[status],
    endedAt,
    durationMs: (endedAt === null ? nowMs : time(endedAt)) - time(session.entered_at),
  }
}
