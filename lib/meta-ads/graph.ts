import { describeMetaError, parseInsightRow, type MetaErrorKind, type MetaInsightRow } from './core'

/**
 * Cliente da Marketing API da Meta (só leitura).
 * O token vai no cabeçalho Authorization, nunca na URL: assim ele não aparece
 * em registro de acesso, histórico de erro nem ferramenta de monitoramento.
 */

const DEFAULT_VERSION = 'v26.0'
const TIMEOUT_MS = 20_000
const MAX_PAGES = 40

export class MetaApiError extends Error {
  constructor(public kind: MetaErrorKind, message: string) {
    super(message)
    this.name = 'MetaApiError'
  }
}

function baseUrl(): string {
  const root = (process.env.META_GRAPH_API_URL || 'https://graph.facebook.com').replace(/\/+$/, '')
  const version = process.env.META_ADS_API_VERSION || DEFAULT_VERSION
  return `${root}/${version}`
}

async function getJson(url: string, token: string): Promise<Record<string, unknown>> {
  let response: Response
  try {
    response = await fetch(url, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      cache: 'no-store',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch {
    throw new MetaApiError('other', 'Não foi possível falar com a Meta agora. Tente de novo em alguns minutos.')
  }
  let body: unknown = null
  try {
    body = await response.json()
  } catch {
    body = null
  }
  if (!response.ok || (body && typeof body === 'object' && 'error' in body)) {
    const { kind, message } = describeMetaError(body)
    throw new MetaApiError(kind, message)
  }
  return (body ?? {}) as Record<string, unknown>
}

/** Segue a paginação da Meta só dentro do mesmo servidor (defesa contra "next" adulterado). */
async function getAllPages(firstUrl: string, token: string, options: { strict?: boolean; maxPages?: number } = {}): Promise<unknown[]> {
  const origin = new URL(baseUrl()).origin
  const items: unknown[] = []
  let url: string | null = firstUrl
  const maxPages = options.maxPages ?? MAX_PAGES
  for (let page = 0; url && page < maxPages; page++) {
    const body = await getJson(url, token)
    if (Array.isArray(body.data)) items.push(...body.data)
    const next = (body.paging as { next?: unknown } | undefined)?.next
    url = typeof next === 'string' && next.startsWith(origin + '/') ? stripToken(next) : null
  }
  // Números (strict): parar no teto com dados ainda por vir faria o painel
  // mostrar valores menores sem aviso. Falha a conta em vez disso. Listas
  // (campanhas, contas) continuam cortadas no teto, como antes.
  if (url && options.strict) throw new MetaApiError('other', 'A conta tem dados demais para uma atualização. Avise o suporte.')
  return items
}

/** A Meta costuma repetir o access_token no link "next": tira para mandar só no cabeçalho. */
function stripToken(url: string): string {
  const u = new URL(url)
  u.searchParams.delete('access_token')
  return u.toString()
}

export interface MetaUser {
  id: string
  name: string | null
}

export interface MetaAdAccount {
  accountId: string
  name: string
  currency: string | null
  timezoneName: string | null
  accountStatus: number | null
}

export interface MetaCampaign {
  campaignId: string
  accountId: string
  name: string
  objective: string | null
  effectiveStatus: string | null
  dailyBudget: number | null
  lifetimeBudget: number | null
}

export async function fetchMe(token: string): Promise<MetaUser> {
  const body = await getJson(`${baseUrl()}/me?fields=id,name`, token)
  if (typeof body.id !== 'string') throw new MetaApiError('other', 'A Meta não confirmou de quem é este token.')
  return { id: body.id, name: typeof body.name === 'string' ? body.name : null }
}

/** Permissões concedidas ao token (para avisar logo se faltar ads_read). */
export async function fetchGrantedPermissions(token: string): Promise<string[]> {
  const rows = await getAllPages(`${baseUrl()}/me/permissions?limit=100`, token)
  return rows
    .filter((r): r is { permission: string; status: string } => {
      const o = r as { permission?: unknown; status?: unknown }
      return typeof o.permission === 'string' && o.status === 'granted'
    })
    .map((r) => r.permission)
}

export async function fetchAdAccounts(token: string): Promise<MetaAdAccount[]> {
  const rows = await getAllPages(
    `${baseUrl()}/me/adaccounts?fields=id,name,currency,timezone_name,account_status&limit=100`,
    token,
  )
  return rows.flatMap((raw) => {
    const r = raw as Record<string, unknown>
    if (typeof r.id !== 'string' || !r.id.startsWith('act_')) return []
    return [{
      accountId: r.id,
      name: typeof r.name === 'string' && r.name.trim() ? r.name : r.id,
      currency: typeof r.currency === 'string' ? r.currency : null,
      timezoneName: typeof r.timezone_name === 'string' ? r.timezone_name : null,
      accountStatus: typeof r.account_status === 'number' ? r.account_status : null,
    }]
  })
}

function moneyFromMinor(value: unknown): number | null {
  // Orçamentos vêm na menor unidade da moeda (centavos no real).
  const n = typeof value === 'string' ? Number(value) : typeof value === 'number' ? value : NaN
  return Number.isFinite(n) && n > 0 ? n / 100 : null
}

export async function fetchCampaigns(token: string, accountId: string): Promise<MetaCampaign[]> {
  assertAccountId(accountId)
  const rows = await getAllPages(
    `${baseUrl()}/${accountId}/campaigns?fields=id,name,objective,effective_status,daily_budget,lifetime_budget&limit=200`,
    token,
  )
  return rows.flatMap((raw) => {
    const r = raw as Record<string, unknown>
    if (typeof r.id !== 'string') return []
    return [{
      campaignId: r.id,
      accountId,
      name: typeof r.name === 'string' ? r.name : r.id,
      objective: typeof r.objective === 'string' ? r.objective : null,
      effectiveStatus: typeof r.effective_status === 'string' ? r.effective_status : null,
      dailyBudget: moneyFromMinor(r.daily_budget),
      lifetimeBudget: moneyFromMinor(r.lifetime_budget),
    }]
  })
}

/** Números por campanha e por dia, no fuso da conta de anúncios. */
export async function fetchDailyInsights(
  token: string,
  accountId: string,
  since: string,
  until: string,
): Promise<MetaInsightRow[]> {
  assertAccountId(accountId)
  const params = new URLSearchParams({
    level: 'campaign',
    time_increment: '1',
    time_range: JSON.stringify({ since, until }),
    fields: [
      'campaign_id', 'campaign_name', 'objective', 'spend', 'impressions', 'reach', 'clicks',
      'inline_link_clicks', 'actions', 'action_values',
    ].join(','),
    limit: '500',
  })
  // Até 200 páginas de 500 linhas (100 mil linhas: a 1ª carga de 90 dias de uma conta grande cabe).
  const rows = await getAllPages(`${baseUrl()}/${accountId}/insights?${params.toString()}`, token, { strict: true, maxPages: 200 })
  return rows.map(parseInsightRow).filter((r): r is MetaInsightRow => r !== null)
}

function assertAccountId(accountId: string) {
  if (!/^act_\d{1,30}$/.test(accountId)) throw new MetaApiError('other', 'Conta de anúncios inválida.')
}
