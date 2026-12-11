/**
 * Cálculo do resumo do painel (puro, sem acesso a banco), separado para poder
 * ser testado com dados reais. Recebe só os negócios que a pessoa pode ver.
 */

import { isInstantInRange, type DayRange } from '@/lib/actions/dashboard-period'
import type { Database, Pipeline, PipelineStage } from '@/types/supabase'

type DealRow = Database['public']['Tables']['deals']['Row']

export type OverviewDeal = Pick<DealRow, 'id' | 'value' | 'status' | 'stage_id' | 'pipeline_id' | 'owner_id' | 'created_at' | 'closed_at' | 'stage_entered_at'>

export interface DashboardUser {
  id: string
  name: string
  role: string
}

/**
 * Definições (todas no fuso do workspace, só com os negócios que a pessoa pode ver):
 * - newOpportunities: negócios CRIADOS no período.
 * - totalSales / revenue: negócios com status 'won' e closed_at no período (valor nulo soma 0).
 * - avgTicket: faturamento ÷ vendas que têm valor informado; null sem vendas com valor.
 * - conversionRate: ganhos ÷ (ganhos + perdidos) fechados no período, em %; null se nada fechou.
 * - avgSalesCycle: média de dias entre created_at e closed_at das vendas do período; null sem vendas.
 * - openDeals / openPipelineValue: negócios abertos agora (não dependem do período).
 */
export interface DashboardOverviewData {
  newOpportunities: number
  totalSales: number
  lostDeals: number
  revenue: number
  avgTicket: number | null
  conversionRate: number | null
  avgSalesCycle: number | null
  openDeals: number
  openPipelineValue: number
  funnels: DashboardFunnel[]
  sellerActuals: SellerActual[]
  /** true quando havia mais negócios do que o limite de leitura. */
  truncated: boolean
}

export interface SellerActual {
  id: string
  name: string
  sales: number
  revenue: number
  opportunities: number
  /** Linha que soma donos que não estão mais no workspace. */
  isFormer?: boolean
}

export interface DashboardFunnel {
  pipelineId: string
  pipelineName: string
  openTotal: number
  stages: DashboardOverviewStage[]
}

/**
 * Etapa aberta: negócios que estão nela agora (sem filtro de data).
 * Etapa de ganho/perda: negócios fechados nela dentro do período.
 */
export interface DashboardOverviewStage {
  stageId: string
  name: string
  kind: 'open' | 'won' | 'lost'
  count: number
  value: number
  /** % dos negócios abertos do funil (só etapas abertas). */
  percentOfOpen: number | null
  /** Média de dias na etapa atual (só etapas abertas com negócios). */
  avgDaysInStage: number | null
}

function stageKind(value: string | null | undefined): 'open' | 'won' | 'lost' {
  return value === 'won' || value === 'lost' ? value : 'open'
}

export function sumValues(deals: { value: number | null }[]): number {
  return deals.reduce((sum, deal) => sum + (deal.value ?? 0), 0)
}

export function averageOrNull(values: number[]): number | null {
  const valid = values.filter((value) => Number.isFinite(value) && value >= 0)
  return valid.length ? valid.reduce((sum, value) => sum + value, 0) / valid.length : null
}

export const DAY_MS = 86_400_000

export function calculateOverview(
  deals: OverviewDeal[],
  truncated: boolean,
  pipelines: (Pipeline & { stages: PipelineStage[] })[],
  pipelineId: string | null,
  range: DayRange,
  users: DashboardUser[],
  now: Date
): DashboardOverviewData {
  const created = deals.filter((deal) => isInstantInRange(deal.created_at, range))
  const won = deals.filter((deal) => deal.status === 'won' && isInstantInRange(deal.closed_at, range))
  const lost = deals.filter((deal) => deal.status === 'lost' && isInstantInRange(deal.closed_at, range))
  const open = deals.filter((deal) => deal.status === 'open')

  const revenue = sumValues(won)
  const wonWithValue = won.filter((deal) => deal.value !== null)
  const avgTicket = wonWithValue.length ? sumValues(wonWithValue) / wonWithValue.length : null
  const closedCount = won.length + lost.length
  const conversionRate = closedCount > 0 ? (won.length / closedCount) * 100 : null
  const avgSalesCycle = averageOrNull(
    won.map((deal) => deal.closed_at ? (new Date(deal.closed_at).getTime() - new Date(deal.created_at).getTime()) / DAY_MS : Number.NaN)
  )

  // Resultado por vendedor (dono do negócio). Donos que saíram do workspace viram uma linha só.
  const stats = new Map<string, { sales: number; revenue: number; opportunities: number }>()
  const statFor = (id: string) => {
    const current = stats.get(id) ?? { sales: 0, revenue: 0, opportunities: 0 }
    stats.set(id, current)
    return current
  }
  for (const deal of won) {
    const s = statFor(deal.owner_id)
    s.sales += 1
    s.revenue += deal.value ?? 0
  }
  for (const deal of created) statFor(deal.owner_id).opportunities += 1

  const known = new Set(users.map((u) => u.id))
  const sellerActuals: SellerActual[] = users.map((user) => ({
    id: user.id,
    name: user.name,
    sales: stats.get(user.id)?.sales ?? 0,
    revenue: stats.get(user.id)?.revenue ?? 0,
    opportunities: stats.get(user.id)?.opportunities ?? 0,
  }))
  const former = { sales: 0, revenue: 0, opportunities: 0 }
  for (const [ownerId, s] of Array.from(stats.entries())) {
    if (known.has(ownerId)) continue
    former.sales += s.sales
    former.revenue += s.revenue
    former.opportunities += s.opportunities
  }
  if (former.sales + former.opportunities > 0) {
    sellerActuals.push({ id: 'ex-membros', name: 'Ex-membros', isFormer: true, ...former })
  }
  sellerActuals.sort((a, b) => b.revenue - a.revenue || b.sales - a.sales || a.name.localeCompare(b.name, 'pt-BR'))

  const shownPipelines = pipelineId ? pipelines.filter((p) => p.id === pipelineId) : pipelines
  const funnels: DashboardFunnel[] = shownPipelines.map((pipeline) => {
    const pipelineDeals = deals.filter((deal) => deal.pipeline_id === pipeline.id)
    const openInPipeline = pipelineDeals.filter((deal) => deal.status === 'open')
    const stageIds = new Set(pipeline.stages.map((s) => s.id))
    const openTotal = openInPipeline.filter((deal) => stageIds.has(deal.stage_id)).length

    const stages = pipeline.stages.map((stage): DashboardOverviewStage => {
      const kind = stageKind(stage.status_kind)
      if (kind === 'open') {
        const inStage = openInPipeline.filter((deal) => deal.stage_id === stage.id)
        return {
          stageId: stage.id,
          name: stage.name,
          kind,
          count: inStage.length,
          value: sumValues(inStage),
          percentOfOpen: openTotal > 0 ? (inStage.length / openTotal) * 100 : null,
          avgDaysInStage: averageOrNull(
            inStage.map((deal) => (now.getTime() - new Date(deal.stage_entered_at ?? deal.created_at).getTime()) / DAY_MS)
          ),
        }
      }
      const closedHere = pipelineDeals.filter((deal) => deal.stage_id === stage.id && deal.status === kind && isInstantInRange(deal.closed_at, range))
      return {
        stageId: stage.id,
        name: stage.name,
        kind,
        count: closedHere.length,
        value: sumValues(closedHere),
        percentOfOpen: null,
        avgDaysInStage: null,
      }
    })

    return { pipelineId: pipeline.id, pipelineName: pipeline.name, openTotal, stages }
  })

  return {
    newOpportunities: created.length,
    totalSales: won.length,
    lostDeals: lost.length,
    revenue,
    avgTicket,
    conversionRate,
    avgSalesCycle,
    openDeals: open.length,
    openPipelineValue: sumValues(open),
    funnels,
    sellerActuals,
    truncated,
  }
}

