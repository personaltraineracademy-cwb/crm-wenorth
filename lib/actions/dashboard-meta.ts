'use server'

import { requireMember } from '@/lib/auth/guards'
import { getWorkspaceLocaleById } from '@/lib/supabase/workspace-locale'
import { fetchAllRows } from '@/lib/supabase/fetch-all'
import { resolveOverviewRange, toDayRange, type OverviewQuery } from '@/lib/actions/dashboard-period'
import { campaignKeyForUtm, deltaPercent, summarizeMeta, type MetaSummary } from '@/lib/meta-ads/core'
import { createMetaServiceClient, type MetaInsightDailyRow } from '@/lib/meta-ads/db'

/**
 * Aba "Meta Ads" do painel: números da Meta no período, comparação com o
 * período anterior do mesmo tamanho e o cruzamento com negócios e vendas do CRM
 * (pelo utm_campaign do negócio, que pode ter o nome ou o código da campanha).
 */

export interface MetaCampaignLine {
  campaignId: string
  name: string
  objective: string | null
  status: string | null
  spend: number
  impressions: number
  linkClicks: number
  ctr: number | null
  cpc: number | null
  leads: number
  costPerLead: number | null
  conversations: number
  crmDeals: number
  crmWon: number
  crmRevenue: number
  /** Faturamento do CRM ÷ investimento. */
  roas: number | null
  costPerSale: number | null
}

export interface MetaAdsDashboard {
  state: 'not_connected' | 'connected'
  status: 'connected' | 'error' | null
  lastError: string | null
  lastSyncAt: string | null
  /** Moeda das contas de anúncios (investimento, CPC, custo por lead). */
  currency: string
  /** Moeda do CRM (faturamento dos negócios). */
  crmCurrency: string
  /** 'mixed': contas em moedas diferentes; 'different': conta em moeda diferente do CRM. ROAS e custos do CRM ficam vazios. */
  currencyNote: 'mixed' | 'different' | null
  /** Membro vê só os próprios negócios: ROAS e custo por venda (que usam o investimento da conta inteira) ficam vazios. */
  ownDealsOnly: boolean
  range: { fromKey: string; toKey: string }
  previousRange: { fromKey: string; toKey: string }
  summary: MetaSummary
  previous: MetaSummary
  deltas: Record<'spend' | 'leads' | 'costPerLead' | 'linkClicks' | 'ctr' | 'cpc' | 'conversations' | 'crmRevenue' | 'roas', number | null>
  crm: { deals: number; won: number; revenue: number; roas: number | null; costPerDeal: number | null; costPerSale: number | null }
  daily: { day: string; spend: number; leads: number; conversations: number; linkClicks: number }[]
  campaigns: MetaCampaignLine[]
  /** Negócios com utm_campaign que não casou com nenhuma campanha da Meta (ajuda a achar UTM errada). */
  unmatchedUtms: { utm: string; deals: number }[]
}

function addDays(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000) + 1
}

function ratio(a: number, b: number): number | null {
  return b > 0 ? Math.round((a / b) * 100) / 100 : null
}

type DealRow = { id: string; utm_campaign: string | null; status: string; value: number | null; created_at: string; closed_at: string | null }

export async function getMetaAdsDashboard(query: OverviewQuery): Promise<MetaAdsDashboard | { state: 'not_connected' }> {
  const guard = await requireMember()
  if (!guard.ok) throw new Error(guard.error)
  const { supabase, workspaceId, isAdmin } = guard.ctx
  const db = createMetaServiceClient()
  const fail = () => {
    throw new Error('Não foi possível carregar os números do Meta Ads. Tente de novo.')
  }

  const { data: conn, error: connError } = await db
    .from('meta_ads_connections')
    .select('status, last_error, last_sync_at')
    .eq('workspace_id', workspaceId)
    .maybeSingle()
  if (connError) fail()
  if (!conn) return { state: 'not_connected' }

  const locale = await getWorkspaceLocaleById(workspaceId)
  const range = resolveOverviewRange(query, locale.timezone)
  const length = daysBetween(range.fromKey, range.toKey)
  const prevTo = addDays(range.fromKey, -1)
  const prevFrom = addDays(prevTo, -(length - 1))
  const prevRange = toDayRange({ fromKey: prevFrom, toKey: prevTo }, locale.timezone)

  const [{ data: accounts, error: accountsError }, insightsRes, { data: campaignRows, error: campaignsError }] = await Promise.all([
    db.from('meta_ads_accounts').select('account_id, currency').eq('workspace_id', workspaceId).eq('selected', true),
    fetchAllRows<MetaInsightDailyRow>((from, to) =>
      db
        .from('meta_ads_insights_daily')
        .select('*')
        .eq('workspace_id', workspaceId)
        .gte('day', prevFrom)
        .lte('day', range.toKey)
        .order('day')
        .order('campaign_id')
        .range(from, to),
    ),
    db.from('meta_ads_campaigns').select('account_id, campaign_id, name, objective, effective_status').eq('workspace_id', workspaceId),
  ])
  // Erro de leitura não pode virar "zero" no painel.
  if (accountsError || insightsRes.error || campaignsError) fail()
  const selected = new Set((accounts ?? []).map((a) => a.account_id))
  const rows = insightsRes.data.filter((r) => selected.has(r.account_id))
  // Só campanhas das contas escolhidas recebem vendas do CRM.
  const campaignMeta = (campaignRows ?? []).filter((c) => selected.has(c.account_id))

  // Moeda: investimento em moedas diferentes não se soma, e ROAS só faz sentido
  // com investimento e faturamento na mesma moeda.
  const crmCurrency = locale.currency ?? 'BRL'
  const adCurrencies = Array.from(new Set((accounts ?? []).map((a) => a.currency).filter((c): c is string => Boolean(c))))
  const currency = adCurrencies[0] ?? crmCurrency
  const currencyNote: MetaAdsDashboard['currencyNote'] =
    adCurrencies.length > 1 ? 'mixed' : adCurrencies.length === 1 && adCurrencies[0] !== crmCurrency ? 'different' : null
  const ratiosOk = isAdmin && currencyNote === null
  const crmRatio = (a: number, b: number) => (ratiosOk ? ratio(a, b) : null)

  const toNumbers = (r: MetaInsightDailyRow) => ({
    spend: Number(r.spend),
    impressions: Number(r.impressions),
    reach: Number(r.reach),
    clicks: Number(r.clicks),
    linkClicks: Number(r.link_clicks),
    leads: r.leads,
    conversations: r.conversations,
    purchases: r.purchases,
    purchaseValue: Number(r.purchase_value),
  })
  const current = rows.filter((r) => r.day >= range.fromKey && r.day <= range.toKey)
  const before = rows.filter((r) => r.day >= prevFrom && r.day <= prevTo)
  const summary = summarizeMeta(current.map(toNumbers))
  const previous = summarizeMeta(before.map(toNumbers))

  // Série diária (todos os dias do período, inclusive os sem investimento).
  const byDay = new Map<string, { spend: number; leads: number; conversations: number; linkClicks: number }>()
  for (let d = range.fromKey; d <= range.toKey; d = addDays(d, 1)) byDay.set(d, { spend: 0, leads: 0, conversations: 0, linkClicks: 0 })
  for (const r of current) {
    const acc = byDay.get(r.day)
    if (!acc) continue
    acc.spend += Number(r.spend)
    acc.leads += r.leads
    acc.conversations += r.conversations
    acc.linkClicks += Number(r.link_clicks)
  }
  const daily = Array.from(byDay, ([day, v]) => ({ day, ...v, spend: Math.round(v.spend * 100) / 100 }))

  // Campanhas com números no período (ou ativas agora).
  const metaInfo = new Map((campaignMeta ?? []).map((c) => [c.campaign_id, c]))
  const perCampaign = new Map<string, { name: string; rows: ReturnType<typeof toNumbers>[] }>()
  for (const r of current) {
    const entry = perCampaign.get(r.campaign_id) ?? { name: metaInfo.get(r.campaign_id)?.name ?? r.campaign_name, rows: [] }
    entry.rows.push(toNumbers(r))
    perCampaign.set(r.campaign_id, entry)
  }
  const known = Array.from(
    new Map([
      ...Array.from(metaInfo.values()).map((c) => [c.campaign_id, { campaignId: c.campaign_id, campaignName: c.name }] as const),
      ...rows.map((r) => [r.campaign_id, { campaignId: r.campaign_id, campaignName: r.campaign_name }] as const),
    ]).values(),
  )

  // Negócios do CRM com utm_campaign (o RLS limita o Membro aos negócios dele).
  const dealsRes = await fetchAllRows<DealRow>((from, to) => {
    let q = supabase
      .from('deals')
      .select('id, utm_campaign, status, value, created_at, closed_at')
      .eq('workspace_id', workspaceId)
      .not('utm_campaign', 'is', null)
      .or(`and(created_at.gte.${range.gte},created_at.lt.${range.lt}),and(closed_at.gte.${range.gte},closed_at.lt.${range.lt})`)
    if (query.pipelineId) q = q.eq('pipeline_id', query.pipelineId)
    return q.order('created_at').order('id').range(from, to)
  })
  if (dealsRes.error) fail()
  const crmBy = new Map<string, { deals: number; won: number; revenue: number }>()
  const unmatched = new Map<string, number>()
  const inRange = (v: string | null) => !!v && v >= range.gte && v < range.lt
  for (const deal of dealsRes.data) {
    const key = campaignKeyForUtm(deal.utm_campaign, known)
    if (!key) {
      if (inRange(deal.created_at) && deal.utm_campaign) unmatched.set(deal.utm_campaign, (unmatched.get(deal.utm_campaign) ?? 0) + 1)
      continue
    }
    const acc = crmBy.get(key) ?? { deals: 0, won: 0, revenue: 0 }
    if (inRange(deal.created_at)) acc.deals++
    if (deal.status === 'won' && inRange(deal.closed_at)) {
      acc.won++
      acc.revenue += Number(deal.value ?? 0)
    }
    crmBy.set(key, acc)
  }

  const ids = new Set([...Array.from(perCampaign.keys()), ...Array.from(crmBy.keys())])
  const campaigns: MetaCampaignLine[] = Array.from(ids).map((id) => {
    const s = summarizeMeta(perCampaign.get(id)?.rows ?? [])
    const crm = crmBy.get(id) ?? { deals: 0, won: 0, revenue: 0 }
    const info = metaInfo.get(id)
    return {
      campaignId: id,
      name: perCampaign.get(id)?.name ?? info?.name ?? known.find((k) => k.campaignId === id)?.campaignName ?? id,
      objective: info?.objective ?? null,
      status: info?.effective_status ?? null,
      spend: s.spend,
      impressions: s.impressions,
      linkClicks: s.linkClicks,
      ctr: s.ctr,
      cpc: s.cpc,
      leads: s.leads,
      costPerLead: s.costPerLead,
      conversations: s.conversations,
      crmDeals: crm.deals,
      crmWon: crm.won,
      crmRevenue: Math.round(crm.revenue * 100) / 100,
      roas: crmRatio(crm.revenue, s.spend),
      costPerSale: crmRatio(s.spend, crm.won),
    }
  }).sort((a, b) => b.spend - a.spend || b.crmRevenue - a.crmRevenue)

  const crmTotals = campaigns.reduce((acc, c) => ({ deals: acc.deals + c.crmDeals, won: acc.won + c.crmWon, revenue: acc.revenue + c.crmRevenue }), { deals: 0, won: 0, revenue: 0 })
  const crm = {
    ...crmTotals,
    revenue: Math.round(crmTotals.revenue * 100) / 100,
    roas: crmRatio(crmTotals.revenue, summary.spend),
    costPerDeal: crmRatio(summary.spend, crmTotals.deals),
    costPerSale: crmRatio(summary.spend, crmTotals.won),
  }

  // Comparação do faturamento do CRM com o período anterior.
  const prevDeals = await fetchAllRows<{ value: number | null; utm_campaign: string | null }>((from, to) => {
    let q = supabase
      .from('deals')
      .select('value, utm_campaign')
      .eq('workspace_id', workspaceId)
      .eq('status', 'won')
      .not('utm_campaign', 'is', null)
      .gte('closed_at', prevRange.gte)
      .lt('closed_at', prevRange.lt)
    if (query.pipelineId) q = q.eq('pipeline_id', query.pipelineId)
    return q.order('closed_at').range(from, to)
  })
  if (prevDeals.error) fail()
  const prevRevenue = prevDeals.data.filter((d) => campaignKeyForUtm(d.utm_campaign, known)).reduce((s, d) => s + Number(d.value ?? 0), 0)

  return {
    state: 'connected',
    status: conn.status,
    lastError: conn.last_error,
    lastSyncAt: conn.last_sync_at,
    currency,
    crmCurrency,
    currencyNote,
    ownDealsOnly: !isAdmin,
    range: { fromKey: range.fromKey, toKey: range.toKey },
    previousRange: { fromKey: prevFrom, toKey: prevTo },
    summary,
    previous,
    deltas: {
      spend: deltaPercent(summary.spend, previous.spend),
      leads: deltaPercent(summary.leads, previous.leads),
      costPerLead: deltaPercent(summary.costPerLead, previous.costPerLead),
      linkClicks: deltaPercent(summary.linkClicks, previous.linkClicks),
      ctr: deltaPercent(summary.ctr, previous.ctr),
      cpc: deltaPercent(summary.cpc, previous.cpc),
      conversations: deltaPercent(summary.conversations, previous.conversations),
      crmRevenue: deltaPercent(crm.revenue, prevRevenue),
      roas: crm.roas === null ? null : deltaPercent(crm.roas, ratio(prevRevenue, previous.spend)),
    },
    crm,
    daily,
    campaigns,
    unmatchedUtms: Array.from(unmatched, ([utm, deals]) => ({ utm, deals })).sort((a, b) => b.deals - a.deals).slice(0, 5),
  }
}
