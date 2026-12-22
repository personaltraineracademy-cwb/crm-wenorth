'use server'

import { requireMember } from '@/lib/auth/guards'
import { fetchAllRows } from '@/lib/supabase/fetch-all'
import { getWorkspaceLocaleById } from '@/lib/supabase/workspace-locale'
import { loadMasterNames } from '@/lib/platform/access'
import { loadMemberNames } from '@/lib/services/dashboard-people'
import {
  buildSalesInsights,
  campaignPerformance,
  type CampaignRow,
  type SalesDeal,
  type SalesInsights,
  type SalesPipeline,
  type SalesStage,
  type StageMove,
} from '@/lib/services/sales-insights'
import { resolveOverviewRange, type DayRange, type OverviewQuery } from '@/lib/actions/dashboard-period'

export interface SalesInsightsData {
  range: DayRange
  insights: SalesInsights
  /** true quando havia negócios demais e os números podem estar incompletos. */
  truncated: boolean
}

interface DealRow {
  id: string
  title: string
  value: number | null
  status: string
  pipeline_id: string
  stage_id: string
  owner_id: string | null
  lost_reason: string | null
  utm_source: string | null
  utm_campaign: string | null
  acquisition_channel: string | null
  created_at: string
  closed_at: string | null
  stage_entered_at: string | null
}

const DEAL_COLUMNS =
  'id, title, value, status, pipeline_id, stage_id, owner_id, lost_reason, utm_source, utm_campaign, acquisition_channel, created_at, closed_at, stage_entered_at' as const

async function loadContext(query: OverviewQuery) {
  const guard = await requireMember()
  if (!guard.ok) throw new Error(guard.error)
  const { supabase, workspaceId, isAdmin, userId } = guard.ctx
  const locale = await getWorkspaceLocaleById(workspaceId)
  const range = resolveOverviewRange(query, locale.timezone, new Date())
  return { supabase, workspaceId, range, isAdmin, userId }
}

async function loadDeals(
  supabase: Awaited<ReturnType<typeof loadContext>>['supabase'],
  workspaceId: string,
  pipelineId: string | null
) {
  const result = await fetchAllRows<DealRow>((from, to) => {
    let q = supabase.from('deals').select(DEAL_COLUMNS).eq('workspace_id', workspaceId)
    if (pipelineId) q = q.eq('pipeline_id', pipelineId)
    return q.order('created_at', { ascending: true }).order('id', { ascending: true }).range(from, to)
  })
  if (result.error) {
    console.error('[dashboard-vendas] negócios', result.error)
    throw new Error('Não foi possível carregar os negócios do painel.')
  }
  const deals: SalesDeal[] = result.data.map((d) => ({
    id: d.id,
    title: d.title,
    value: d.value === null ? null : Number(d.value),
    status: d.status,
    pipelineId: d.pipeline_id,
    stageId: d.stage_id,
    ownerId: d.owner_id,
    lostReason: d.lost_reason,
    utmSource: d.utm_source,
    utmCampaign: d.utm_campaign,
    acquisitionChannel: d.acquisition_channel,
    createdAt: d.created_at,
    closedAt: d.closed_at,
    stageEnteredAt: d.stage_entered_at,
  }))
  return { deals, truncated: result.truncated }
}

/** Indicadores de vendas do período, respeitando o filtro de funil (null = todos que a pessoa vê). */
export async function getSalesInsights(query: OverviewQuery): Promise<SalesInsightsData> {
  const { supabase, workspaceId, range, isAdmin, userId } = await loadContext(query)

  const [pipelinesResult, stagesResult, dealsResult, members, masters] = await Promise.all([
    fetchAllRows<SalesPipeline>((from, to) =>
      supabase.from('pipelines').select('id, name').eq('workspace_id', workspaceId)
        .order('created_at', { ascending: true }).order('id', { ascending: true }).range(from, to)
    ),
    fetchAllRows<{ id: string; pipeline_id: string; name: string; order_index: number; status_kind: string }>((from, to) =>
      supabase.from('pipeline_stages').select('id, pipeline_id, name, order_index, status_kind')
        .order('pipeline_id', { ascending: true }).order('order_index', { ascending: true }).order('id', { ascending: true }).range(from, to)
    ),
    loadDeals(supabase, workspaceId, query.pipelineId),
    loadMemberNames(supabase, workspaceId),
    loadMasterNames(workspaceId),
  ])
  if (pipelinesResult.error || stagesResult.error) {
    console.error('[dashboard-vendas] funis', pipelinesResult.error ?? stagesResult.error)
    throw new Error('Não foi possível carregar os funis do painel.')
  }

  const pipelines = query.pipelineId ? pipelinesResult.data.filter((p) => p.id === query.pipelineId) : pipelinesResult.data
  const pipelineIds = new Set(pipelines.map((p) => p.id))
  const stages: SalesStage[] = stagesResult.data
    .filter((s) => pipelineIds.has(s.pipeline_id))
    .map((s) => ({ id: s.id, pipelineId: s.pipeline_id, name: s.name, orderIndex: s.order_index, statusKind: s.status_kind }))

  const dealIds = new Set(dealsResult.deals.map((d) => d.id))

  // O histórico de quem foi criado no período começa depois do início do período.
  const [historyResult, dealActivitiesResult, activitiesResult] = await Promise.all([
    fetchAllRows<{ deal_id: string; old_value: string | null; new_value: string | null; created_at: string }>((from, to) =>
      supabase.from('deal_history').select('deal_id, old_value, new_value, created_at')
        .eq('workspace_id', workspaceId).eq('event_type', 'stage_change').gte('created_at', range.gte)
        .order('created_at', { ascending: true }).order('id', { ascending: true }).range(from, to)
    ),
    fetchAllRows<{ deal_id: string; completed_by: string | null; completed_at: string | null }>((from, to) =>
      supabase.from('deal_activities').select('deal_id, completed_by, completed_at')
        .eq('workspace_id', workspaceId).gte('completed_at', range.gte).lt('completed_at', range.lt)
        .order('completed_at', { ascending: true }).order('id', { ascending: true }).range(from, to)
    ),
    fetchAllRows<{ author_id: string | null; occurred_at: string }>((from, to) => {
      let q = supabase.from('activities').select('author_id, occurred_at')
        .eq('workspace_id', workspaceId).gte('occurred_at', range.gte).lt('occurred_at', range.lt)
      // Membro vê só os próprios registros (o painel diz que os números do time ficam com os admins).
      if (!isAdmin) q = q.eq('author_id', userId)
      return q.order('occurred_at', { ascending: true }).order('id', { ascending: true }).range(from, to)
    }),
  ])
  const failure = historyResult.error ?? dealActivitiesResult.error ?? activitiesResult.error
  if (failure) {
    console.error('[dashboard-vendas] histórico e atividades', failure)
    throw new Error('Não foi possível carregar o histórico e as atividades do painel.')
  }

  const history: StageMove[] = historyResult.data
    .filter((h) => dealIds.has(h.deal_id))
    .map((h) => ({ dealId: h.deal_id, oldValue: h.old_value, newValue: h.new_value, createdAt: h.created_at }))

  const insights = buildSalesInsights({
    deals: dealsResult.deals,
    history,
    stages,
    pipelines,
    // Só para dar nome às atividades: o login mestre registra, mas não é vendedor.
    users: [...members, ...masters],
    // Com um funil escolhido, só as tarefas dos negócios dele; os registros de contato não têm funil.
    dealActivities: dealActivitiesResult.data
      .filter((a) => !query.pipelineId || dealIds.has(a.deal_id))
      .map((a) => ({ completedBy: a.completed_by, completedAt: a.completed_at })),
    activities: activitiesResult.data.map((a) => ({ authorId: a.author_id, occurredAt: a.occurred_at })),
    range,
    now: new Date(),
  })

  return {
    range,
    insights,
    truncated: dealsResult.truncated || historyResult.truncated || dealActivitiesResult.truncated || activitiesResult.truncated,
  }
}

/**
 * Por campanha (utm_campaign): negócios criados, ganhos e faturamento do período.
 * Pronto para cruzar com o gasto dos anúncios (todas as campanhas, sem corte).
 */
export async function getCampaignSalesBreakdown(query: OverviewQuery): Promise<CampaignRow[]> {
  const { supabase, workspaceId, range } = await loadContext(query)
  const { deals } = await loadDeals(supabase, workspaceId, query.pipelineId)
  return campaignPerformance(deals, range)
}
