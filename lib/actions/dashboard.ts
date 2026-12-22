'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { ADMIN_ONLY, requireAdmin, requireMember, type SessionContext } from '@/lib/auth/guards'
import { loadMasterNames } from '@/lib/platform/access'
import { fetchAllRows, fetchByIds } from '@/lib/supabase/fetch-all'
import { createServiceClient } from '@/lib/supabase/service'
import { getWorkspaceLocaleById } from '@/lib/supabase/workspace-locale'
import { toUserMessage } from '@/lib/utils/errors'
import { addDays, createFormatters, diffInDays, todayKey, toDayKey, weekdayOf, type Formatters } from '@/lib/utils/locale'
import { MAX_MONEY_VALUE, roundToCents } from '@/lib/utils/money'
import {
  DEFAULT_OVERVIEW_QUERY,
  WIDGET_PERIODS,
  dayKeySchema,
  goalPeriodFor,
  isInstantInRange,
  periodToDayKeys,
  resolveOverviewRange,
  toDayRange,
  type DayRange,
  type GoalPeriod,
  type OverviewQuery,
} from '@/lib/actions/dashboard-period'
import type { Database, Dashboard, DashboardWidget, Json, Pipeline, PipelineStage } from '@/types/supabase'
import {
  averageOrNull,
  calculateOverview,
  DAY_MS,
  type DashboardOverviewData,
  type DashboardUser,
  type OverviewDeal,
} from '@/lib/actions/dashboard-overview'

type Db = SessionContext['supabase']
type DealRow = Database['public']['Tables']['deals']['Row']
type LeadRow = Database['public']['Tables']['leads']['Row']
type ActivityRow = Database['public']['Tables']['activities']['Row']
type DealActivityRow = Database['public']['Tables']['deal_activities']['Row']
type TagRow = Database['public']['Tables']['tags']['Row']
type DealTagRow = Database['public']['Tables']['deal_tags']['Row']
type WorkspaceMemberRow = Database['public']['Tables']['workspace_members']['Row']
type ProfileRow = Database['public']['Tables']['profiles']['Row']

export type MetricKey =
  | 'total_leads'
  | 'deal_count'
  | 'deal_value'
  | 'new_deals'
  | 'open_deals'
  | 'won_deals'
  | 'lost_deals'
  | 'conversion_rate'
  | 'avg_ticket'
  | 'avg_sales_cycle'
  | 'activities_completed'
  | 'calls_done'
  | 'connections_done'
  | 'meetings_scheduled'
  | 'meetings_done'
  | 'no_show'
  | 'reschedules'
  | 'whatsapp_messages'
  | 'emails_sent'
  | 'tasks_done'

export type DimensionKey =
  | 'none'
  | 'user'
  | 'pipeline'
  | 'stage'
  | 'origin'
  | 'source_group'
  | 'tag'
  | 'product'
  | 'utm_source'
  | 'utm_medium'
  | 'utm_campaign'
  | 'utm_content'
  | 'utm_term'
  | 'lost_reason'
  | 'activity_type'

export type TimeBasisKey =
  | 'deal_created_at'
  | 'stage_changed_at'
  | 'deal_won_at'
  | 'deal_lost_at'
  | 'activity_completed_at'
  | 'meeting_scheduled_at'
  | 'meeting_done_at'
  | 'first_response_at'
  | 'last_interaction_at'

export type AggregationKey = 'count' | 'sum' | 'avg' | 'min' | 'max'
export type VisualizationKey = 'kpi' | 'kpi_panel' | 'line' | 'area' | 'bar' | 'stacked_bar' | 'pie' | 'donut' | 'table' | 'funnel' | 'list'
export type DashboardPeriod = (typeof WIDGET_PERIODS)[number]

const METRIC_KEYS = ['total_leads', 'deal_count', 'deal_value', 'new_deals', 'open_deals', 'won_deals', 'lost_deals', 'conversion_rate', 'avg_ticket', 'avg_sales_cycle', 'activities_completed', 'calls_done', 'connections_done', 'meetings_scheduled', 'meetings_done', 'no_show', 'reschedules', 'whatsapp_messages', 'emails_sent', 'tasks_done'] as const
const DIMENSION_KEYS = ['none', 'user', 'pipeline', 'stage', 'origin', 'source_group', 'tag', 'product', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'lost_reason', 'activity_type'] as const
const TIME_BASIS_KEYS = ['deal_created_at', 'stage_changed_at', 'deal_won_at', 'deal_lost_at', 'activity_completed_at', 'meeting_scheduled_at', 'meeting_done_at', 'first_response_at', 'last_interaction_at'] as const
const AGGREGATION_KEYS = ['count', 'sum', 'avg', 'min', 'max'] as const
const VISUALIZATION_KEYS = ['kpi', 'kpi_panel', 'line', 'area', 'bar', 'stacked_bar', 'pie', 'donut', 'table', 'funnel', 'list'] as const

// ─── Validação ───────────────────────────────────────────────────────────────

const uuidSchema = z.string().uuid()
const uuidList = z.array(uuidSchema).max(100)
const filterText = z.string().trim().min(1).max(200)

/** Cada campo de filtro validado sozinho: um campo ruim não derruba os outros. */
const FILTER_FIELDS = {
  period: z.enum(WIDGET_PERIODS),
  customStart: dayKeySchema,
  customEnd: dayKeySchema,
  pipelineIds: uuidList,
  userIds: uuidList,
  tagIds: uuidList,
  stageIds: uuidList,
  statuses: z.array(z.enum(['open', 'won', 'lost'])).max(3),
  sourceGroup: filterText,
  origin: filterText,
  product: filterText,
  utmSource: filterText,
  utmMedium: filterText,
  utmCampaign: filterText,
  utmContent: filterText,
  utmTerm: filterText,
}

const FiltersObjectSchema = z.object({
  period: FILTER_FIELDS.period.optional(),
  customStart: FILTER_FIELDS.customStart.optional(),
  customEnd: FILTER_FIELDS.customEnd.optional(),
  pipelineIds: FILTER_FIELDS.pipelineIds.optional(),
  userIds: FILTER_FIELDS.userIds.optional(),
  tagIds: FILTER_FIELDS.tagIds.optional(),
  stageIds: FILTER_FIELDS.stageIds.optional(),
  statuses: FILTER_FIELDS.statuses.optional(),
  sourceGroup: FILTER_FIELDS.sourceGroup.optional(),
  origin: FILTER_FIELDS.origin.optional(),
  product: FILTER_FIELDS.product.optional(),
  utmSource: FILTER_FIELDS.utmSource.optional(),
  utmMedium: FILTER_FIELDS.utmMedium.optional(),
  utmCampaign: FILTER_FIELDS.utmCampaign.optional(),
  utmContent: FILTER_FIELDS.utmContent.optional(),
  utmTerm: FILTER_FIELDS.utmTerm.optional(),
})

const FiltersSchema = FiltersObjectSchema.refine(
  (value) => !value.customStart || !value.customEnd || value.customStart <= value.customEnd,
  { message: 'A data inicial precisa ser anterior à final.', path: ['customEnd'] }
)

export type DashboardFilters = z.infer<typeof FiltersObjectSchema>

const LayoutSchema = z.object({
  x: z.number().int().min(0).max(100),
  y: z.number().int().min(0).max(1000),
  w: z.number().int().min(1).max(12),
  h: z.number().int().min(1).max(12),
})
export type WidgetLayout = z.infer<typeof LayoutSchema>

const VisualOptionsSchema = z.object({
  showValues: z.boolean().optional(),
  showLegend: z.boolean().optional(),
  comparePrevious: z.boolean().optional(),
  showGoal: z.boolean().optional(),
  showProjection: z.boolean().optional(),
  showBusinessDaysProjection: z.boolean().optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
})
export type WidgetVisualOptions = z.infer<typeof VisualOptionsSchema>

const DashboardInputSchema = z.object({
  name: z.string().trim().min(1, 'Informe o nome do painel.').max(120, 'O nome do painel pode ter até 120 caracteres.'),
  description: z.string().trim().max(500, 'A descrição pode ter até 500 caracteres.').nullable().optional(),
  pipelineIds: uuidList.optional(),
  defaultFilters: FiltersSchema.optional(),
  isDefault: z.boolean().optional(),
})
export type DashboardInput = z.input<typeof DashboardInputSchema>

const WidgetFieldsSchema = z.object({
  title: z.string().trim().min(1, 'Informe o título do widget.').max(120, 'O título pode ter até 120 caracteres.'),
  description: z.string().trim().max(500, 'A descrição pode ter até 500 caracteres.').nullable().optional(),
  metric: z.enum(METRIC_KEYS),
  dimension: z.enum(DIMENSION_KEYS).nullable().optional(),
  timeBasis: z.enum(TIME_BASIS_KEYS),
  aggregation: z.enum(AGGREGATION_KEYS),
  visualization: z.enum(VISUALIZATION_KEYS),
  filters: FiltersSchema.optional(),
  visualOptions: VisualOptionsSchema.optional(),
  goal: z.number().finite().min(0).max(MAX_MONEY_VALUE).nullable().optional(),
  layout: LayoutSchema.optional(),
})
const WidgetCreateSchema = WidgetFieldsSchema.extend({ dashboardId: uuidSchema })
const WidgetUpdateSchema = WidgetFieldsSchema.partial()
export type WidgetInput = z.input<typeof WidgetCreateSchema>

const GoalNumbersSchema = z.object({
  leads: z.number().int('A meta de oportunidades precisa ser um número inteiro.').min(0, 'A meta não pode ser negativa.').max(1_000_000_000),
  sales: z.number().int('A meta de vendas precisa ser um número inteiro.').min(0, 'A meta não pode ser negativa.').max(1_000_000_000),
  revenue: z.number().finite().min(0, 'A meta não pode ser negativa.').max(MAX_MONEY_VALUE, 'Valor alto demais.'),
  annualRevenue: z.number().finite().min(0, 'A meta não pode ser negativa.').max(MAX_MONEY_VALUE, 'Valor alto demais.'),
})
const GoalKeySchema = z.object({
  pipelineId: uuidSchema.nullable(),
  month: z.number().int().min(1).max(12),
  year: z.number().int().min(2000).max(2100),
})

// ─── Tipos públicos ──────────────────────────────────────────────────────────

export type {
  DashboardFunnel,
  DashboardOverviewData,
  DashboardOverviewStage,
  DashboardUser,
  SellerActual,
} from '@/lib/actions/dashboard-overview'

export type ActionErrorCode = 'unauthenticated' | 'forbidden' | 'not_found' | 'invalid' | 'failed'
export interface ActionResult {
  error?: string
  /** Tipo do erro, para as rotas da API escolherem o status HTTP. */
  code?: ActionErrorCode
}

export interface DashboardTemplate {
  key: string
  name: string
  description: string
  defaultWidgets: WidgetDraft[]
}

export interface WidgetDraft {
  title: string
  description?: string
  metric: MetricKey
  dimension: DimensionKey
  time_basis: TimeBasisKey
  aggregation: AggregationKey
  visualization: VisualizationKey
  filters?: DashboardFilters
  visual_options?: WidgetVisualOptions
  goal?: number | null
  layout?: WidgetLayout
}

export type DashboardWidgetResolved = DashboardWidget & {
  parsedFilters: DashboardFilters
  parsedLayout: WidgetLayout
  parsedVisualOptions: WidgetVisualOptions
}

export interface DashboardRecord {
  id: string
  type: 'deal' | 'lead' | 'activity' | 'deal_activity'
  title: string
  contact: string | null
  email: string | null
  phone: string | null
  pipeline: string | null
  stage: string | null
  owner: string | null
  value: number | null
  status: string | null
  origin: string | null
  utmSource: string | null
  product: string | null
  createdAt: string | null
  eventAt: string | null
}

export interface MetricPoint {
  label: string
  value: number
  secondary?: number
}

export interface WidgetMetricResult {
  widgetId: string
  value: number
  previousValue: number | null
  formattedValue: string
  unit: 'number' | 'currency' | 'percent' | 'days' | 'minutes'
  series: MetricPoint[]
  records: DashboardRecord[]
  goal: number | null
  projection: number | null
  businessDaysProjection: number | null
  attainment: number | null
}

export interface DashboardBuilderData {
  dashboards: Dashboard[]
  /** null quando não foi possível ler/criar os painéis (o resumo continua funcionando). */
  activeDashboard: Dashboard | null
  widgets: DashboardWidgetResolved[]
  widgetResults: Record<string, WidgetMetricResult>
  overview: DashboardOverviewData
  templates: DashboardTemplate[]
  pipelines: (Pipeline & { stages: PipelineStage[] })[]
  users: DashboardUser[]
  tags: TagRow[]
  options: {
    origins: string[]
    products: string[]
    sourceGroups: string[]
    utmSources: string[]
    utmMediums: string[]
    utmCampaigns: string[]
    utmContents: string[]
    utmTerms: string[]
  }
  viewer: { userId: string; isAdmin: boolean }
  /** Filtros efetivamente aplicados (já validados). */
  query: OverviewQuery
  range: DayRange
  /** Meta do mês do período (só para admin; null = sem meta salva). */
  goal: DashboardGoal | null
  /** Mês ao qual a meta se refere; null quando o período não é um mês. */
  goalPeriod: GoalPeriod | null
}

export interface DashboardGoal {
  leads: number
  sales: number
  revenue: number
  annualRevenue: number
}

export interface DashboardGoalEntry extends DashboardGoal {
  month: number
  year: number
  pipelineId: string | null
}

// ─── Modelos de painel ───────────────────────────────────────────────────────

const DEFAULT_FILTERS: DashboardFilters = {
  period: '30d',
  statuses: ['open', 'won', 'lost'],
}

const DEFAULT_LAYOUT: WidgetLayout = { x: 0, y: 0, w: 3, h: 2 }

/**
 * O painel padrão de todo workspace é o primeiro modelo da lista ('crm').
 * O banco garante no máximo um padrão por workspace (marcar um desmarca os
 * outros; apagar o padrão promove o próximo pela ordem).
 */
const DEFAULT_TEMPLATE_KEY = 'crm'

const METRIC_UNITS: Record<MetricKey, WidgetMetricResult['unit']> = {
  total_leads: 'number',
  deal_count: 'number',
  deal_value: 'currency',
  new_deals: 'number',
  open_deals: 'number',
  won_deals: 'number',
  lost_deals: 'number',
  conversion_rate: 'percent',
  avg_ticket: 'currency',
  avg_sales_cycle: 'days',
  activities_completed: 'number',
  calls_done: 'number',
  connections_done: 'number',
  meetings_scheduled: 'number',
  meetings_done: 'number',
  no_show: 'number',
  reschedules: 'number',
  whatsapp_messages: 'number',
  emails_sent: 'number',
  tasks_done: 'number',
}

/**
 * Métricas sem dado de origem no CRM (não existe marcação de no-show, reagendamento
 * nem de ligação atendida). Ficam aceitas para widgets antigos, mas não contam nada
 * e saíram dos modelos.
 */
const METRICS_WITHOUT_SOURCE: ReadonlySet<MetricKey> = new Set<MetricKey>(['no_show', 'reschedules', 'connections_done'])

const TEMPLATES: DashboardTemplate[] = [
  {
    key: 'crm',
    name: 'Dashboard CRM',
    description: 'Painel operacional com vendas, agendamentos, reuniões e produtividade.',
    defaultWidgets: [
      widget('Valor de vendas por data de criação', 'deal_value', 'none', 'deal_created_at', 'sum', 'line', 4, 3, { statuses: ['won'] }),
      widget('Valor de vendas por data do ganho', 'deal_value', 'none', 'deal_won_at', 'sum', 'bar', 4, 3, { statuses: ['won'] }),
      widget('Reuniões realizadas por usuário', 'meetings_done', 'user', 'activity_completed_at', 'count', 'bar', 4, 3),
      widget('Valor total de vendas', 'deal_value', 'none', 'deal_won_at', 'sum', 'kpi', 2, 2, { statuses: ['won'] }),
      widget('Reuniões agendadas', 'meetings_scheduled', 'none', 'activity_completed_at', 'count', 'kpi', 2, 2),
      widget('Reuniões realizadas', 'meetings_done', 'none', 'activity_completed_at', 'count', 'kpi', 2, 2),
      widget('Tarefas concluídas', 'tasks_done', 'none', 'activity_completed_at', 'count', 'kpi', 2, 2),
      widget('Quantidade de vendas', 'won_deals', 'none', 'deal_won_at', 'count', 'kpi', 2, 2),
      widget('Negócios trabalhados', 'deal_count', 'user', 'last_interaction_at', 'count', 'kpi', 2, 2),
      widget('Valor de vendas por usuário', 'deal_value', 'user', 'deal_won_at', 'sum', 'table', 4, 3, { statuses: ['won'] }),
      widget('Vendas por usuário', 'won_deals', 'user', 'deal_won_at', 'count', 'table', 4, 3),
      widget('Valor em aberto por etapa', 'deal_value', 'stage', 'deal_created_at', 'sum', 'table', 4, 3, { statuses: ['open'] }),
      widget('Produtividade do time', 'activities_completed', 'user', 'activity_completed_at', 'count', 'table', 6, 3),
      widget('Ligações por usuário', 'calls_done', 'user', 'activity_completed_at', 'count', 'table', 6, 3),
    ],
  },
  {
    key: 'paid_media',
    name: 'Mídia Paga',
    description: 'Negócios, reuniões, vendas, receita e campanhas vindas de mídia paga.',
    defaultWidgets: [
      widget('Reuniões realizadas por usuário', 'meetings_done', 'user', 'activity_completed_at', 'count', 'bar', 4, 3, { sourceGroup: 'Mídia paga' }),
      widget('Novos negócios por campanha', 'new_deals', 'utm_campaign', 'deal_created_at', 'count', 'bar', 4, 3, { sourceGroup: 'Mídia paga' }),
      widget('Reuniões de mídia paga por etapa', 'meetings_done', 'stage', 'activity_completed_at', 'count', 'bar', 4, 3, { sourceGroup: 'Mídia paga' }),
      widget('Novos negócios de mídia paga', 'new_deals', 'none', 'deal_created_at', 'count', 'kpi', 2, 2, { sourceGroup: 'Mídia paga' }),
      widget('Novos negócios Google Ads', 'new_deals', 'none', 'deal_created_at', 'count', 'kpi', 2, 2, { utmSource: 'google' }),
      widget('Novos negócios Facebook Ads', 'new_deals', 'none', 'deal_created_at', 'count', 'kpi', 2, 2, { utmSource: 'facebook' }),
      widget('Reuniões agendadas de mídia paga', 'meetings_scheduled', 'none', 'activity_completed_at', 'count', 'kpi', 2, 2, { sourceGroup: 'Mídia paga' }),
      widget('Reuniões realizadas de mídia paga', 'meetings_done', 'none', 'activity_completed_at', 'count', 'kpi', 2, 2, { sourceGroup: 'Mídia paga' }),
      widget('Vendas de mídia paga', 'won_deals', 'none', 'deal_won_at', 'count', 'kpi', 2, 2, { sourceGroup: 'Mídia paga' }),
      widget('Receita de mídia paga', 'deal_value', 'none', 'deal_won_at', 'sum', 'kpi', 2, 2, { sourceGroup: 'Mídia paga', statuses: ['won'] }),
      widget('Novos negócios por criativo', 'new_deals', 'utm_content', 'deal_created_at', 'count', 'table', 4, 3, { sourceGroup: 'Mídia paga' }),
      widget('Novos negócios por público', 'new_deals', 'utm_medium', 'deal_created_at', 'count', 'table', 4, 3, { sourceGroup: 'Mídia paga' }),
    ],
  },
  {
    key: 'pipeline_overview',
    name: 'Visão Geral do Funil',
    description: 'Funil, receita, conversão e negócios em aberto.',
    defaultWidgets: [
      widget('Novos leads', 'total_leads', 'none', 'deal_created_at', 'count', 'kpi', 2, 2),
      widget('Novas oportunidades', 'new_deals', 'none', 'deal_created_at', 'count', 'kpi', 2, 2),
      widget('Negócios abertos', 'open_deals', 'none', 'deal_created_at', 'count', 'kpi', 2, 2),
      widget('Valor em aberto', 'deal_value', 'none', 'deal_created_at', 'sum', 'kpi', 2, 2, { statuses: ['open'] }),
      widget('Negócios por etapa', 'deal_count', 'stage', 'deal_created_at', 'count', 'funnel', 4, 3),
      widget('Valor por etapa', 'deal_value', 'stage', 'deal_created_at', 'sum', 'bar', 4, 3),
      widget('Vendas por usuário', 'won_deals', 'user', 'deal_won_at', 'count', 'bar', 4, 3),
      widget('Negócios de maior valor', 'deal_value', 'none', 'deal_created_at', 'sum', 'list', 4, 3),
    ],
  },
  {
    key: 'traffic_sources',
    name: 'Tráfego e Origens',
    description: 'UTMs, fontes, campanhas, receita e conversão por origem.',
    defaultWidgets: [
      widget('Novos negócios por UTM Source', 'new_deals', 'utm_source', 'deal_created_at', 'count', 'bar', 4, 3),
      widget('Receita por origem', 'deal_value', 'origin', 'deal_won_at', 'sum', 'bar', 4, 3, { statuses: ['won'] }),
      widget('Vendas por campanha', 'won_deals', 'utm_campaign', 'deal_won_at', 'count', 'table', 4, 3),
      widget('Conversão por origem', 'conversion_rate', 'origin', 'deal_created_at', 'count', 'bar', 4, 3),
    ],
  },
  {
    key: 'high_ticket',
    name: 'Comercial High Ticket',
    description: 'Ticket, negociações, reuniões e oportunidades de alto valor.',
    defaultWidgets: [
      widget('Valor em negociação por etapa', 'deal_value', 'stage', 'deal_created_at', 'sum', 'bar', 4, 3, { statuses: ['open'] }),
      widget('Ticket médio', 'avg_ticket', 'none', 'deal_won_at', 'avg', 'kpi', 2, 2, { statuses: ['won'] }),
      widget('Valor em aberto por usuário', 'deal_value', 'user', 'deal_created_at', 'sum', 'table', 4, 3, { statuses: ['open'] }),
      widget('Reuniões realizadas', 'meetings_done', 'user', 'activity_completed_at', 'count', 'bar', 4, 3),
    ],
  },
  {
    key: 'low_ticket',
    name: 'Comercial Low Ticket',
    description: 'Volume, conversão rápida, origens e recuperação de oportunidades.',
    defaultWidgets: [
      widget('Volume de negócios', 'deal_count', 'none', 'deal_created_at', 'count', 'line', 4, 3),
      widget('Vendas por produto', 'won_deals', 'product', 'deal_won_at', 'count', 'bar', 4, 3),
      widget('Perdidos por motivo', 'lost_deals', 'lost_reason', 'deal_lost_at', 'count', 'table', 4, 3),
      widget('Taxa de conversão', 'conversion_rate', 'none', 'deal_created_at', 'count', 'kpi', 2, 2),
    ],
  },
  {
    key: 'sdr_productivity',
    name: 'Produtividade SDR',
    description: 'Ligações, WhatsApp, e-mails, tarefas, reuniões e negócios trabalhados.',
    defaultWidgets: [
      widget('Atividades concluídas por usuário', 'activities_completed', 'user', 'activity_completed_at', 'count', 'bar', 4, 3),
      widget('Ligações por usuário', 'calls_done', 'user', 'activity_completed_at', 'count', 'bar', 4, 3),
      widget('WhatsApps por usuário', 'whatsapp_messages', 'user', 'activity_completed_at', 'count', 'bar', 4, 3),
      widget('Produtividade do time', 'activities_completed', 'user', 'activity_completed_at', 'count', 'table', 4, 3),
    ],
  },
  {
    key: 'whatsapp_support',
    name: 'Atendimento WhatsApp',
    description: 'Usa as atividades de WhatsApp registradas nos negócios.',
    defaultWidgets: [
      widget('Mensagens WhatsApp', 'whatsapp_messages', 'none', 'activity_completed_at', 'count', 'kpi', 2, 2),
      widget('WhatsApp por atendente', 'whatsapp_messages', 'user', 'activity_completed_at', 'count', 'bar', 4, 3),
      widget('Vendas por origem', 'won_deals', 'origin', 'deal_won_at', 'count', 'table', 4, 3),
      widget('Follow-ups realizados', 'tasks_done', 'user', 'activity_completed_at', 'count', 'bar', 4, 3),
    ],
  },
]

function widget(
  title: string,
  metric: MetricKey,
  dimension: DimensionKey,
  time_basis: TimeBasisKey,
  aggregation: AggregationKey,
  visualization: VisualizationKey,
  w: number,
  h: number,
  filters: DashboardFilters = {}
): WidgetDraft {
  return {
    title,
    metric,
    dimension,
    time_basis,
    aggregation,
    visualization,
    filters,
    visual_options: { showValues: true, showLegend: true, comparePrevious: true, showGoal: true, showProjection: true, color: '#6366f1' },
    layout: { x: 0, y: 0, w, h },
  }
}

// ─── Auxiliares de resultado e permissão ────────────────────────────────────

function fail(code: ActionErrorCode, error: string): ActionResult {
  return { error, code }
}

function invalid(error: z.ZodError): ActionResult {
  const issue = error.issues[0]
  const message = issue?.message && /[À-ú]|^[A-Z]/.test(issue.message) && !/^(Invalid|Expected|Too|Unrecognized)/.test(issue.message)
    ? issue.message
    : `Valor inválido${issue?.path.length ? ` no campo "${issue.path.join('.')}"` : ''}.`
  return fail('invalid', message)
}

type GuardOutcome = { ok: true; ctx: SessionContext } | { ok: false; result: ActionResult }

async function adminGuard(): Promise<GuardOutcome> {
  const guard = await requireAdmin()
  if (guard.ok) return { ok: true, ctx: guard.ctx }
  return { ok: false, result: fail(guard.error === ADMIN_ONLY ? 'forbidden' : 'unauthenticated', guard.error) }
}

async function memberGuard(): Promise<GuardOutcome> {
  const guard = await requireMember()
  if (guard.ok) return { ok: true, ctx: guard.ctx }
  return { ok: false, result: fail('unauthenticated', guard.error) }
}

// ─── Painel principal ────────────────────────────────────────────────────────

export interface DashboardBuilderOptions {
  /** Filtros da tela (vêm da URL). Sem eles, vale o padrão (este mês, todos os funis). */
  query?: OverviewQuery
  /** Calcular os widgets do painel ativo (usado pela API). A tela não usa. */
  includeWidgets?: boolean
}

export async function getDashboardBuilderData(dashboardId?: string, opts: DashboardBuilderOptions = {}): Promise<DashboardBuilderData> {
  const guard = await requireMember()
  if (!guard.ok) throw new Error(guard.error)
  const { supabase, workspaceId, userId, isAdmin, defaultOwnerId } = guard.ctx

  const now = new Date()
  const locale = await getWorkspaceLocaleById(workspaceId)
  const [pipelines, users] = await Promise.all([
    getPipelinesWithStages(supabase, workspaceId),
    getWorkspaceUsers(supabase, workspaceId),
  ])

  // Os painéis salvos só alimentam os widgets da API; uma falha aqui não pode
  // derrubar o resumo da tela.
  let dashboards: Dashboard[] = []
  try {
    dashboards = await ensureDashboards(workspaceId, defaultOwnerId)
  } catch (error) {
    console.error('[dashboard] não foi possível garantir os painéis padrão', error)
  }
  const activeDashboard =
    (dashboardId ? dashboards.find((d) => d.id === dashboardId) : undefined) ??
    dashboards.find((d) => d.is_default) ??
    dashboards[0] ??
    null

  // Filtro de funil que não existe (apagado, de outro workspace ou sem acesso) vira "todos".
  const requested = opts.query ?? DEFAULT_OVERVIEW_QUERY
  const pipelineId = requested.pipelineId && pipelines.some((p) => p.id === requested.pipelineId) ? requested.pipelineId : null
  const query: OverviewQuery = { ...requested, pipelineId }
  const range = resolveOverviewRange(query, locale.timezone, now)
  const goalPeriod = goalPeriodFor(query, range, locale.timezone, now)

  const deals = await loadOverviewDeals(supabase, workspaceId, pipelineId)
  const overview = calculateOverview(deals.rows, deals.truncated, pipelines, pipelineId, range, users, now)

  const goal = isAdmin && goalPeriod
    ? await readGoal(supabase, workspaceId, pipelineId, goalPeriod.month, goalPeriod.year)
    : null

  let widgets: DashboardWidgetResolved[] = []
  let widgetResults: Record<string, WidgetMetricResult> = {}
  let tags: TagRow[] = []
  let options = EMPTY_OPTIONS
  if (opts.includeWidgets && activeDashboard) {
    const source = await getMetricSource(supabase, workspaceId, users, locale.timezone, now)
    const fmt = createFormatters(locale)
    widgets = await readWidgets(supabase, workspaceId, activeDashboard.id)
    widgetResults = Object.fromEntries(widgets.map((w) => [w.id, calculateWidget(w, activeDashboard, source, fmt, now)]))
    tags = source.tags
    options = buildOptions(source)
  }

  return {
    dashboards,
    activeDashboard,
    widgets,
    widgetResults,
    overview,
    templates: TEMPLATES,
    pipelines,
    users,
    tags,
    options,
    viewer: { userId, isAdmin },
    query,
    range,
    goal,
    goalPeriod,
  }
}

const EMPTY_OPTIONS: DashboardBuilderData['options'] = {
  origins: [],
  products: [],
  sourceGroups: [],
  utmSources: [],
  utmMediums: [],
  utmCampaigns: [],
  utmContents: [],
  utmTerms: [],
}

const OVERVIEW_DEAL_COLUMNS = 'id, value, status, stage_id, pipeline_id, owner_id, created_at, closed_at, stage_entered_at' as const

/** Todos os negócios que a pessoa pode ver (o RLS limita o Membro aos dele). */
async function loadOverviewDeals(supabase: Db, workspaceId: string, pipelineId: string | null): Promise<{ rows: OverviewDeal[]; truncated: boolean }> {
  const result = await fetchAllRows<OverviewDeal>((from, to) => {
    let query = supabase.from('deals').select(OVERVIEW_DEAL_COLUMNS).eq('workspace_id', workspaceId)
    if (pipelineId) query = query.eq('pipeline_id', pipelineId)
    return query.order('created_at', { ascending: true }).order('id', { ascending: true }).range(from, to)
  })
  if (result.error) {
    console.error('[dashboard] leitura de negócios', result.error)
    throw new Error('Não foi possível carregar os negócios do painel.')
  }
  return { rows: result.data, truncated: result.truncated }
}

// ─── Painéis salvos (criação idempotente) ───────────────────────────────────

async function readDashboards(supabase: Db, workspaceId: string, fresh = false): Promise<Dashboard[]> {
  let query = supabase.from('dashboards').select('*').eq('workspace_id', workspaceId)
  // Releitura logo depois de gravar: o Next 14 memoiza GETs idênticos dentro da
  // mesma renderização e devolveria a lista antiga (vazia). Este filtro é sempre
  // verdadeiro (id é chave primária), mas muda a URL e força a ida ao banco.
  if (fresh) query = query.not('id', 'is', null)
  const { data, error } = await query
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true })
    .order('id', { ascending: true })
  if (error) throw new Error(toUserMessage(error, 'Não foi possível carregar os painéis.'))
  return data ?? []
}

/**
 * Cria os painéis de modelo que faltam. Usa upsert que ignora conflito em
 * (workspace_id, template_key): duas visitas ao mesmo tempo não duplicam nada,
 * e só quem de fato inseriu o painel cria os widgets dele.
 */
async function insertTemplateDashboards(
  supabase: Db,
  workspaceId: string,
  createdBy: string,
  templates: DashboardTemplate[],
  opts: { markDefault: boolean; pipelineIds?: string[]; defaultFilters?: DashboardFilters }
): Promise<{ id: string; template_key: string | null }[]> {
  if (templates.length === 0) return []
  const pipelineIds = opts.pipelineIds ?? []
  const rows = templates.map((template) => ({
    workspace_id: workspaceId,
    name: template.name,
    description: template.description,
    template_key: template.key,
    pipeline_ids: pipelineIds,
    default_filters: { ...(opts.defaultFilters ?? DEFAULT_FILTERS), pipelineIds } as Json,
    is_default: opts.markDefault && template.key === DEFAULT_TEMPLATE_KEY,
    sort_order: Math.max(0, TEMPLATES.findIndex((t) => t.key === template.key)),
    created_by: createdBy,
  }))

  const { data, error } = await supabase
    .from('dashboards')
    .upsert(rows, { onConflict: 'workspace_id,template_key', ignoreDuplicates: true })
    .select('id, template_key')
  if (error) throw new Error(toUserMessage(error, 'Não foi possível criar os painéis.'))

  const inserted = data ?? []
  const widgetRows = inserted.flatMap((dashboard) => {
    const template = TEMPLATES.find((t) => t.key === dashboard.template_key)
    if (!template) return []
    return template.defaultWidgets.map((w, index) => ({
      workspace_id: workspaceId,
      dashboard_id: dashboard.id,
      title: w.title,
      description: w.description ?? null,
      metric: w.metric,
      dimension: w.dimension,
      time_basis: w.time_basis,
      aggregation: w.aggregation,
      visualization: w.visualization,
      filters: (w.filters ?? {}) as Json,
      visual_options: (w.visual_options ?? {}) as Json,
      goal: w.goal ?? null,
      layout: (w.layout ?? DEFAULT_LAYOUT) as Json,
      sort_order: index,
    }))
  })

  if (widgetRows.length > 0) {
    const { error: widgetsError } = await supabase.from('dashboard_widgets').insert(widgetRows)
    if (widgetsError) {
      // Não deixa painel sem widgets: desfaz e tenta de novo na próxima visita.
      await supabase.from('dashboards').delete().eq('workspace_id', workspaceId).in('id', inserted.map((d) => d.id))
      throw new Error(toUserMessage(widgetsError, 'Não foi possível criar os widgets dos painéis.'))
    }
  }
  return inserted
}

/**
 * Garante exatamente um painel padrão. O banco já impede mais de um; aqui só
 * cobrimos o caso de nenhum (marcar um desmarca os outros pelo gatilho).
 */
async function ensureSingleDefault(supabase: Db, workspaceId: string, list: Dashboard[]): Promise<Dashboard[]> {
  if (list.length === 0) return list
  const defaults = list.filter((d) => d.is_default)
  if (defaults.length === 1) return list

  const target = list.find((d) => d.template_key === DEFAULT_TEMPLATE_KEY) ?? defaults[0] ?? list[0]
  const { error } = await supabase
    .from('dashboards')
    .update({ is_default: true })
    .eq('workspace_id', workspaceId)
    .eq('id', target.id)
  if (error) console.error('[dashboard] não foi possível marcar o painel padrão', error)

  return list.map((d) => ({ ...d, is_default: d.id === target.id }))
}

/**
 * Cria os painéis de modelo que faltam. Roda com service role porque o banco só
 * deixa admin gravar painéis, e a primeira visita pode ser de um Membro. Quem
 * chama já validou a sessão (requireMember) e o workspace vem SEMPRE do contexto
 * do servidor, nunca do cliente.
 */
async function ensureDashboards(workspaceId: string, createdBy: string): Promise<Dashboard[]> {
  const supabase = createServiceClient()
  const existing = await readDashboards(supabase, workspaceId)

  // Os modelos só são criados quando o workspace ainda não tem nenhum painel
  // (primeira visita). Se o admin apagou um painel de modelo, ele não volta
  // sozinho na próxima visita. A criação dos 8 é um único insert (tudo ou nada).
  let list = existing
  if (existing.length === 0) {
    await insertTemplateDashboards(supabase, workspaceId, createdBy, TEMPLATES, { markDefault: true })
    list = await readDashboards(supabase, workspaceId, true)
  }
  return ensureSingleDefault(supabase, workspaceId, list)
}

async function readWidgets(supabase: Db, workspaceId: string, dashboardId: string): Promise<DashboardWidgetResolved[]> {
  const { data, error } = await supabase
    .from('dashboard_widgets')
    .select('*')
    .eq('workspace_id', workspaceId)
    .eq('dashboard_id', dashboardId)
    .order('sort_order', { ascending: true })
    .order('id', { ascending: true })
  if (error) throw new Error(toUserMessage(error, 'Não foi possível carregar os widgets.'))
  return (data ?? []).map(resolveWidget)
}

async function findDashboard(supabase: Db, workspaceId: string, id: string): Promise<Dashboard | null> {
  const { data } = await supabase.from('dashboards').select('*').eq('id', id).eq('workspace_id', workspaceId).maybeSingle()
  return data ?? null
}

// ─── API de painéis e widgets (só admin grava) ──────────────────────────────

export async function listDashboardTemplates(): Promise<{ templates?: DashboardTemplate[] } & ActionResult> {
  const guard = await memberGuard()
  if (!guard.ok) return guard.result
  return { templates: TEMPLATES }
}

export async function createDashboard(input: unknown): Promise<{ id?: string } & ActionResult> {
  const guard = await adminGuard()
  if (!guard.ok) return guard.result
  const parsed = DashboardInputSchema.safeParse(input)
  if (!parsed.success) return invalid(parsed.error)
  const { supabase, workspaceId, defaultOwnerId } = guard.ctx

  // Marcar como padrão desmarca os outros no próprio banco (gatilho).
  const { count } = await supabase.from('dashboards').select('id', { count: 'exact', head: true }).eq('workspace_id', workspaceId)

  const { data, error } = await supabase
    .from('dashboards')
    .insert({
      workspace_id: workspaceId,
      name: parsed.data.name,
      description: parsed.data.description || null,
      template_key: null,
      pipeline_ids: parsed.data.pipelineIds ?? [],
      default_filters: (parsed.data.defaultFilters ?? DEFAULT_FILTERS) as Json,
      is_default: parsed.data.isDefault ?? (count ?? 0) === 0,
      sort_order: count ?? 0,
      created_by: defaultOwnerId,
    })
    .select('id')
    .single()

  if (error) return fail('failed', toUserMessage(error, 'Não foi possível criar o painel.'))
  revalidatePath('/dashboard')
  return { id: data.id }
}

const TemplateInputSchema = z.object({
  templateKey: z.string().refine((key) => TEMPLATES.some((t) => t.key === key), 'Modelo não encontrado.'),
  pipelineIds: uuidList.optional(),
  defaultFilters: FiltersSchema.optional(),
})

export async function createDashboardFromTemplate(input: unknown): Promise<{ id?: string } & ActionResult> {
  const guard = await adminGuard()
  if (!guard.ok) return guard.result
  const parsed = TemplateInputSchema.safeParse(input)
  if (!parsed.success) return invalid(parsed.error)
  const { supabase, workspaceId, defaultOwnerId } = guard.ctx
  const template = TEMPLATES.find((t) => t.key === parsed.data.templateKey)
  if (!template) return fail('invalid', 'Modelo não encontrado.')

  const pipelineIds = parsed.data.pipelineIds ?? []
  if (pipelineIds.length > 0) {
    const visible = await getPipelinesWithStages(supabase, workspaceId)
    if (pipelineIds.some((id) => !visible.some((p) => p.id === id))) return fail('invalid', 'Um dos funis escolhidos não existe.')
  }

  try {
    const existing = await readDashboards(supabase, workspaceId)
    const already = existing.find((d) => d.template_key === template.key)
    if (already) return { id: already.id }
    const inserted = await insertTemplateDashboards(supabase, workspaceId, defaultOwnerId, [template], {
      markDefault: !existing.some((d) => d.is_default),
      pipelineIds,
      defaultFilters: parsed.data.defaultFilters,
    })
    const id = inserted[0]?.id ?? (await readDashboards(supabase, workspaceId, true)).find((d) => d.template_key === template.key)?.id
    if (!id) return fail('failed', 'Não foi possível criar o painel.')
    revalidatePath('/dashboard')
    return { id }
  } catch (error) {
    return fail('failed', error instanceof Error ? error.message : 'Não foi possível criar o painel.')
  }
}

export async function updateDashboard(id: string, input: unknown): Promise<ActionResult> {
  const guard = await adminGuard()
  if (!guard.ok) return guard.result
  if (!uuidSchema.safeParse(id).success) return fail('not_found', 'Painel não encontrado.')
  const parsed = DashboardInputSchema.partial().safeParse(input)
  if (!parsed.success) return invalid(parsed.error)
  const { supabase, workspaceId } = guard.ctx

  if (!(await findDashboard(supabase, workspaceId, id))) return fail('not_found', 'Painel não encontrado.')

  const update: Database['public']['Tables']['dashboards']['Update'] = {}
  if (parsed.data.name !== undefined) update.name = parsed.data.name
  if (parsed.data.description !== undefined) update.description = parsed.data.description || null
  if (parsed.data.pipelineIds !== undefined) update.pipeline_ids = parsed.data.pipelineIds
  if (parsed.data.defaultFilters !== undefined) update.default_filters = parsed.data.defaultFilters as Json
  if (parsed.data.isDefault !== undefined) update.is_default = parsed.data.isDefault
  if (Object.keys(update).length === 0) return fail('invalid', 'Nada para atualizar.')

  const { data, error } = await supabase.from('dashboards').update(update).eq('id', id).eq('workspace_id', workspaceId).select('id')
  if (error) return fail('failed', toUserMessage(error, 'Não foi possível salvar o painel.'))
  if (!data || data.length === 0) return fail('not_found', 'Painel não encontrado.')
  revalidatePath('/dashboard')
  return {}
}

export async function deleteDashboard(id: string): Promise<ActionResult> {
  const guard = await adminGuard()
  if (!guard.ok) return guard.result
  if (!uuidSchema.safeParse(id).success) return fail('not_found', 'Painel não encontrado.')
  const { supabase, workspaceId } = guard.ctx

  const { data, error } = await supabase.from('dashboards').delete().eq('id', id).eq('workspace_id', workspaceId).select('id')
  if (error) return fail('failed', toUserMessage(error, 'Não foi possível excluir o painel.'))
  if (!data || data.length === 0) return fail('not_found', 'Painel não encontrado.')

  // Se era o padrão, o banco promove o próximo pela ordem.
  revalidatePath('/dashboard')
  return {}
}

export async function duplicateDashboard(id: string): Promise<{ id?: string } & ActionResult> {
  const guard = await adminGuard()
  if (!guard.ok) return guard.result
  if (!uuidSchema.safeParse(id).success) return fail('not_found', 'Painel não encontrado.')
  const { supabase, workspaceId, defaultOwnerId } = guard.ctx

  const dashboard = await findDashboard(supabase, workspaceId, id)
  if (!dashboard) return fail('not_found', 'Painel não encontrado.')
  const { data: widgets, error: widgetsReadError } = await supabase
    .from('dashboard_widgets')
    .select('*')
    .eq('dashboard_id', id)
    .eq('workspace_id', workspaceId)
    .order('sort_order', { ascending: true })
  if (widgetsReadError) return fail('failed', toUserMessage(widgetsReadError, 'Não foi possível duplicar o painel.'))

  const { count } = await supabase.from('dashboards').select('id', { count: 'exact', head: true }).eq('workspace_id', workspaceId)
  // A cópia não herda template_key (é único por workspace) nem o "padrão".
  const { data: created, error } = await supabase
    .from('dashboards')
    .insert({
      workspace_id: workspaceId,
      name: `${dashboard.name} (cópia)`.slice(0, 120),
      description: dashboard.description,
      template_key: null,
      pipeline_ids: dashboard.pipeline_ids,
      default_filters: sanitizeFilters(dashboard.default_filters) as Json,
      is_default: false,
      sort_order: count ?? 0,
      created_by: defaultOwnerId,
    })
    .select('id')
    .single()
  if (error) return fail('failed', toUserMessage(error, 'Não foi possível duplicar o painel.'))

  if (widgets && widgets.length > 0) {
    const { error: insertError } = await supabase.from('dashboard_widgets').insert(
      widgets.map((w, index) => ({
        workspace_id: workspaceId,
        dashboard_id: created.id,
        title: w.title,
        description: w.description,
        metric: w.metric,
        dimension: w.dimension,
        time_basis: w.time_basis,
        aggregation: w.aggregation,
        visualization: w.visualization,
        filters: sanitizeFilters(w.filters) as Json,
        visual_options: w.visual_options,
        goal: w.goal,
        layout: w.layout,
        sort_order: index,
      }))
    )
    if (insertError) {
      await supabase.from('dashboards').delete().eq('id', created.id).eq('workspace_id', workspaceId)
      return fail('failed', toUserMessage(insertError, 'Não foi possível duplicar o painel.'))
    }
  }

  revalidatePath('/dashboard')
  return { id: created.id }
}

export async function restoreDefaultDashboards(confirm: true): Promise<{ id?: string } & ActionResult> {
  if (confirm !== true) return fail('invalid', 'Confirmação necessária.')
  const guard = await adminGuard()
  if (!guard.ok) return guard.result
  const { supabase, workspaceId, defaultOwnerId } = guard.ctx

  const { error } = await supabase.from('dashboards').delete().eq('workspace_id', workspaceId)
  if (error) return fail('failed', toUserMessage(error, 'Não foi possível restaurar os painéis.'))

  try {
    await insertTemplateDashboards(supabase, workspaceId, defaultOwnerId, TEMPLATES, { markDefault: true })
    const list = await ensureSingleDefault(supabase, workspaceId, await readDashboards(supabase, workspaceId, true))
    revalidatePath('/dashboard')
    return { id: list.find((d) => d.is_default)?.id }
  } catch (e) {
    return fail('failed', e instanceof Error ? e.message : 'Não foi possível restaurar os painéis.')
  }
}

export async function createWidget(input: unknown): Promise<{ id?: string } & ActionResult> {
  const guard = await adminGuard()
  if (!guard.ok) return guard.result
  const parsed = WidgetCreateSchema.safeParse(input)
  if (!parsed.success) return invalid(parsed.error)
  const { supabase, workspaceId } = guard.ctx

  // O painel precisa ser deste workspace (a chave estrangeira sozinha só olha o id).
  if (!(await findDashboard(supabase, workspaceId, parsed.data.dashboardId))) return fail('not_found', 'Painel não encontrado.')

  const { count } = await supabase
    .from('dashboard_widgets')
    .select('id', { count: 'exact', head: true })
    .eq('workspace_id', workspaceId)
    .eq('dashboard_id', parsed.data.dashboardId)

  const { data, error } = await supabase
    .from('dashboard_widgets')
    .insert({
      workspace_id: workspaceId,
      dashboard_id: parsed.data.dashboardId,
      title: parsed.data.title,
      description: parsed.data.description || null,
      metric: parsed.data.metric,
      dimension: parsed.data.dimension ?? 'none',
      time_basis: parsed.data.timeBasis,
      aggregation: parsed.data.aggregation,
      visualization: parsed.data.visualization,
      filters: (parsed.data.filters ?? {}) as Json,
      visual_options: (parsed.data.visualOptions ?? {}) as Json,
      goal: parsed.data.goal ?? null,
      layout: (parsed.data.layout ?? DEFAULT_LAYOUT) as Json,
      sort_order: count ?? 0,
    })
    .select('id')
    .single()

  if (error) return fail('failed', toUserMessage(error, 'Não foi possível criar o widget.'))
  revalidatePath('/dashboard')
  return { id: data.id }
}

export async function updateWidget(id: string, input: unknown): Promise<ActionResult> {
  const guard = await adminGuard()
  if (!guard.ok) return guard.result
  if (!uuidSchema.safeParse(id).success) return fail('not_found', 'Widget não encontrado.')
  const parsed = WidgetUpdateSchema.safeParse(input)
  if (!parsed.success) return invalid(parsed.error)
  const { supabase, workspaceId } = guard.ctx
  const input2 = parsed.data

  const update: Database['public']['Tables']['dashboard_widgets']['Update'] = {}
  if (input2.title !== undefined) update.title = input2.title
  if (input2.description !== undefined) update.description = input2.description || null
  if (input2.metric !== undefined) update.metric = input2.metric
  if (input2.dimension !== undefined) update.dimension = input2.dimension ?? 'none'
  if (input2.timeBasis !== undefined) update.time_basis = input2.timeBasis
  if (input2.aggregation !== undefined) update.aggregation = input2.aggregation
  if (input2.visualization !== undefined) update.visualization = input2.visualization
  if (input2.filters !== undefined) update.filters = input2.filters as Json
  if (input2.visualOptions !== undefined) update.visual_options = input2.visualOptions as Json
  if (input2.goal !== undefined) update.goal = input2.goal
  if (input2.layout !== undefined) update.layout = input2.layout as Json
  if (Object.keys(update).length === 0) return fail('invalid', 'Nada para atualizar.')

  const { data, error } = await supabase.from('dashboard_widgets').update(update).eq('id', id).eq('workspace_id', workspaceId).select('id')
  if (error) return fail('failed', toUserMessage(error, 'Não foi possível salvar o widget.'))
  if (!data || data.length === 0) return fail('not_found', 'Widget não encontrado.')
  revalidatePath('/dashboard')
  return {}
}

export async function deleteWidget(id: string): Promise<ActionResult> {
  const guard = await adminGuard()
  if (!guard.ok) return guard.result
  if (!uuidSchema.safeParse(id).success) return fail('not_found', 'Widget não encontrado.')
  const { supabase, workspaceId } = guard.ctx
  const { data, error } = await supabase.from('dashboard_widgets').delete().eq('id', id).eq('workspace_id', workspaceId).select('id')
  if (error) return fail('failed', toUserMessage(error, 'Não foi possível excluir o widget.'))
  if (!data || data.length === 0) return fail('not_found', 'Widget não encontrado.')
  revalidatePath('/dashboard')
  return {}
}

export async function duplicateWidget(id: string): Promise<{ id?: string } & ActionResult> {
  const guard = await adminGuard()
  if (!guard.ok) return guard.result
  if (!uuidSchema.safeParse(id).success) return fail('not_found', 'Widget não encontrado.')
  const { supabase, workspaceId } = guard.ctx
  const { data: row } = await supabase.from('dashboard_widgets').select('*').eq('id', id).eq('workspace_id', workspaceId).maybeSingle()
  if (!row) return fail('not_found', 'Widget não encontrado.')

  const resolved = resolveWidget(row)
  return createWidget({
    dashboardId: row.dashboard_id,
    title: `${row.title} (cópia)`.slice(0, 120),
    description: row.description,
    metric: asEnum(METRIC_KEYS, row.metric, 'deal_count'),
    dimension: asEnum(DIMENSION_KEYS, row.dimension, 'none'),
    timeBasis: asEnum(TIME_BASIS_KEYS, row.time_basis, 'deal_created_at'),
    aggregation: asEnum(AGGREGATION_KEYS, row.aggregation, 'count'),
    visualization: asEnum(VISUALIZATION_KEYS, row.visualization, 'kpi'),
    filters: resolved.parsedFilters,
    visualOptions: resolved.parsedVisualOptions,
    goal: row.goal,
    layout: resolved.parsedLayout,
  })
}

export async function moveWidget(id: string, direction: 'up' | 'down'): Promise<ActionResult> {
  const guard = await adminGuard()
  if (!guard.ok) return guard.result
  if (!uuidSchema.safeParse(id).success || (direction !== 'up' && direction !== 'down')) return fail('invalid', 'Movimento inválido.')
  const { supabase, workspaceId } = guard.ctx
  const { data: current } = await supabase
    .from('dashboard_widgets')
    .select('id, dashboard_id, sort_order')
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .maybeSingle()
  if (!current) return fail('not_found', 'Widget não encontrado.')

  const { data: neighbor } = await supabase
    .from('dashboard_widgets')
    .select('id, sort_order')
    .eq('workspace_id', workspaceId)
    .eq('dashboard_id', current.dashboard_id)
    .filter('sort_order', direction === 'up' ? 'lt' : 'gt', current.sort_order)
    .order('sort_order', { ascending: direction === 'down' })
    .limit(1)
    .maybeSingle()
  if (!neighbor) return {}

  const results = await Promise.all([
    supabase.from('dashboard_widgets').update({ sort_order: neighbor.sort_order }).eq('id', current.id).eq('workspace_id', workspaceId),
    supabase.from('dashboard_widgets').update({ sort_order: current.sort_order }).eq('id', neighbor.id).eq('workspace_id', workspaceId),
  ])
  const failed = results.find((r) => r.error)
  if (failed?.error) return fail('failed', toUserMessage(failed.error, 'Não foi possível mover o widget.'))
  revalidatePath('/dashboard')
  return {}
}

export async function setWidgetOrder(widgetIds: string[]): Promise<ActionResult> {
  const guard = await adminGuard()
  if (!guard.ok) return guard.result
  const parsed = z.array(uuidSchema).max(200).safeParse(widgetIds)
  if (!parsed.success) return invalid(parsed.error)
  const { supabase, workspaceId } = guard.ctx

  const results = await Promise.all(
    parsed.data.map((id, index) =>
      supabase.from('dashboard_widgets').update({ sort_order: index }).eq('id', id).eq('workspace_id', workspaceId)
    )
  )
  const failed = results.find((r) => r.error)
  if (failed?.error) return fail('failed', toUserMessage(failed.error, 'Não foi possível reordenar os widgets.'))
  revalidatePath('/dashboard')
  return {}
}

/** Registros de um widget (qualquer painel do workspace ativo). */
export async function getWidgetRecords(widgetId: string): Promise<{ records?: DashboardRecord[] } & ActionResult> {
  const guard = await memberGuard()
  if (!guard.ok) return guard.result
  if (!uuidSchema.safeParse(widgetId).success) return fail('not_found', 'Widget não encontrado.')
  const { supabase, workspaceId } = guard.ctx

  const { data: row } = await supabase.from('dashboard_widgets').select('*').eq('id', widgetId).eq('workspace_id', workspaceId).maybeSingle()
  if (!row) return fail('not_found', 'Widget não encontrado.')
  const dashboard = await findDashboard(supabase, workspaceId, row.dashboard_id)
  if (!dashboard) return fail('not_found', 'Widget não encontrado.')

  try {
    const now = new Date()
    const locale = await getWorkspaceLocaleById(workspaceId)
    const users = await getWorkspaceUsers(supabase, workspaceId)
    const source = await getMetricSource(supabase, workspaceId, users, locale.timezone, now)
    const result = calculateWidget(resolveWidget(row), dashboard, source, createFormatters(locale), now)
    return { records: result.records }
  } catch (e) {
    return fail('failed', e instanceof Error ? e.message : 'Não foi possível calcular o widget.')
  }
}

// ─── Metas (leitura para todos, gravação só admin) ──────────────────────────

async function readGoal(supabase: Db, workspaceId: string, pipelineId: string | null, month: number, year: number): Promise<DashboardGoal | null> {
  let query = supabase.from('dashboard_goals').select('leads, sales, revenue, annual_revenue').eq('workspace_id', workspaceId).eq('month', month).eq('year', year)
  query = pipelineId ? query.eq('pipeline_id', pipelineId) : query.is('pipeline_id', null)
  const { data, error } = await query.maybeSingle()
  if (error) {
    console.error('[dashboard] leitura de meta', error)
    return null
  }
  if (!data) return null
  return {
    leads: data.leads,
    sales: data.sales,
    revenue: Number(data.revenue) || 0,
    annualRevenue: Number(data.annual_revenue) || 0,
  }
}

export async function listDashboardGoals(): Promise<{ goals: DashboardGoalEntry[]; error?: string }> {
  const guard = await requireMember()
  if (!guard.ok) return { goals: [], error: guard.error }
  const { supabase, workspaceId } = guard.ctx
  const result = await fetchAllRows((from, to) =>
    supabase
      .from('dashboard_goals')
      .select('id, month, year, pipeline_id, leads, sales, revenue, annual_revenue')
      .eq('workspace_id', workspaceId)
      .order('year', { ascending: false })
      .order('month', { ascending: false })
      .order('id', { ascending: true })
      .range(from, to)
  )
  if (result.error) return { goals: [], error: 'Não foi possível carregar as metas.' }
  return {
    goals: result.data.map((row) => ({
      month: row.month,
      year: row.year,
      pipelineId: row.pipeline_id,
      leads: row.leads,
      sales: row.sales,
      revenue: Number(row.revenue) || 0,
      annualRevenue: Number(row.annual_revenue) || 0,
    })),
  }
}

export async function getDashboardGoal(pipelineId: string | null, month: number, year: number): Promise<{ goal: DashboardGoal | null; error?: string }> {
  const parsed = GoalKeySchema.safeParse({ pipelineId, month, year })
  if (!parsed.success) return { goal: null, error: 'Mês ou funil inválido.' }
  const guard = await requireMember()
  if (!guard.ok) return { goal: null, error: guard.error }
  const { supabase, workspaceId } = guard.ctx
  return { goal: await readGoal(supabase, workspaceId, parsed.data.pipelineId, parsed.data.month, parsed.data.year) }
}

export async function saveDashboardGoal(
  pipelineId: string | null,
  month: number,
  year: number,
  goal: DashboardGoal
): Promise<ActionResult> {
  const guard = await adminGuard()
  if (!guard.ok) return guard.result
  const key = GoalKeySchema.safeParse({ pipelineId, month, year })
  if (!key.success) return fail('invalid', 'Mês ou funil inválido.')
  const numbers = GoalNumbersSchema.safeParse(goal)
  if (!numbers.success) return invalid(numbers.error)
  const { supabase, workspaceId } = guard.ctx

  if (key.data.pipelineId) {
    const { data: pipeline } = await supabase.from('pipelines').select('id').eq('id', key.data.pipelineId).eq('workspace_id', workspaceId).maybeSingle()
    if (!pipeline) return fail('not_found', 'Funil não encontrado.')
  }

  // A coluna pipeline_id é anulável e NULL não conflita em UNIQUE: por isso
  // procura primeiro e depois atualiza ou insere.
  let existingQuery = supabase.from('dashboard_goals').select('id').eq('workspace_id', workspaceId).eq('month', key.data.month).eq('year', key.data.year)
  existingQuery = key.data.pipelineId ? existingQuery.eq('pipeline_id', key.data.pipelineId) : existingQuery.is('pipeline_id', null)
  const { data: existing, error: readError } = await existingQuery.maybeSingle()
  if (readError) return fail('failed', toUserMessage(readError, 'Não foi possível salvar as metas.'))

  const payload = {
    workspace_id: workspaceId,
    pipeline_id: key.data.pipelineId,
    month: key.data.month,
    year: key.data.year,
    leads: numbers.data.leads,
    sales: numbers.data.sales,
    revenue: roundToCents(numbers.data.revenue),
    annual_revenue: roundToCents(numbers.data.annualRevenue),
  }

  const { error } = existing
    ? await supabase.from('dashboard_goals').update(payload).eq('id', existing.id).eq('workspace_id', workspaceId)
    : await supabase.from('dashboard_goals').insert(payload)

  if (error) return fail('failed', toUserMessage(error, 'Não foi possível salvar as metas.'))
  revalidatePath('/dashboard')
  return {}
}

// ─── Leituras de apoio ───────────────────────────────────────────────────────

async function getPipelinesWithStages(supabase: Db, workspaceId: string): Promise<(Pipeline & { stages: PipelineStage[] })[]> {
  const pipelinesResult = await fetchAllRows<Pipeline>((from, to) =>
    supabase.from('pipelines').select('*').eq('workspace_id', workspaceId)
      .order('created_at', { ascending: true }).order('id', { ascending: true }).range(from, to)
  )
  if (pipelinesResult.error) throw new Error('Não foi possível carregar os funis.')
  const pipelines = pipelinesResult.data
  if (pipelines.length === 0) return []

  const stagesResult = await fetchByIds<PipelineStage>(pipelines.map((p) => p.id), (ids, from, to) =>
    supabase.from('pipeline_stages').select('*').in('pipeline_id', ids)
      .order('pipeline_id', { ascending: true }).order('order_index', { ascending: true }).order('id', { ascending: true }).range(from, to)
  )
  if (stagesResult.error) throw new Error('Não foi possível carregar as etapas dos funis.')

  return pipelines.map((p) => ({
    ...p,
    stages: stagesResult.data.filter((s) => s.pipeline_id === p.id).sort((a, b) => a.order_index - b.order_index),
  }))
}

async function getWorkspaceUsers(supabase: Db, workspaceId: string): Promise<DashboardUser[]> {
  const membersResult = await fetchAllRows<WorkspaceMemberRow>((from, to) =>
    supabase.from('workspace_members').select('*').eq('workspace_id', workspaceId)
      .order('user_id', { ascending: true }).range(from, to)
  )
  const members = membersResult.data
  if (members.length === 0) return []
  const profilesResult = await fetchByIds<ProfileRow>(members.map((m) => m.user_id), (ids, from, to) =>
    supabase.from('profiles').select('*').in('id', ids).order('id', { ascending: true }).range(from, to)
  )
  const names = new Map(profilesResult.data.map((p) => [p.id, p.full_name]))
  return members.map((m) => ({
    id: m.user_id,
    name: names.get(m.user_id)?.trim() || 'Usuário sem nome',
    role: m.role,
  }))
}

// ─── Widgets (API) ───────────────────────────────────────────────────────────

interface MetricSource {
  deals: DealRow[]
  dealById: Map<string, DealRow>
  leads: LeadRow[]
  leadById: Map<string, LeadRow>
  activities: ActivityRow[]
  dealActivities: DealActivityRow[]
  lastInteractionByDeal: Map<string, string>
  pipelines: Pipeline[]
  stages: PipelineStage[]
  tags: TagRow[]
  tagIdsByDeal: Map<string, string[]>
  users: DashboardUser[]
  timezone: string
  today: string
}

async function getMetricSource(supabase: Db, workspaceId: string, users: DashboardUser[], timezone: string, now: Date): Promise<MetricSource> {
  const [masters, deals, leads, activities, dealActivities, pipelines, tags, dealTags] = await Promise.all([
    loadMasterNames(workspaceId),
    fetchAllRows<DealRow>((from, to) => supabase.from('deals').select('*').eq('workspace_id', workspaceId).order('id', { ascending: true }).range(from, to)),
    fetchAllRows<LeadRow>((from, to) => supabase.from('leads').select('*').eq('workspace_id', workspaceId).order('id', { ascending: true }).range(from, to)),
    fetchAllRows<ActivityRow>((from, to) => supabase.from('activities').select('*').eq('workspace_id', workspaceId).order('id', { ascending: true }).range(from, to)),
    fetchAllRows<DealActivityRow>((from, to) => supabase.from('deal_activities').select('*').eq('workspace_id', workspaceId).order('id', { ascending: true }).range(from, to)),
    fetchAllRows<Pipeline>((from, to) => supabase.from('pipelines').select('*').eq('workspace_id', workspaceId).order('id', { ascending: true }).range(from, to)),
    fetchAllRows<TagRow>((from, to) => supabase.from('tags').select('*').eq('workspace_id', workspaceId).order('name', { ascending: true }).order('id', { ascending: true }).range(from, to)),
    fetchAllRows<DealTagRow>((from, to) => supabase.from('deal_tags').select('*').eq('workspace_id', workspaceId).order('deal_id', { ascending: true }).order('tag_id', { ascending: true }).range(from, to)),
  ])
  const failed = [deals, leads, activities, dealActivities, pipelines, tags, dealTags].find((r) => r.error)
  if (failed) {
    console.error('[dashboard] leitura dos dados dos widgets', failed.error)
    throw new Error('Não foi possível carregar os dados do painel.')
  }

  const stages = await fetchByIds<PipelineStage>(pipelines.data.map((p) => p.id), (ids, from, to) =>
    supabase.from('pipeline_stages').select('*').in('pipeline_id', ids).order('id', { ascending: true }).range(from, to)
  )
  if (stages.error) throw new Error('Não foi possível carregar as etapas dos funis.')

  const lastInteractionByDeal = new Map<string, string>()
  for (const activity of dealActivities.data) {
    const at = activity.completed_at ?? activity.created_at
    const current = lastInteractionByDeal.get(activity.deal_id)
    if (!current || at > current) lastInteractionByDeal.set(activity.deal_id, at)
  }
  const tagIdsByDeal = new Map<string, string[]>()
  for (const dt of dealTags.data) tagIdsByDeal.set(dt.deal_id, [...(tagIdsByDeal.get(dt.deal_id) ?? []), dt.tag_id])

  return {
    deals: deals.data,
    dealById: new Map(deals.data.map((d) => [d.id, d])),
    leads: leads.data,
    leadById: new Map(leads.data.map((l) => [l.id, l])),
    activities: activities.data,
    dealActivities: dealActivities.data,
    lastInteractionByDeal,
    pipelines: pipelines.data,
    stages: stages.data,
    tags: tags.data,
    tagIdsByDeal,
    // Só para dar nome ao que o login mestre fez; na lista de vendedores ele não entra.
    users: [...users, ...masters.map((m) => ({ ...m, role: 'admin' }))],
    timezone,
    today: todayKey(timezone, now),
  }
}

function previousKeys(keys: { fromKey: string; toKey: string }): { fromKey: string; toKey: string } {
  const days = diffInDays(keys.fromKey, keys.toKey) + 1
  return { fromKey: addDays(keys.fromKey, -days), toKey: addDays(keys.fromKey, -1) }
}

function calculateWidget(widgetRow: DashboardWidgetResolved, dashboard: Dashboard, source: MetricSource, fmt: Formatters, now: Date): WidgetMetricResult {
  const filters = { ...sanitizeFilters(dashboard.default_filters), ...widgetRow.parsedFilters }
  const keys = periodToDayKeys(filters.period ?? '30d', source.today, filters.customStart, filters.customEnd)
  const current = keys ? toDayRange(keys, source.timezone) : null
  const previous = keys ? toDayRange(previousKeys(keys), source.timezone) : null
  const currentData = calculateWidgetForRange(widgetRow, filters, source, current)
  const previousData = previous ? calculateWidgetForRange(widgetRow, filters, source, previous) : null
  const elapsed = getElapsedRatio(current, now)
  const businessRatio = getBusinessDayElapsedRatio(keys, source.today)
  const goal = widgetRow.goal
  const unit = METRIC_UNITS[asEnum(METRIC_KEYS, widgetRow.metric, 'deal_count')]

  return {
    widgetId: widgetRow.id,
    value: currentData.value,
    previousValue: previousData ? previousData.value : null,
    formattedValue: formatMetricValue(currentData.value, unit, fmt),
    unit,
    series: currentData.series,
    records: currentData.records,
    goal,
    projection: elapsed > 0 ? currentData.value / elapsed : null,
    businessDaysProjection: businessRatio > 0 ? currentData.value / businessRatio : null,
    attainment: goal && goal > 0 ? Math.round((currentData.value / goal) * 100) : null,
  }
}

function calculateWidgetForRange(
  widgetRow: DashboardWidgetResolved,
  filters: DashboardFilters,
  source: MetricSource,
  range: DayRange | null
): { value: number; series: MetricPoint[]; records: DashboardRecord[] } {
  const metric = asEnum(METRIC_KEYS, widgetRow.metric, 'deal_count')
  const dimension = asEnum(DIMENSION_KEYS, widgetRow.dimension, 'none')
  const aggregation = asEnum(AGGREGATION_KEYS, widgetRow.aggregation, 'count')
  const timeBasis = asEnum(TIME_BASIS_KEYS, widgetRow.time_basis, 'deal_created_at')
  const isActivityMetric = ACTIVITY_METRICS.has(metric)
  const rows = isActivityMetric
    ? getActivityRows(metric, filters, source, range)
    : getDealRows(metric, timeBasis, filters, source, range)

  const value = aggregateMetric(metric, aggregation, rows, source)
  const records = rows.slice(0, 300).map((row) => toRecord(row, source))
  const series = dimension === 'none'
    ? buildTimeSeries(rows, metric, aggregation, source)
    : buildDimensionSeries(rows, dimension, metric, aggregation, source)

  return { value, series, records }
}

const ACTIVITY_METRICS: ReadonlySet<MetricKey> = new Set<MetricKey>(['activities_completed', 'calls_done', 'connections_done', 'meetings_scheduled', 'meetings_done', 'no_show', 'reschedules', 'whatsapp_messages', 'emails_sent', 'tasks_done'])

type MetricEntity =
  | { kind: 'deal'; deal: DealRow; eventAt: string | null }
  | { kind: 'lead'; lead: LeadRow; eventAt: string | null }
  | { kind: 'activity'; activity: ActivityRow; eventAt: string | null }
  | { kind: 'deal_activity'; activity: DealActivityRow; eventAt: string | null }

function getDealRows(metric: MetricKey, timeBasis: TimeBasisKey, filters: DashboardFilters, source: MetricSource, range: DayRange | null): MetricEntity[] {
  if (metric === 'total_leads') {
    return source.leads
      .filter((lead) => isInstantInRange(lead.created_at, range))
      .filter((lead) => leadMatchesFilters(lead, filters))
      .map((lead) => ({ kind: 'lead' as const, lead, eventAt: lead.created_at }))
  }

  // Conversão tem uma definição só no app inteiro: ganhos ÷ (ganhos + perdidos)
  // FECHADOS no período (igual ao cartão da tela), qualquer que seja a base gravada no widget.
  return source.deals
    .filter((deal) => dealMatchesMetric(deal, metric))
    .filter((deal) => dealMatchesFilters(deal, filters, source))
    .map((deal) => ({ kind: 'deal' as const, deal, eventAt: metric === 'conversion_rate' ? deal.closed_at : getDealEventDate(deal, timeBasis, source) }))
    .filter((row) => isInstantInRange(row.eventAt, range))
}

function getActivityRows(metric: MetricKey, filters: DashboardFilters, source: MetricSource, range: DayRange | null): MetricEntity[] {
  if (METRICS_WITHOUT_SOURCE.has(metric)) return []

  const dealActivityRows = source.dealActivities
    .filter((activity) => activityMetricMatches(activity.activity_type, metric))
    .filter((activity) => metric === 'meetings_scheduled' ? !activity.completed_at : !!activity.completed_at)
    .map((activity) => ({ kind: 'deal_activity' as const, activity, eventAt: activity.completed_at ?? activity.due_date ?? activity.created_at }))
    .filter((row) => isInstantInRange(row.eventAt, range))
    .filter((row) => activityMatchesFilters(row, filters, source))

  const legacyRows = source.activities
    .filter((activity) => legacyActivityMetricMatches(activity.type, metric))
    .map((activity) => ({ kind: 'activity' as const, activity, eventAt: activity.occurred_at }))
    .filter((row) => isInstantInRange(row.eventAt, range))
    .filter((row) => activityMatchesFilters(row, filters, source))

  return [...dealActivityRows, ...legacyRows]
}

function dealMatchesMetric(deal: DealRow, metric: MetricKey): boolean {
  if (metric === 'won_deals') return deal.status === 'won'
  if (metric === 'lost_deals') return deal.status === 'lost'
  if (metric === 'open_deals') return deal.status === 'open'
  if (metric === 'conversion_rate') return deal.status === 'won' || deal.status === 'lost'
  return true
}

function dealMatchesFilters(deal: DealRow, filters: DashboardFilters, source: MetricSource): boolean {
  if (filters.pipelineIds?.length && !filters.pipelineIds.includes(deal.pipeline_id)) return false
  if (filters.userIds?.length && !filters.userIds.includes(deal.owner_id)) return false
  if (filters.statuses?.length && !(filters.statuses as readonly string[]).includes(deal.status)) return false
  if (filters.stageIds?.length && !filters.stageIds.includes(deal.stage_id)) return false
  if (filters.origin && deal.acquisition_channel !== filters.origin) return false
  if (filters.product && deal.product_name !== filters.product) return false
  if (filters.utmSource && deal.utm_source !== filters.utmSource) return false
  if (filters.utmMedium && deal.utm_medium !== filters.utmMedium) return false
  if (filters.utmCampaign && deal.utm_campaign !== filters.utmCampaign) return false
  if (filters.utmContent && deal.utm_content !== filters.utmContent) return false
  if (filters.utmTerm && deal.utm_term !== filters.utmTerm) return false
  if (filters.sourceGroup && getSourceGroup(deal) !== filters.sourceGroup) return false
  if (filters.tagIds?.length) {
    const dealTagIds = source.tagIdsByDeal.get(deal.id) ?? []
    if (!filters.tagIds.some((id) => dealTagIds.includes(id))) return false
  }
  return true
}

function leadMatchesFilters(lead: LeadRow, filters: DashboardFilters): boolean {
  if (filters.userIds?.length && !filters.userIds.includes(lead.owner_id)) return false
  if (filters.origin && lead.origin !== filters.origin) return false
  if (filters.utmSource && lead.utm_source !== filters.utmSource) return false
  if (filters.utmMedium && lead.utm_medium !== filters.utmMedium) return false
  if (filters.utmCampaign && lead.utm_campaign !== filters.utmCampaign) return false
  if (filters.utmContent && lead.utm_content !== filters.utmContent) return false
  if (filters.utmTerm && lead.utm_term !== filters.utmTerm) return false
  return true
}

function activityMatchesFilters(row: Extract<MetricEntity, { kind: 'activity' | 'deal_activity' }>, filters: DashboardFilters, source: MetricSource): boolean {
  const deal = row.kind === 'deal_activity' ? source.dealById.get(row.activity.deal_id) ?? null : null
  const userId = row.kind === 'deal_activity' ? row.activity.completed_by : row.activity.author_id
  if (filters.userIds?.length && (!userId || !filters.userIds.includes(userId))) return false
  if (deal && !dealMatchesFilters(deal, filters, source)) return false
  return true
}

function activityMetricMatches(type: string, metric: MetricKey): boolean {
  if (metric === 'activities_completed') return true
  if (metric === 'calls_done') return type === 'call'
  if (metric === 'meetings_scheduled' || metric === 'meetings_done') return type === 'meeting'
  if (metric === 'whatsapp_messages') return type === 'whatsapp'
  if (metric === 'emails_sent') return type === 'email'
  if (metric === 'tasks_done') return type === 'task'
  return false
}

function legacyActivityMetricMatches(type: string, metric: MetricKey): boolean {
  if (metric === 'activities_completed') return true
  if (metric === 'calls_done') return type === 'call'
  if (metric === 'meetings_scheduled' || metric === 'meetings_done') return type === 'meeting'
  if (metric === 'emails_sent') return type === 'email'
  return false
}

function aggregateMetric(metric: MetricKey, aggregation: AggregationKey, rows: MetricEntity[], source: MetricSource): number {
  if (metric === 'conversion_rate') {
    const dealRows = rows.filter((row): row is Extract<MetricEntity, { kind: 'deal' }> => row.kind === 'deal')
    const won = dealRows.filter((row) => row.deal.status === 'won').length
    return dealRows.length > 0 ? Math.round((won / dealRows.length) * 1000) / 10 : 0
  }

  if (metric === 'avg_ticket') {
    const values = rows.map((row) => getEntityMoney(row)).filter((v): v is number => v !== null)
    return values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : 0
  }

  if (metric === 'avg_sales_cycle') {
    const cycles = rows
      .filter((row): row is Extract<MetricEntity, { kind: 'deal' }> => row.kind === 'deal')
      .filter((row) => row.deal.closed_at)
      .map((row) => (new Date(row.deal.closed_at ?? row.deal.created_at).getTime() - new Date(row.deal.created_at).getTime()) / DAY_MS)
    return averageOrNull(cycles) ?? 0
  }

  // Atividade vale 1 (contagem); negócio e lead valem o próprio valor (nulo = 0).
  const values = rows.map((row) => getEntityMoney(row) ?? (row.kind === 'activity' || row.kind === 'deal_activity' ? 1 : 0))
  void source
  if (aggregation === 'sum') return values.reduce((sum, v) => sum + v, 0)
  if (aggregation === 'avg') return values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : 0
  if (aggregation === 'min') return values.length ? Math.min(...values) : 0
  if (aggregation === 'max') return values.length ? Math.max(...values) : 0
  return rows.length
}

function getEntityMoney(row: MetricEntity): number | null {
  if (row.kind === 'deal') return row.deal.value
  if (row.kind === 'lead') return row.lead.estimated_value
  return null
}

function buildDimensionSeries(rows: MetricEntity[], dimension: DimensionKey, metric: MetricKey, aggregation: AggregationKey, source: MetricSource): MetricPoint[] {
  const groups = new Map<string, MetricEntity[]>()
  for (const row of rows) {
    const label = getDimensionLabel(row, dimension, source)
    const group = groups.get(label)
    if (group) group.push(row)
    else groups.set(label, [row])
  }

  return Array.from(groups.entries())
    .map(([label, group]) => ({ label, value: aggregateMetric(metric, aggregation, group, source) }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 12)
}

function buildTimeSeries(rows: MetricEntity[], metric: MetricKey, aggregation: AggregationKey, source: MetricSource): MetricPoint[] {
  const groups = new Map<string, MetricEntity[]>()
  for (const row of rows) {
    const key = row.eventAt ? toDayKey(row.eventAt, source.timezone) : 'Sem data'
    const group = groups.get(key)
    if (group) group.push(row)
    else groups.set(key, [row])
  }

  return Array.from(groups.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, group]) => ({
      label: key === 'Sem data' ? key : `${key.slice(8, 10)}/${key.slice(5, 7)}`,
      value: aggregateMetric(metric, aggregation, group, source),
    }))
}

function getDimensionLabel(row: MetricEntity, dimension: DimensionKey, source: MetricSource): string {
  const deal = row.kind === 'deal'
    ? row.deal
    : row.kind === 'deal_activity'
    ? source.dealById.get(row.activity.deal_id) ?? null
    : null
  const lead = row.kind === 'lead' ? row.lead : deal?.lead_id ? source.leadById.get(deal.lead_id) ?? null : null

  if (dimension === 'user') {
    const userId = row.kind === 'deal' ? row.deal.owner_id : row.kind === 'lead' ? row.lead.owner_id : row.kind === 'activity' ? row.activity.author_id : row.activity.completed_by
    if (!userId) return 'Sem responsável'
    return source.users.find((u) => u.id === userId)?.name ?? 'Ex-membro'
  }
  if (dimension === 'pipeline') return source.pipelines.find((p) => p.id === deal?.pipeline_id)?.name ?? 'Sem funil'
  if (dimension === 'stage') return source.stages.find((s) => s.id === deal?.stage_id)?.name ?? 'Sem etapa'
  if (dimension === 'origin') return deal?.acquisition_channel ?? lead?.origin ?? 'Sem origem'
  if (dimension === 'source_group') return deal ? getSourceGroup(deal) : 'Sem grupo'
  if (dimension === 'tag') {
    const firstTagId = deal ? source.tagIdsByDeal.get(deal.id)?.[0] : undefined
    return source.tags.find((t) => t.id === firstTagId)?.name ?? 'Sem etiqueta'
  }
  if (dimension === 'product') return deal?.product_name ?? 'Sem produto'
  if (dimension === 'utm_source') return deal?.utm_source ?? lead?.utm_source ?? 'Sem UTM'
  if (dimension === 'utm_medium') return deal?.utm_medium ?? lead?.utm_medium ?? 'Sem UTM'
  if (dimension === 'utm_campaign') return deal?.utm_campaign ?? lead?.utm_campaign ?? 'Sem campanha'
  if (dimension === 'utm_content') return deal?.utm_content ?? lead?.utm_content ?? 'Sem criativo'
  if (dimension === 'utm_term') return deal?.utm_term ?? lead?.utm_term ?? 'Sem termo'
  if (dimension === 'lost_reason') return deal?.lost_reason ?? 'Sem motivo'
  if (dimension === 'activity_type') {
    if (row.kind === 'activity') return row.activity.type
    if (row.kind === 'deal_activity') return row.activity.activity_type
  }
  return 'Total'
}

function toRecord(row: MetricEntity, source: MetricSource): DashboardRecord {
  const userName = (id: string | null | undefined) => (id ? source.users.find((u) => u.id === id)?.name ?? null : null)
  if (row.kind === 'lead') {
    return {
      id: row.lead.id,
      type: 'lead',
      title: row.lead.name,
      contact: row.lead.name,
      email: row.lead.email,
      phone: row.lead.phone,
      pipeline: null,
      stage: null,
      owner: userName(row.lead.owner_id),
      value: row.lead.estimated_value,
      status: row.lead.status,
      origin: row.lead.origin,
      utmSource: row.lead.utm_source,
      product: null,
      createdAt: row.lead.created_at,
      eventAt: row.eventAt,
    }
  }

  if (row.kind === 'activity') {
    const activityLead = row.activity.lead_id ? source.leadById.get(row.activity.lead_id) ?? null : null
    return {
      id: row.activity.id,
      type: 'activity',
      title: row.activity.title,
      contact: activityLead?.name ?? null,
      email: activityLead?.email ?? null,
      phone: activityLead?.phone ?? null,
      pipeline: null,
      stage: null,
      owner: userName(row.activity.author_id),
      value: activityLead?.estimated_value ?? null,
      status: activityLead?.status ?? null,
      origin: activityLead?.origin ?? null,
      utmSource: activityLead?.utm_source ?? null,
      product: null,
      createdAt: row.activity.created_at,
      eventAt: row.eventAt,
    }
  }

  const deal = row.kind === 'deal' ? row.deal : source.dealById.get(row.activity.deal_id) ?? null
  const lead = deal?.lead_id ? source.leadById.get(deal.lead_id) ?? null : null
  return {
    id: row.kind === 'deal_activity' ? row.activity.id : deal?.id ?? '',
    type: row.kind === 'deal_activity' ? 'deal_activity' : 'deal',
    title: row.kind === 'deal_activity' ? row.activity.title : deal?.title ?? 'Negócio',
    contact: lead?.name ?? null,
    email: lead?.email ?? null,
    phone: lead?.phone ?? null,
    pipeline: source.pipelines.find((p) => p.id === deal?.pipeline_id)?.name ?? null,
    stage: source.stages.find((s) => s.id === deal?.stage_id)?.name ?? null,
    owner: userName(deal?.owner_id),
    value: deal?.value ?? null,
    status: deal?.status ?? null,
    origin: deal?.acquisition_channel ?? lead?.origin ?? null,
    utmSource: deal?.utm_source ?? lead?.utm_source ?? null,
    product: deal?.product_name ?? null,
    createdAt: deal?.created_at ?? null,
    eventAt: row.eventAt,
  }
}

/** Data que posiciona o negócio no período, conforme a base de tempo do widget. */
function getDealEventDate(deal: DealRow, basis: TimeBasisKey, source: MetricSource): string | null {
  if (basis === 'deal_won_at') return deal.status === 'won' ? deal.closed_at : null
  if (basis === 'deal_lost_at') return deal.status === 'lost' ? deal.closed_at : null
  if (basis === 'stage_changed_at') return deal.stage_entered_at ?? deal.created_at
  if (basis === 'last_interaction_at') return source.lastInteractionByDeal.get(deal.id) ?? deal.created_at
  return deal.created_at
}

function getSourceGroup(deal: DealRow): string {
  const text = `${deal.utm_source ?? ''} ${deal.utm_medium ?? ''} ${deal.acquisition_channel ?? ''}`.toLowerCase()
  if (text.includes('google') || text.includes('facebook') || text.includes('meta') || text.includes('cpc') || text.includes('ads')) return 'Mídia paga'
  if (text.includes('instagram') || text.includes('linkedin') || text.includes('social')) return 'Social'
  if (text.includes('partner') || text.includes('indic')) return 'Indicação'
  if (text.includes('email') || text.includes('newsletter')) return 'E-mail'
  return 'Orgânico / direto'
}

function getElapsedRatio(range: DayRange | null, now: Date): number {
  if (!range) return 1
  const start = new Date(range.gte).getTime()
  const end = new Date(range.lt).getTime()
  const total = end - start
  if (total <= 0) return 1
  const elapsed = Math.min(now.getTime(), end) - start
  return Math.max(0.05, Math.min(1, elapsed / total))
}

function countBusinessDays(fromKey: string, toKey: string): number {
  if (toKey < fromKey) return 0
  let count = 0
  for (let key = fromKey; key <= toKey; key = addDays(key, 1)) {
    const day = weekdayOf(key)
    if (day !== 0 && day !== 6) count += 1
  }
  return count
}

function getBusinessDayElapsedRatio(keys: { fromKey: string; toKey: string } | null, today: string): number {
  if (!keys) return 1
  const total = countBusinessDays(keys.fromKey, keys.toKey)
  if (total === 0) return 1
  const elapsed = countBusinessDays(keys.fromKey, today < keys.toKey ? today : keys.toKey)
  return Math.max(0.05, Math.min(1, elapsed / total))
}

function formatMetricValue(value: number, unit: WidgetMetricResult['unit'], fmt: Formatters): string {
  if (unit === 'currency') return fmt.currencyValue(value)
  if (unit === 'percent') return `${fmt.number(value, 1)}%`
  if (unit === 'days') {
    const days = fmt.number(value, 1)
    return `${days} ${Math.abs(value - 1) < 0.05 ? 'dia' : 'dias'}`
  }
  if (unit === 'minutes') return `${fmt.number(value)} min`
  return fmt.number(value, 1)
}

// ─── Leitura segura de JSON salvo ────────────────────────────────────────────

function isRecord(value: Json | undefined): value is { [key: string]: Json | undefined } {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function asEnum<T extends string>(allowed: readonly T[], value: string | null | undefined, fallback: T): T {
  return value && (allowed as readonly string[]).includes(value) ? (value as T) : fallback
}

/**
 * Filtros gravados no banco passam por aqui antes do uso: campo inválido é
 * descartado (em vez de derrubar o painel, como acontecia com tagIds: "abc").
 */
function sanitizeFilters(value: Json): DashboardFilters {
  if (!isRecord(value)) return {}
  const clean: Record<string, unknown> = {}
  for (const [key, schema] of Object.entries(FILTER_FIELDS)) {
    const parsed = schema.safeParse(value[key])
    if (parsed.success) clean[key] = parsed.data
  }
  if (typeof clean.customStart === 'string' && typeof clean.customEnd === 'string' && clean.customStart > clean.customEnd) {
    delete clean.customStart
    delete clean.customEnd
  }
  const result = FiltersObjectSchema.safeParse(clean)
  return result.success ? result.data : {}
}

function parseLayout(value: Json): WidgetLayout {
  const parsed = LayoutSchema.safeParse(value)
  return parsed.success ? parsed.data : DEFAULT_LAYOUT
}

function parseVisualOptions(value: Json): WidgetVisualOptions {
  const parsed = VisualOptionsSchema.safeParse(value)
  return parsed.success ? parsed.data : {}
}

function resolveWidget(row: DashboardWidget): DashboardWidgetResolved {
  return {
    ...row,
    parsedFilters: sanitizeFilters(row.filters),
    parsedLayout: parseLayout(row.layout),
    parsedVisualOptions: parseVisualOptions(row.visual_options),
  }
}

function buildOptions(source: MetricSource): DashboardBuilderData['options'] {
  const deals = source.deals
  return {
    origins: unique([...deals.map((d) => d.acquisition_channel), ...source.leads.map((l) => l.origin)]),
    products: unique(deals.map((d) => d.product_name)),
    sourceGroups: unique(deals.map(getSourceGroup)),
    utmSources: unique([...deals.map((d) => d.utm_source), ...source.leads.map((l) => l.utm_source)]),
    utmMediums: unique([...deals.map((d) => d.utm_medium), ...source.leads.map((l) => l.utm_medium)]),
    utmCampaigns: unique([...deals.map((d) => d.utm_campaign), ...source.leads.map((l) => l.utm_campaign)]),
    utmContents: unique([...deals.map((d) => d.utm_content), ...source.leads.map((l) => l.utm_content)]),
    utmTerms: unique([...deals.map((d) => d.utm_term), ...source.leads.map((l) => l.utm_term)]),
  }
}

function unique(values: (string | null | undefined)[]): string[] {
  return Array.from(new Set(values.filter((v): v is string => Boolean(v)))).sort((a, b) => a.localeCompare(b, 'pt-BR'))
}
