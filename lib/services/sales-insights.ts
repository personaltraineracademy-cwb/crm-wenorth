/**
 * Indicadores de vendas (puro: sem banco, sem imports do projeto).
 *
 * Definições:
 * - Funil: só negócios CRIADOS no período. Um negócio conta em cada etapa por
 *   onde de fato passou (etapa de origem, destinos do histórico e etapa atual).
 *   Queda = quem chegou na etapa anterior e não chegou nesta (nunca negativa).
 *   A etapa de perda fica fora das barras; os perdidos aparecem à parte.
 * - Tempo em cada etapa: média das permanências nas etapas abertas. A etapa
 *   atual de um negócio aberto vai até agora; sem histórico, parte da entrada
 *   na etapa. Tempo parado em etapa de ganho/perda não entra.
 * - Taxa de vitória: ganhos ÷ (ganhos + perdidos) FECHADOS no período.
 * - Ciclo médio: dias entre criação e fechamento dos ganhos do período.
 * - Velocidade: negócios abertos agora × ticket médio × taxa de vitória ÷ ciclo médio.
 * - Parados: negócios abertos há mais de 14 dias na mesma etapa.
 * - Origem: "criados" = negócios criados no período; "ganhos" e "faturamento" =
 *   vendas fechadas no período (de qualquer data de criação).
 */

export const STALLED_AFTER_DAYS = 14
export const TOP_LIST_SIZE = 8
export const TOP_SOURCES_SIZE = 10
const DAY_MS = 86_400_000

export interface SalesDeal {
  id: string
  title: string
  value: number | null
  status: string
  pipelineId: string
  stageId: string
  ownerId: string | null
  lostReason: string | null
  utmSource: string | null
  utmCampaign: string | null
  acquisitionChannel: string | null
  createdAt: string
  closedAt: string | null
  stageEnteredAt: string | null
}

export interface SalesStage {
  id: string
  pipelineId: string
  name: string
  orderIndex: number
  statusKind: 'open' | 'won' | 'lost' | string
}

export interface SalesPipeline {
  id: string
  name: string
}

/** Mudança de etapa do histórico (os nomes das etapas, como gravados). */
export interface StageMove {
  dealId: string
  oldValue: string | null
  newValue: string | null
  createdAt: string
}

export interface SalesUser {
  id: string
  name: string
}

export interface DealActivityInput {
  completedBy: string | null
  completedAt: string | null
}

export interface ContactActivityInput {
  authorId: string | null
  occurredAt: string
}

export interface SalesInput {
  /** Todos os negócios visíveis (já filtrados por funil). */
  deals: SalesDeal[]
  history: StageMove[]
  stages: SalesStage[]
  pipelines: SalesPipeline[]
  users: SalesUser[]
  dealActivities: DealActivityInput[]
  activities: ContactActivityInput[]
  range: { gte: string; lt: string }
  now: Date
}

export interface FunnelStage {
  stageId: string
  name: string
  statusKind: string
  reached: number
  /** Fração dos negócios do funil que chegou aqui; null sem negócios. */
  reachedPct: number | null
  /** Fração que parou entre a etapa anterior e esta; null na primeira. */
  dropOffPct: number | null
  /** Dias médios de permanência (etapas abertas); null sem dados. */
  avgDays: number | null
}

export interface SalesFunnel {
  pipelineId: string
  pipelineName: string
  total: number
  lost: number
  stages: FunnelStage[]
}

export interface StalledDeal {
  id: string
  title: string
  stageName: string
  pipelineName: string
  ownerName: string
  days: number
  value: number | null
}

export interface LostReasonRow {
  reason: string
  count: number
  pct: number
}

export interface SourceRow {
  label: string
  created: number
  won: number
  revenue: number
}

export interface CampaignRow {
  campaign: string
  created: number
  won: number
  revenue: number
}

export interface SellerActivity {
  userId: string
  name: string
  tasksDone: number
  contacts: number
  total: number
}

export interface SalesInsights {
  funnels: SalesFunnel[]
  winRate: { won: number; lost: number; rate: number | null }
  avgCycleDays: number | null
  avgTicket: number | null
  revenue: number
  openDeals: number
  velocity: { perDay: number | null }
  stalled: { count: number; items: StalledDeal[] }
  lostReasons: LostReasonRow[]
  byChannel: SourceRow[]
  byCampaign: CampaignRow[]
  activityBySeller: SellerActivity[]
}

function ms(value: string | null | undefined): number | null {
  if (!value) return null
  const t = new Date(value).getTime()
  return Number.isNaN(t) ? null : t
}

function num(value: number | string | null): number {
  const n = Number(value ?? 0)
  return Number.isFinite(n) ? n : 0
}

function makeRange(range: { gte: string; lt: string }) {
  const gte = new Date(range.gte).getTime()
  const lt = new Date(range.lt).getTime()
  return (value: string | null | undefined) => {
    const t = ms(value)
    return t !== null && t >= gte && t < lt
  }
}

function avg(values: number[]): number | null {
  return values.length === 0 ? null : values.reduce((s, v) => s + v, 0) / values.length
}

function firstUpper(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** Negócios criados, ganhos e faturamento por utm_campaign, para cruzar com o gasto dos anúncios. */
export function campaignPerformance(
  deals: readonly SalesDeal[],
  range: { gte: string; lt: string }
): CampaignRow[] {
  const inRange = makeRange(range)
  const map = new Map<string, CampaignRow>()
  // "Black-Friday" e "black-friday" são a mesma campanha (como no quadro Origem
  // e na aba Meta Ads); fica a primeira grafia encontrada.
  const row = (campaign: string) => {
    const key = campaign.toLowerCase()
    let r = map.get(key)
    if (!r) {
      r = { campaign, created: 0, won: 0, revenue: 0 }
      map.set(key, r)
    }
    return r
  }
  for (const deal of deals) {
    const campaign = deal.utmCampaign?.trim()
    if (!campaign) continue
    if (inRange(deal.createdAt)) row(campaign).created += 1
    if (deal.status === 'won' && inRange(deal.closedAt)) {
      const r = row(campaign)
      r.won += 1
      r.revenue += num(deal.value)
    }
  }
  return Array.from(map.values()).sort((a, b) => b.created - a.created || b.revenue - a.revenue)
}

function sourcesOf(deals: readonly SalesDeal[], range: { gte: string; lt: string }): SourceRow[] {
  const inRange = makeRange(range)
  const map = new Map<string, SourceRow>()
  for (const deal of deals) {
    const label = deal.acquisitionChannel?.trim() || deal.utmSource?.trim() || 'Não informado'
    const key = label.toLowerCase()
    let r = map.get(key)
    if (!r) {
      r = { label, created: 0, won: 0, revenue: 0 }
      map.set(key, r)
    }
    if (inRange(deal.createdAt)) r.created += 1
    if (deal.status === 'won' && inRange(deal.closedAt)) {
      r.won += 1
      r.revenue += num(deal.value)
    }
  }
  return Array.from(map.values())
    .filter((r) => r.created > 0 || r.won > 0)
    .sort((a, b) => b.created - a.created || b.revenue - a.revenue)
}

function buildFunnel(
  pipeline: SalesPipeline,
  stages: SalesStage[],
  cohort: SalesDeal[],
  movesByDeal: Map<string, StageMove[]>,
  nowMs: number
): SalesFunnel {
  const ordered = [...stages].sort((a, b) => a.orderIndex - b.orderIndex)
  const byName = new Map<string, SalesStage>()
  for (const stage of ordered) if (!byName.has(stage.name)) byName.set(stage.name, stage)
  const byId = new Map(ordered.map((s) => [s.id, s]))

  const reached = new Map<string, number>()
  const durations = new Map<string, number[]>()
  let lost = 0

  for (const deal of cohort) {
    if (deal.status === 'lost') lost += 1
    const moves = movesByDeal.get(deal.id) ?? []
    const visited = new Set<string>()
    // Pontos de entrada em etapas: [etapa, instante].
    const entries: { stageId: string; at: number }[] = []
    const createdAt = ms(deal.createdAt) ?? nowMs

    if (moves.length > 0) {
      const origin = moves[0].oldValue ? byName.get(moves[0].oldValue) : undefined
      if (origin) entries.push({ stageId: origin.id, at: createdAt })
      for (const move of moves) {
        const target = move.newValue ? byName.get(move.newValue) : undefined
        const at = ms(move.createdAt)
        if (target && at !== null) entries.push({ stageId: target.id, at })
      }
    }
    for (const entry of entries) visited.add(entry.stageId)
    if (byId.has(deal.stageId)) {
      visited.add(deal.stageId)
      if (entries.length === 0) entries.push({ stageId: deal.stageId, at: ms(deal.stageEnteredAt) ?? createdAt })
    }
    visited.forEach((id) => reached.set(id, (reached.get(id) ?? 0) + 1))

    const finalAt = deal.status === 'open' ? nowMs : ms(deal.closedAt) ?? nowMs
    entries.forEach((entry, i) => {
      const stage = byId.get(entry.stageId)
      if (!stage || stage.statusKind !== 'open') return
      const end = i + 1 < entries.length ? entries[i + 1].at : finalAt
      const days = (end - entry.at) / DAY_MS
      if (days < 0) return
      const list = durations.get(entry.stageId)
      if (list) list.push(days)
      else durations.set(entry.stageId, [days])
    })
  }

  const total = cohort.length
  const shown = ordered.filter((s) => s.statusKind !== 'lost')
  let previous: number | null = null
  const funnelStages: FunnelStage[] = shown.map((stage) => {
    const count = reached.get(stage.id) ?? 0
    let dropOffPct: number | null = null
    if (previous !== null && previous > 0) dropOffPct = Math.max(0, 1 - count / previous)
    previous = count
    return {
      stageId: stage.id,
      name: stage.name,
      statusKind: stage.statusKind,
      reached: count,
      reachedPct: total === 0 ? null : count / total,
      dropOffPct,
      avgDays: avg(durations.get(stage.id) ?? []),
    }
  })
  return { pipelineId: pipeline.id, pipelineName: pipeline.name, total, lost, stages: funnelStages }
}

export function buildSalesInsights(input: SalesInput): SalesInsights {
  const nowMs = input.now.getTime()
  const inRange = makeRange(input.range)
  const userName = new Map(input.users.map((u) => [u.id, u.name]))
  const stageById = new Map(input.stages.map((s) => [s.id, s]))
  const pipelineName = new Map(input.pipelines.map((p) => [p.id, p.name]))

  const movesByDeal = new Map<string, StageMove[]>()
  for (const move of input.history) {
    const list = movesByDeal.get(move.dealId)
    if (list) list.push(move)
    else movesByDeal.set(move.dealId, [move])
  }
  movesByDeal.forEach((list) => list.sort((a, b) => (ms(a.createdAt) ?? 0) - (ms(b.createdAt) ?? 0)))

  // Funis (um por funil, com as negociações criadas no período).
  const funnels = input.pipelines.map((pipeline) =>
    buildFunnel(
      pipeline,
      input.stages.filter((s) => s.pipelineId === pipeline.id),
      input.deals.filter((d) => d.pipelineId === pipeline.id && inRange(d.createdAt)),
      movesByDeal,
      nowMs
    )
  )

  // Resultado dos fechados no período.
  const wonDeals = input.deals.filter((d) => d.status === 'won' && inRange(d.closedAt))
  const lostDeals = input.deals.filter((d) => d.status === 'lost' && inRange(d.closedAt))
  const closed = wonDeals.length + lostDeals.length
  const rate = closed === 0 ? null : wonDeals.length / closed
  const cycles = wonDeals
    .map((d) => {
      const start = ms(d.createdAt)
      const end = ms(d.closedAt)
      return start !== null && end !== null && end >= start ? (end - start) / DAY_MS : null
    })
    .filter((v): v is number => v !== null)
  const avgCycleDays = avg(cycles)
  const withValue = wonDeals.filter((d) => d.value !== null)
  const revenue = wonDeals.reduce((sum, d) => sum + num(d.value), 0)
  const avgTicket = withValue.length === 0 ? null : revenue / withValue.length

  const openList = input.deals.filter((d) => d.status === 'open')
  const velocity =
    avgTicket !== null && rate !== null && avgCycleDays !== null && avgCycleDays > 0
      ? (openList.length * avgTicket * rate) / avgCycleDays
      : null

  // Parados.
  const stalledAll = openList
    .map((deal) => {
      const entered = ms(deal.stageEnteredAt) ?? ms(deal.createdAt)
      return { deal, ageMs: entered === null ? 0 : nowMs - entered }
    })
    .filter((x) => x.ageMs > STALLED_AFTER_DAYS * DAY_MS)
    .sort((a, b) => b.ageMs - a.ageMs)
  const stalledItems: StalledDeal[] = stalledAll.slice(0, TOP_LIST_SIZE).map(({ deal, ageMs }) => ({
    id: deal.id,
    title: deal.title,
    stageName: stageById.get(deal.stageId)?.name ?? 'Etapa removida',
    pipelineName: pipelineName.get(deal.pipelineId) ?? '',
    ownerName: (deal.ownerId && userName.get(deal.ownerId)) || 'Sem responsável',
    days: Math.floor(ageMs / DAY_MS),
    value: deal.value,
  }))

  // Motivos de perda.
  const reasons = new Map<string, { reason: string; count: number }>()
  for (const deal of lostDeals) {
    const text = deal.lostReason?.trim() ?? ''
    const key = text.toLowerCase()
    const entry = reasons.get(key)
    if (entry) entry.count += 1
    else reasons.set(key, { reason: text ? firstUpper(text) : 'Sem motivo informado', count: 1 })
  }
  const lostReasons: LostReasonRow[] = Array.from(reasons.values())
    .sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason, 'pt-BR'))
    .map((r) => ({ reason: r.reason, count: r.count, pct: r.count / lostDeals.length }))

  // Atividades por vendedor.
  const activity = new Map<string, { tasksDone: number; contacts: number }>()
  const bump = (id: string, key: 'tasksDone' | 'contacts') => {
    const row = activity.get(id) ?? { tasksDone: 0, contacts: 0 }
    row[key] += 1
    activity.set(id, row)
  }
  for (const item of input.dealActivities) if (item.completedBy && inRange(item.completedAt)) bump(item.completedBy, 'tasksDone')
  for (const item of input.activities) if (item.authorId && inRange(item.occurredAt)) bump(item.authorId, 'contacts')
  const activityBySeller: SellerActivity[] = Array.from(activity, ([userId, row]) => ({
    userId,
    name: userName.get(userId) ?? 'Ex-membro',
    tasksDone: row.tasksDone,
    contacts: row.contacts,
    total: row.tasksDone + row.contacts,
  })).sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'pt-BR'))

  return {
    funnels,
    winRate: { won: wonDeals.length, lost: lostDeals.length, rate },
    avgCycleDays,
    avgTicket,
    revenue,
    openDeals: openList.length,
    velocity: { perDay: velocity },
    stalled: { count: stalledAll.length, items: stalledItems },
    lostReasons,
    byChannel: sourcesOf(input.deals, input.range).slice(0, TOP_SOURCES_SIZE),
    byCampaign: campaignPerformance(input.deals, input.range).slice(0, TOP_SOURCES_SIZE),
    activityBySeller,
  }
}
