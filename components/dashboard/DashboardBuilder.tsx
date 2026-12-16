'use client'

import React, { useEffect, useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { format as formatDate } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import { AlertTriangle, ArrowRight, CalendarIcon, ChevronDown, Loader2, Settings2, Target } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Calendar } from '@/components/ui/calendar'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useFormatters } from '@/components/providers/workspace-locale-provider'
import {
  getDashboardGoal,
  listDashboardGoals,
  saveDashboardGoal,
  type DashboardBuilderData,
  type DashboardFunnel,
  type DashboardGoal,
  type DashboardGoalEntry,
  type DashboardOverviewStage,
} from '@/lib/actions/dashboard'
import {
  ALL_PIPELINES,
  OVERVIEW_PERIODS,
  PERIOD_LABELS,
  overviewQueryToSearch,
  type OverviewPeriod,
  type OverviewQuery,
} from '@/lib/actions/dashboard-period'
import { endOfMonth } from '@/lib/utils/locale'
import { formatMoneyInput, parseMoneyInput } from '@/lib/utils/money'
import { cn } from '@/lib/utils/cn'
import type { Formatters } from '@/lib/utils/locale'

export type DashboardTab = 'comercial' | 'atendimento' | 'meta'

const TABS: { value: DashboardTab; label: string }[] = [
  { value: 'comercial', label: 'Comercial' },
  { value: 'atendimento', label: 'Atendimento' },
  { value: 'meta', label: 'Meta Ads' },
]

interface DashboardBuilderProps {
  data: DashboardBuilderData
  /** Aba aberta (vem da URL: ?aba=). */
  tab?: DashboardTab
  /** Conteúdo das abas Atendimento e Meta Ads (montado no servidor). */
  tabContent?: React.ReactNode
  /** Blocos extras de vendas, abaixo do resumo comercial. */
  salesInsights?: React.ReactNode
}

type FunnelView = 'bars' | 'funnel' | 'pipeline'

const MONTHS = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
]

const FUNNEL_VIEW_KEY = 'pipeflow-dashboard-funnel-view'

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

function monthRange(month: number, year: number): { from: string; to: string } {
  const from = `${year}-${pad2(month)}-01`
  return { from, to: endOfMonth(from) }
}

function daysLabel(fmt: Formatters, value: number): string {
  const text = fmt.number(value, 1)
  return `${text} ${text === '1' ? 'dia' : 'dias'}`
}

export function DashboardBuilder({ data, tab = 'comercial', tabContent, salesInsights }: DashboardBuilderProps) {
  const router = useRouter()
  const fmt = useFormatters()
  const [isPending, startTransition] = useTransition()
  const [goalsOpen, setGoalsOpen] = useState(false)
  const { overview, query, viewer, goal, goalPeriod } = data

  function hrefFor(next: OverviewQuery, nextTab: DashboardTab) {
    const search = new URLSearchParams(overviewQueryToSearch(next).replace(/^\?/, ''))
    if (nextTab !== 'comercial') search.set('aba', nextTab)
    const text = search.toString()
    return `/dashboard${text ? `?${text}` : ''}`
  }

  function navigate(next: OverviewQuery, nextTab: DashboardTab = tab) {
    startTransition(() => {
      router.push(hrefFor(next, nextTab), { scroll: false })
    })
  }

  const pipelineItems = useMemo(
    () => [
      { value: ALL_PIPELINES, label: 'Todos os funis' },
      ...data.pipelines.map((pipeline) => ({ value: pipeline.id, label: pipeline.name })),
    ],
    [data.pipelines]
  )

  const goalMonthLabel = goalPeriod ? `${MONTHS[goalPeriod.month - 1]} de ${goalPeriod.year}` : null
  const showGoals = viewer.isAdmin && goalPeriod !== null

  return (
    <div className="-m-5 min-h-[calc(100vh-4rem)] overflow-x-hidden bg-bunker px-4 py-6 text-geyser sm:px-5 lg:-m-8 lg:px-8">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-brand-light">Indicadores</p>
          <h1 className="mt-1 text-[28px] font-bold tracking-[-0.03em] text-[rgb(var(--pf-heading))]">Dashboard</h1>
          <p className="mt-1 text-sm text-slate">
            {tab === 'atendimento'
              ? 'Velocidade e volume do atendimento no período escolhido.'
              : tab === 'meta'
                ? 'Investimento e resultado das campanhas da Meta, ligados às vendas do CRM.'
                : viewer.isAdmin
                  ? 'Números de vendas do workspace no período escolhido.'
                  : 'Seus números de vendas no período escolhido.'}
          </p>
        </div>
        {viewer.isAdmin && tab === 'comercial' && (
          <Button variant="secondary" size="sm" onClick={() => setGoalsOpen(true)}>
            <Settings2 className="h-4 w-4" />
            Configurar metas
          </Button>
        )}
      </header>

      <nav aria-label="Abas do painel" className="mb-6 flex gap-1 overflow-x-auto border-b border-[rgb(var(--pf-line)/0.09)]">
        {TABS.map((item) => {
          const active = item.value === tab
          return (
            <button
              key={item.value}
              type="button"
              aria-current={active ? 'page' : undefined}
              disabled={isPending}
              onClick={() => navigate(query, item.value)}
              className={cn(
                '-mb-px whitespace-nowrap border-b-2 px-4 py-2.5 text-[13.5px] font-medium transition-colors',
                active ? 'border-brand-light text-[rgb(var(--pf-heading))]' : 'border-transparent text-slate hover:text-geyser'
              )}
            >
              {item.label}
            </button>
          )
        })}
      </nav>

      <div className="space-y-6">
        <section className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-[20px] font-semibold tracking-[-0.02em] text-[rgb(var(--pf-heading))]">Visão geral</h2>
            <p className="mt-1 text-sm text-slate">
              De {fmt.date(data.range.fromKey)} a {fmt.date(data.range.toKey)}
              {isPending && (
                <span className="ml-2 inline-flex items-center gap-1 text-brand-light">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                  Atualizando...
                </span>
              )}
            </p>
          </div>
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-end">
            <FilterField label="Período">
              <DatePickerPopover
                query={query}
                disabled={isPending}
                onChange={(period, range) =>
                  navigate({ period, from: range?.from, to: range?.to, pipelineId: query.pipelineId })
                }
              />
            </FilterField>
            {tab !== 'atendimento' && (
            <FilterField label="Funil">
              <Select
                items={pipelineItems}
                value={query.pipelineId ?? ALL_PIPELINES}
                disabled={isPending}
                onValueChange={(value) => {
                  if (typeof value !== 'string') return
                  navigate({ ...query, pipelineId: value === ALL_PIPELINES ? null : value })
                }}
              >
                <SelectTrigger className="w-full sm:w-[220px]" aria-label="Funil">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {pipelineItems.map((item) => (
                    <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FilterField>
            )}
          </div>
        </section>

        {tab !== 'comercial' ? tabContent : (<>
        {!viewer.isAdmin && (
          <Notice>Você vê apenas os negócios que são seus. Os números do time ficam com os administradores.</Notice>
        )}
        {overview.truncated && (
          <Notice tone="warning">
            Este workspace tem negócios demais para somar de uma vez. Os números abaixo podem estar incompletos: escolha um funil para ver o total certo.
          </Notice>
        )}
        {viewer.isAdmin && !goalPeriod && (
          <Notice>As metas são mensais. Para comparar com a meta, escolha &quot;Este mês&quot;, &quot;Mês passado&quot; ou um mês inteiro no período personalizado.</Notice>
        )}

        <section aria-label="Métricas principais">
          <SectionTitle title="Métricas principais" />
          <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <MetricCard
              title="Novas oportunidades"
              hint="Negócios criados no período"
              value={fmt.number(overview.newOpportunities)}
              goal={showGoals ? { target: goal?.leads ?? 0, done: overview.newOpportunities, format: (v) => fmt.number(v) } : undefined}
              onDefineGoal={() => setGoalsOpen(true)}
            />
            <MetricCard
              title="Vendas"
              hint="Negócios ganhos no período"
              value={fmt.number(overview.totalSales)}
              goal={showGoals ? { target: goal?.sales ?? 0, done: overview.totalSales, format: (v) => fmt.number(v) } : undefined}
              onDefineGoal={() => setGoalsOpen(true)}
            />
            <MetricCard
              title="Faturamento"
              hint="Soma do valor das vendas do período"
              value={fmt.currencyValue(overview.revenue)}
              goal={showGoals ? { target: goal?.revenue ?? 0, done: overview.revenue, format: (v) => fmt.currencyValue(v) } : undefined}
              onDefineGoal={() => setGoalsOpen(true)}
            />
            <MetricCard
              title="Ticket médio"
              hint={overview.avgTicket === null ? 'Nenhuma venda com valor no período' : 'Faturamento ÷ vendas com valor informado'}
              value={overview.avgTicket === null ? '—' : fmt.currencyValue(overview.avgTicket)}
            />
            <MetricCard
              title="Taxa de conversão"
              hint={overview.conversionRate === null ? 'Nenhum negócio ganho ou perdido no período' : `Ganhos ÷ fechados no período (${fmt.number(overview.totalSales)} de ${fmt.number(overview.totalSales + overview.lostDeals)})`}
              value={overview.conversionRate === null ? '—' : `${fmt.number(overview.conversionRate, 1)}%`}
            />
            <MetricCard
              title="Ciclo médio de venda"
              hint={overview.avgSalesCycle === null ? 'Nenhuma venda no período' : 'Da criação ao ganho, nas vendas do período'}
              value={overview.avgSalesCycle === null ? '—' : daysLabel(fmt, overview.avgSalesCycle)}
            />
          </div>
        </section>

        {showGoals && goalPeriod && goalMonthLabel && (
          <GoalPaceSection
            goal={goal}
            goalPeriod={goalPeriod}
            monthLabel={goalMonthLabel}
            done={{ leads: overview.newOpportunities, sales: overview.totalSales, revenue: overview.revenue }}
            onDefineGoal={() => setGoalsOpen(true)}
          />
        )}

        {viewer.isAdmin && <SellerSection sellers={overview.sellerActuals} />}

        <FunnelSection funnels={overview.funnels} hasPipelines={data.pipelines.length > 0} isAdmin={viewer.isAdmin} />

        {salesInsights}
        </>)}
      </div>

      {viewer.isAdmin && (
        <GoalsModal
          open={goalsOpen}
          onOpenChange={setGoalsOpen}
          pipelines={data.pipelines}
          initialMonth={goalPeriod?.month ?? Number(fmt.today().slice(5, 7))}
          initialYear={goalPeriod?.year ?? Number(fmt.today().slice(0, 4))}
          initialPipelineId={query.pipelineId}
          currentYear={Number(fmt.today().slice(0, 4))}
          onSaved={() => router.refresh()}
          onApply={(month, year, pipelineId) => {
            const { from, to } = monthRange(month, year)
            navigate({ period: 'custom', from, to, pipelineId })
          }}
        />
      )}
    </div>
  )
}

// ─── Blocos da tela ──────────────────────────────────────────────────────────

function Notice({ children, tone = 'info' }: { children: React.ReactNode; tone?: 'info' | 'warning' }) {
  return (
    <div
      role={tone === 'warning' ? 'alert' : 'note'}
      className={cn(
        'flex items-start gap-2 rounded-xl border px-4 py-3 text-sm',
        tone === 'warning' ? 'border-amber-400/30 bg-amber-400/5 text-amber-700 dark:text-amber-200' : 'border-[rgb(var(--pf-line)/0.10)] bg-[rgb(var(--pf-surface))] text-slate'
      )}
    >
      {tone === 'warning' && <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />}
      <p>{children}</p>
    </div>
  )
}

function FilterField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex w-full flex-col gap-1.5 sm:w-auto">
      <span className="text-[12px] font-medium uppercase tracking-[0.08em] text-slate">{label}</span>
      {children}
    </div>
  )
}

function SectionTitle({ title }: { title: string }) {
  return <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate">{title}</h3>
}

interface CardGoal {
  target: number
  done: number
  format: (value: number) => string
}

function MetricCard({
  title,
  hint,
  value,
  goal,
  onDefineGoal,
}: {
  title: string
  hint: string
  value: string
  goal?: CardGoal
  onDefineGoal?: () => void
}) {
  const hasGoal = goal !== undefined && goal.target > 0
  const progress = hasGoal ? (goal.done / goal.target) * 100 : 0
  return (
    <article
      className="card-glow relative min-h-[144px] rounded-[20px] p-5 transition-all duration-200"
      style={{
        background: 'linear-gradient(180deg, rgb(var(--pf-surface)) 0%, rgb(var(--pf-bg-soft)) 100%)',
        border: '1px solid rgb(var(--pf-line)/0.09)',
        boxShadow: '0 12px 32px rgba(0,0,0,0.14)',
      }}
    >
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-medium text-slate">{title}</p>
          <p className="mt-3 break-words text-[28px] font-bold leading-9 tracking-[-0.04em] text-[rgb(var(--pf-heading))] sm:text-[32px] sm:leading-10">{value}</p>
          <p className="mt-1 text-xs text-slate">{hint}</p>
          {goal !== undefined && (
            hasGoal ? (
              <p className="mt-2 text-xs text-slate">
                Meta: <span className="font-semibold text-geyser">{goal.format(goal.target)}</span>
              </p>
            ) : (
              <p className="mt-2 text-xs text-slate">
                Sem meta.{' '}
                {onDefineGoal && (
                  <button type="button" onClick={onDefineGoal} className="font-semibold text-brand-light underline-offset-2 hover:underline focus-visible:underline focus-visible:outline-none">
                    Definir meta
                  </button>
                )}
              </p>
            )
          )}
        </div>
        {hasGoal && <SemiCircleProgress value={progress} />}
      </div>
    </article>
  )
}

function SemiCircleProgress({ value }: { value: number }) {
  const fmt = useFormatters()
  const normalized = Math.max(0, Math.min(100, value))
  const radius = 34
  const circumference = Math.PI * radius
  const offset = circumference - (normalized / 100) * circumference

  return (
    <div className="flex shrink-0 flex-col items-center" aria-label={`${fmt.number(value)}% da meta`}>
      <svg width="92" height="54" viewBox="0 0 92 54" aria-hidden="true">
        <path d="M12 46a34 34 0 0 1 68 0" fill="none" stroke="rgb(var(--pf-ink)/.1)" strokeWidth="10" strokeLinecap="round" />
        <path d="M12 46a34 34 0 0 1 68 0" fill="none" stroke="rgb(var(--pf-brand-light))" strokeWidth="10" strokeLinecap="round" strokeDasharray={circumference} strokeDashoffset={offset} />
      </svg>
      <span className="-mt-2 text-xs font-semibold text-geyser">{fmt.number(value)}%</span>
    </div>
  )
}

function GoalPaceSection({
  goal,
  goalPeriod,
  monthLabel,
  done,
  onDefineGoal,
}: {
  goal: DashboardGoal | null
  goalPeriod: NonNullable<DashboardBuilderData['goalPeriod']>
  monthLabel: string
  done: { leads: number; sales: number; revenue: number }
  onDefineGoal: () => void
}) {
  const fmt = useFormatters()
  const hasAnyGoal = !!goal && (goal.leads > 0 || goal.sales > 0 || goal.revenue > 0)
  const elapsedDays = goalPeriod.totalDays - goalPeriod.remainingDays
  const monthPct = Math.round((elapsedDays / goalPeriod.totalDays) * 100)

  const cards = [
    { key: 'sales', label: 'Vendas', target: goal?.sales ?? 0, done: done.sales, format: (v: number) => fmt.number(v, 1), color: 'rgb(var(--pf-brand-light))', rgb: '76,195,151' },
    { key: 'revenue', label: 'Faturamento', target: goal?.revenue ?? 0, done: done.revenue, format: (v: number) => fmt.currencyValue(v), color: '#4FD1C5', rgb: '79,209,197' },
    { key: 'leads', label: 'Novas oportunidades', target: goal?.leads ?? 0, done: done.leads, format: (v: number) => fmt.number(v, 1), color: '#818CF8', rgb: '129,140,248' },
  ]

  return (
    <section aria-label="Ritmo para bater as metas">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <SectionTitle title={`Ritmo para bater as metas · ${monthLabel}`} />
          {!goalPeriod.isCurrentMonth && (
            <p className="mt-1 text-xs text-slate">
              {goalPeriod.isClosed ? 'Mês encerrado: resultado final comparado com a meta.' : 'Este mês ainda não começou.'}
            </p>
          )}
        </div>
        {goalPeriod.isCurrentMonth && <MonthArc pct={monthPct} remainingDays={goalPeriod.remainingDays} />}
      </div>

      {!hasAnyGoal ? (
        <div className="flex flex-col items-start gap-3 rounded-[20px] border border-[rgb(var(--pf-line)/0.09)] bg-[rgb(var(--pf-surface))] p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <Target className="mt-0.5 h-5 w-5 shrink-0 text-brand-light" aria-hidden />
            <p className="text-sm text-slate">Nenhuma meta definida para {monthLabel.toLowerCase()} neste filtro de funil.</p>
          </div>
          <Button size="sm" onClick={onDefineGoal}>Definir metas</Button>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-3">
          {cards.map((card) => {
            if (card.target <= 0) {
              return (
                <article key={card.key} className="rounded-[20px] border border-[rgb(var(--pf-line)/0.09)] bg-[rgb(var(--pf-surface))] p-6">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate">{card.label}</p>
                  <p className="mt-3 text-sm text-slate">Sem meta para este mês.</p>
                </article>
              )
            }
            const missing = Math.max(0, card.target - card.done)
            let rate: string
            let rateSuffix = ''
            if (missing === 0) rate = 'Meta batida'
            else if (goalPeriod.isClosed) rate = `Faltaram ${card.format(missing)}`
            else {
              rate = card.format(missing / Math.max(1, goalPeriod.remainingDays))
              rateSuffix = 'por dia'
            }
            return (
              <PaceMetricCard
                key={card.key}
                label={card.label}
                rate={rate}
                suffix={rateSuffix}
                progress={(card.done / card.target) * 100}
                doneStr={card.format(card.done)}
                goalStr={card.format(card.target)}
                color={card.color}
                rgb={card.rgb}
              />
            )
          })}
        </div>
      )}
    </section>
  )
}

function MonthArc({ pct, remainingDays }: { pct: number; remainingDays: number }) {
  const r = 17
  const circ = 2 * Math.PI * r
  const offset = circ - (Math.min(100, Math.max(0, pct)) / 100) * circ
  return (
    <div className="flex items-center gap-2.5 rounded-full py-1 pl-1 pr-3.5" style={{ background: 'rgb(var(--pf-line)/0.04)', border: '1px solid rgb(var(--pf-line)/0.08)' }}>
      <div className="relative flex items-center justify-center">
        <svg width="44" height="44" viewBox="0 0 44 44" style={{ transform: 'rotate(-90deg)' }} aria-hidden>
          <circle cx="22" cy="22" r={r} fill="none" stroke="rgb(var(--pf-line)/0.10)" strokeWidth="3.5" />
          <circle cx="22" cy="22" r={r} fill="none" stroke="rgb(var(--pf-brand-light))" strokeWidth="3.5" strokeLinecap="round" strokeDasharray={circ} strokeDashoffset={offset} />
        </svg>
        <span className="absolute text-[9px] font-bold text-brand-light">{pct}%</span>
      </div>
      <div>
        <p className="text-[12px] font-semibold leading-none text-[rgb(var(--pf-heading))]">{remainingDays} {remainingDays === 1 ? 'dia' : 'dias'}</p>
        <p className="mt-1 text-[10px] leading-none text-slate">{remainingDays === 1 ? 'restante no mês (hoje)' : 'restantes no mês, contando hoje'}</p>
      </div>
    </div>
  )
}

function PaceMetricCard({
  label, rate, suffix, progress, doneStr, goalStr, color, rgb,
}: {
  label: string; rate: string; suffix: string; progress: number
  doneStr: string; goalStr: string; color: string; rgb: string
}) {
  const fmt = useFormatters()
  const normalized = Math.min(100, Math.max(0, progress))
  const r = 26
  const circ = 2 * Math.PI * r
  const offset = circ - (normalized / 100) * circ

  return (
    <article className="relative overflow-hidden rounded-[20px] p-6" style={{ background: 'linear-gradient(160deg, rgb(var(--pf-surface)) 0%, rgb(var(--pf-bg-soft)) 100%)', border: '1px solid rgb(var(--pf-line)/0.09)' }}>
      <div className="absolute inset-x-0 top-0 h-[2px]" style={{ background: `rgba(${rgb},0.65)` }} />
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate">{label}</p>
          <div className="mt-3 flex flex-wrap items-baseline gap-1.5">
            <span className="text-[24px] font-bold leading-tight tracking-[-0.03em] text-[rgb(var(--pf-heading))]">{rate}</span>
            {suffix && <span className="text-[12px] font-medium text-slate">{suffix}</span>}
          </div>
        </div>
        <div className="relative flex flex-shrink-0 items-center justify-center" style={{ width: 64, height: 64 }}>
          <svg width="64" height="64" viewBox="0 0 64 64" style={{ transform: 'rotate(-90deg)' }} aria-hidden>
            <circle cx="32" cy="32" r={r} fill="none" stroke="rgb(var(--pf-ink)/0.06)" strokeWidth="5" />
            <circle cx="32" cy="32" r={r} fill="none" stroke={color} strokeWidth="5" strokeLinecap="round" strokeDasharray={circ} strokeDashoffset={offset} style={{ transition: 'stroke-dashoffset 0.8s cubic-bezier(.4,0,.2,1)' }} />
          </svg>
          <span className="absolute text-[13px] font-bold leading-none" style={{ color }}>{fmt.number(progress)}%</span>
        </div>
      </div>
      <div className="mt-5 flex items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.09em] text-slate">Atual</p>
          <p className="mt-1 truncate text-[14px] font-bold leading-none" style={{ color }}>{doneStr}</p>
        </div>
        <div className="min-w-0 text-right">
          <p className="text-[10px] font-semibold uppercase tracking-[0.09em] text-slate">Meta</p>
          <p className="mt-1 truncate text-[13px] font-semibold leading-none text-geyser">{goalStr}</p>
        </div>
      </div>
      <div className="relative mt-3 h-2 w-full overflow-hidden rounded-full" style={{ background: 'rgb(var(--pf-line)/0.07)' }}>
        <div className="h-full rounded-full" style={{ width: `${normalized}%`, background: `rgba(${rgb},0.9)`, transition: 'width 0.8s cubic-bezier(.4,0,.2,1)' }} />
      </div>
    </article>
  )
}

function getInitials(name: string): string {
  const parts = name.replace(/[^A-Za-z0-9À-ÖØ-öø-ÿ\s]/g, ' ').trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}

function SellerSection({ sellers }: { sellers: DashboardBuilderData['overview']['sellerActuals'] }) {
  const fmt = useFormatters()
  const hasData = sellers.some((s) => s.sales > 0 || s.opportunities > 0)

  return (
    <section aria-label="Resultado por vendedor" className="overflow-hidden rounded-[20px]" style={{ background: 'rgb(var(--pf-surface))', border: '1px solid rgb(var(--pf-line)/0.09)' }}>
      <div className="px-5 py-4" style={{ borderBottom: '1px solid rgb(var(--pf-line)/0.07)' }}>
        <p className="text-[14px] font-semibold text-[rgb(var(--pf-heading))]">Resultado por vendedor</p>
        <p className="mt-0.5 text-xs text-slate">Pelo responsável de cada negócio, no período escolhido.</p>
      </div>

      {!hasData ? (
        <p className="px-5 py-8 text-center text-sm text-slate">Nenhuma venda ou oportunidade no período.</p>
      ) : (
        <>
          <div className="hidden grid-cols-[1fr_90px_130px_120px] gap-x-5 px-5 py-2.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-slate sm:grid" style={{ background: 'rgb(var(--pf-line)/0.02)', borderBottom: '1px solid rgb(var(--pf-line)/0.06)' }}>
            <span>Vendedor</span>
            <span className="text-right">Vendas</span>
            <span className="text-right">Faturamento</span>
            <span className="text-right">Oportunidades</span>
          </div>
          <ul className="divide-y divide-[rgb(var(--pf-line)/0.06)]">
            {sellers.map((seller, index) => {
              const isLeader = index === 0 && seller.sales > 0 && !seller.isFormer
              return (
                <li key={seller.id} className="grid grid-cols-3 items-center gap-x-4 gap-y-2 px-5 py-4 sm:grid-cols-[1fr_90px_130px_120px] sm:gap-x-5">
                  <div className="col-span-3 flex min-w-0 items-center gap-3 sm:col-span-1">
                    <div
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-bold"
                      style={isLeader ? { background: 'rgb(var(--pf-brand-light)/0.16)', color: 'rgb(var(--pf-brand-light))', border: '1px solid rgb(var(--pf-brand-light)/0.32)' } : { background: 'rgb(var(--pf-line)/0.07)', color: 'rgb(var(--pf-line)/0.85)' }}
                    >
                      {seller.isFormer ? '—' : getInitials(seller.name)}
                    </div>
                    <p className="truncate text-[13.5px] font-semibold text-[rgb(var(--pf-heading))]">
                      {seller.name}
                      {isLeader && <span className="ml-1.5 text-xs font-medium text-brand-light">Líder</span>}
                    </p>
                  </div>
                  <SellerValue label="Vendas" value={fmt.number(seller.sales)} strong />
                  <SellerValue label="Faturamento" value={fmt.currencyValue(seller.revenue)} strong />
                  <SellerValue label="Oportunidades" value={fmt.number(seller.opportunities)} />
                </li>
              )
            })}
          </ul>
        </>
      )}
    </section>
  )
}

function SellerValue({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="min-w-0 sm:text-right">
      <p className="text-[10px] font-semibold uppercase tracking-[0.06em] text-slate sm:hidden">{label}</p>
      <p className={cn('mt-0.5 truncate tabular-nums sm:mt-0', strong ? 'text-[13.5px] font-bold text-brand-light' : 'text-[13px] font-semibold text-geyser')}>{value}</p>
    </div>
  )
}

// ─── Funil ───────────────────────────────────────────────────────────────────

function FunnelSection({ funnels, hasPipelines, isAdmin }: { funnels: DashboardFunnel[]; hasPipelines: boolean; isAdmin: boolean }) {
  const [view, setView] = useState<FunnelView>('bars')

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(FUNNEL_VIEW_KEY)
      if (saved === 'bars' || saved === 'funnel' || saved === 'pipeline') setView(saved)
    } catch {
      // Sem acesso ao armazenamento: fica a visão padrão.
    }
  }, [])

  function changeView(value: FunnelView) {
    setView(value)
    try {
      window.localStorage.setItem(FUNNEL_VIEW_KEY, value)
    } catch {
      // Preferência só da sessão.
    }
  }

  return (
    <section aria-label="Distribuição por etapa">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <SectionTitle title="Distribuição por etapa" />
          <p className="mt-1 text-sm text-slate">
            Etapas abertas: negócios que estão nelas agora. Ganho e perdido: negócios fechados no período.
          </p>
        </div>
        {funnels.length > 0 && (
          <div className="flex rounded-xl p-1" role="group" aria-label="Forma de exibição" style={{ background: 'rgb(var(--pf-surface))', border: '1px solid rgb(var(--pf-line)/0.09)' }}>
            {([
              { key: 'bars', label: 'Barras' },
              { key: 'funnel', label: 'Funil' },
              { key: 'pipeline', label: 'Etapas' },
            ] as const).map((option) => (
              <button
                key={option.key}
                type="button"
                aria-pressed={view === option.key}
                onClick={() => changeView(option.key)}
                className={cn(
                  'rounded-[10px] px-3 py-1.5 text-xs font-semibold transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[rgb(var(--pf-brand-light)/0.6)]',
                  view === option.key ? 'bg-primary text-white' : 'text-slate hover:bg-[rgb(var(--pf-line)/0.06)] hover:text-geyser'
                )}
              >
                {option.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {funnels.length === 0 ? (
        <div className="mt-3 rounded-[20px] p-8 text-center text-sm text-slate" style={{ background: 'rgb(var(--pf-surface))', border: '1px solid rgb(var(--pf-line)/0.09)' }}>
          {hasPipelines
            ? 'Nenhum funil para mostrar.'
            : isAdmin
              ? 'Nenhum funil criado ainda. Crie um em Funis de Vendas para ver a distribuição por etapa.'
              : 'Você ainda não foi incluído em nenhum funil.'}
        </div>
      ) : (
        <div className="mt-3 space-y-4">
          {funnels.map((funnel) => (
            <FunnelCard key={funnel.pipelineId} funnel={funnel} view={view} showName={funnels.length > 1} />
          ))}
        </div>
      )}
    </section>
  )
}

/** Gargalo: a etapa aberta com mais negócios, só se houver negócio e sem empate. */
function getBottleneckId(stages: DashboardOverviewStage[]): string | null {
  const open = stages.filter((s) => s.kind === 'open' && s.count > 0)
  if (open.length < 2) return null
  const max = Math.max(...open.map((s) => s.count))
  const top = open.filter((s) => s.count === max)
  return top.length === 1 ? top[0].stageId : null
}

function stageCaption(fmt: Formatters, stage: DashboardOverviewStage): string {
  if (stage.kind === 'won') return 'Ganhos no período'
  if (stage.kind === 'lost') return 'Perdidos no período'
  return stage.percentOfOpen === null ? 'Nenhum negócio aberto' : `${fmt.number(stage.percentOfOpen, 1)}% dos abertos`
}

function FunnelCard({ funnel, view, showName }: { funnel: DashboardFunnel; view: FunnelView; showName: boolean }) {
  const fmt = useFormatters()
  const stages = funnel.stages
  const maxCount = Math.max(1, ...stages.map((s) => s.count))
  const bottleneckId = getBottleneckId(stages)

  return (
    <div className="rounded-[20px] p-4 sm:p-5" style={{ background: 'rgb(var(--pf-surface))', border: '1px solid rgb(var(--pf-line)/0.09)' }}>
      {showName && (
        <p className="mb-3 text-sm font-semibold text-[rgb(var(--pf-heading))]">
          {funnel.pipelineName}
          <span className="ml-2 text-xs font-medium text-slate">{fmt.number(funnel.openTotal)} {funnel.openTotal === 1 ? 'negócio aberto' : 'negócios abertos'}</span>
        </p>
      )}

      {stages.length === 0 ? (
        <p className="py-6 text-center text-sm text-slate">Este funil ainda não tem etapas.</p>
      ) : view === 'bars' ? (
        <div className="space-y-3">
          {stages.map((stage) => {
            const width = Math.max(4, (stage.count / maxCount) * 100)
            const isBottleneck = stage.stageId === bottleneckId
            return (
              <div key={stage.stageId} className="grid gap-2 lg:grid-cols-[200px_1fr_200px] lg:items-center">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-geyser">{stage.name}</p>
                  <p className="text-xs text-slate">{stageCaption(fmt, stage)}</p>
                </div>
                <div className="h-8 overflow-hidden rounded-lg" style={{ background: 'rgb(var(--pf-line)/0.05)' }}>
                  <div
                    className="flex h-full items-center justify-end rounded-lg px-3 text-xs font-bold"
                    style={{
                      width: `${width}%`,
                      background: isBottleneck ? '#FFD166' : stage.kind === 'open' ? '#0e5a3c' : 'rgb(var(--pf-line)/0.18)',
                      // Barra cinza (ganho/perdido) com número branco sumia no tema claro.
                      color: isBottleneck ? '#0f1412' : stage.kind === 'open' ? '#ffffff' : 'rgb(var(--pf-heading))',
                    }}
                  >
                    {fmt.number(stage.count)}
                  </div>
                </div>
                <div className="text-left text-xs text-slate lg:text-right">
                  <span className="font-semibold text-geyser">{fmt.currencyValue(stage.value)}</span>
                  {stage.avgDaysInStage !== null && <span className="ml-2">· {daysLabel(fmt, stage.avgDaysInStage)} na etapa (média)</span>}
                  {isBottleneck && <span className="ml-2 font-semibold text-amber-700 dark:text-amber-300">gargalo</span>}
                </div>
              </div>
            )
          })}
        </div>
      ) : view === 'funnel' ? (
        <div className="mx-auto flex max-w-4xl flex-col items-center gap-2">
          {stages.map((stage) => {
            const width = Math.max(55, (stage.count / maxCount) * 100)
            return (
              <div key={stage.stageId} className={cn('rounded-xl px-4 py-3 text-center', stage.kind === 'open' ? 'text-white' : 'text-heading')} style={{ width: `${width}%`, background: stage.kind === 'open' ? '#0e5a3c' : 'rgb(var(--pf-line)/0.14)' }}>
                <p className="truncate text-sm font-bold">{stage.name}</p>
                <p className="text-xs">{fmt.number(stage.count)} {stage.count === 1 ? 'negócio' : 'negócios'} · {fmt.currencyValue(stage.value)}</p>
              </div>
            )
          })}
        </div>
      ) : (
        <div className="flex flex-col gap-3 lg:flex-row lg:items-stretch">
          {stages.map((stage, index) => (
            <div key={stage.stageId} className="flex min-w-0 flex-1 flex-col gap-2 lg:flex-row lg:items-center">
              <div
                className="min-w-0 flex-1 rounded-[16px] p-3.5"
                style={stage.stageId === bottleneckId
                  ? { background: 'rgba(255,209,102,0.08)', border: '1px solid rgba(255,209,102,0.22)' }
                  : { background: 'rgb(var(--pf-line)/0.04)', border: '1px solid rgb(var(--pf-line)/0.08)' }}
              >
                <p className="truncate text-[11px] font-semibold uppercase tracking-[0.08em] text-slate">{stage.name}</p>
                <p className="mt-2 text-[22px] font-bold tracking-[-0.04em] text-[rgb(var(--pf-heading))]">{fmt.number(stage.count)}</p>
                <p className="mt-1 truncate text-xs text-slate">{fmt.currencyValue(stage.value)}</p>
                <p className="mt-1 truncate text-[11px] text-slate">{stageCaption(fmt, stage)}</p>
              </div>
              {index < stages.length - 1 && (
                <ArrowRight className="mx-auto h-4 w-4 shrink-0 rotate-90 text-slate lg:rotate-0" aria-hidden />
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ─── Seletor de período ──────────────────────────────────────────────────────

function useIsWide(): boolean {
  const [wide, setWide] = useState(false)
  useEffect(() => {
    const media = window.matchMedia('(min-width: 768px)')
    const update = () => setWide(media.matches)
    update()
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])
  return wide
}

/** 'AAAA-MM-DD' → Date local (só para o calendário mostrar o dia certo). */
function dayKeyToLocalDate(key: string | undefined): Date | undefined {
  if (!key) return undefined
  const [y, m, d] = key.split('-').map(Number)
  return new Date(y, m - 1, d)
}

function DatePickerPopover({
  query,
  disabled,
  onChange,
}: {
  query: OverviewQuery
  disabled: boolean
  onChange: (period: OverviewPeriod, range?: { from: string; to: string }) => void
}) {
  const fmt = useFormatters()
  const isWide = useIsWide()
  const [open, setOpen] = useState(false)
  const [preset, setPreset] = useState<OverviewPeriod>(query.period)
  const [range, setRange] = useState<{ from: Date | undefined; to: Date | undefined }>({ from: undefined, to: undefined })

  const label = query.period === 'custom' && query.from && query.to
    ? `${fmt.date(query.from)} – ${fmt.date(query.to)}`
    : PERIOD_LABELS[query.period]

  function handleOpenChange(next: boolean) {
    if (next) {
      setPreset(query.period)
      setRange({ from: dayKeyToLocalDate(query.from), to: dayKeyToLocalDate(query.to) })
    }
    setOpen(next)
  }

  function choosePreset(value: OverviewPeriod) {
    setPreset(value)
    if (value !== 'custom') {
      onChange(value)
      setOpen(false)
    }
  }

  function applyCustom() {
    if (!range.from || !range.to) return
    // O calendário devolve o dia clicado no horário local; o texto 'AAAA-MM-DD' é esse dia.
    onChange('custom', { from: formatDate(range.from, 'yyyy-MM-dd'), to: formatDate(range.to, 'yyyy-MM-dd') })
    setOpen(false)
  }

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger
        disabled={disabled}
        aria-label={`Período: ${label}`}
        className="flex h-11 w-full items-center gap-2 rounded-xl px-3.5 text-sm text-geyser outline-none transition-all duration-200 hover:border-[rgb(var(--pf-line)/0.20)] focus-visible:border-[rgb(var(--pf-brand-light)/0.60)] focus-visible:ring-4 focus-visible:ring-[rgb(var(--pf-brand-light)/0.12)] disabled:opacity-50 sm:min-w-[210px]"
        style={{ background: 'rgb(var(--pf-bg-soft))', border: '1px solid rgb(var(--pf-line)/0.12)' }}
      >
        <CalendarIcon className="h-3.5 w-3.5 shrink-0 text-slate" aria-hidden />
        <span className="flex-1 truncate text-left">{label}</span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate" aria-hidden />
      </PopoverTrigger>
      <PopoverContent
        className="w-auto max-w-[calc(100vw-1.5rem)] overflow-hidden rounded-[20px] p-0"
        align="end"
        style={{ background: 'rgb(var(--pf-surface-elevated))', border: '1px solid rgb(var(--pf-line)/0.12)', boxShadow: '0 24px 64px rgba(0,0,0,0.42)' }}
      >
        <div className="flex max-h-[80vh] flex-col overflow-y-auto md:flex-row">
          <div className="flex flex-col py-2 md:w-44" role="radiogroup" aria-label="Período" style={{ borderRight: '1px solid rgb(var(--pf-line)/0.08)' }}>
            {OVERVIEW_PERIODS.map((value) => (
              <label key={value} className="flex cursor-pointer items-center gap-2.5 px-4 py-2 text-sm transition-colors" style={preset === value ? { background: 'rgb(var(--pf-brand-light)/0.08)' } : undefined}>
                <input type="radio" name="dashboard-period" checked={preset === value} onChange={() => choosePreset(value)} className="accent-canary" />
                <span className={cn('select-none', preset === value ? 'font-semibold text-brand-light' : 'text-slate')}>{PERIOD_LABELS[value]}</span>
              </label>
            ))}
          </div>

          {preset === 'custom' && (
            <div className="flex flex-col">
              <Calendar
                mode="range"
                selected={{ from: range.from, to: range.to }}
                onSelect={(r) => setRange({ from: r?.from, to: r?.to })}
                numberOfMonths={isWide ? 2 : 1}
                className="p-3"
                locale={ptBR}
              />
              <div className="flex items-center justify-between gap-2 p-3" style={{ borderTop: '1px solid rgb(var(--pf-line)/0.08)' }}>
                <p className="text-xs text-slate">{range.from && !range.to ? 'Escolha o dia final.' : !range.from ? 'Escolha o dia inicial.' : ''}</p>
                <div className="flex gap-2">
                  <Button variant="secondary" size="sm" onClick={() => setOpen(false)}>Cancelar</Button>
                  <Button size="sm" disabled={!range.from || !range.to} onClick={applyCustom}>Aplicar</Button>
                </div>
              </div>
            </div>
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}

// ─── Metas ───────────────────────────────────────────────────────────────────

type GoalDraft = { leads: string; sales: string; revenue: string; annualRevenue: string }
const EMPTY_DRAFT: GoalDraft = { leads: '', sales: '', revenue: '', annualRevenue: '' }

function goalToDraft(goal: DashboardGoal | null): GoalDraft {
  if (!goal) return EMPTY_DRAFT
  return {
    leads: goal.leads > 0 ? String(goal.leads) : '',
    sales: goal.sales > 0 ? String(goal.sales) : '',
    revenue: goal.revenue > 0 ? formatMoneyInput(goal.revenue) : '',
    annualRevenue: goal.annualRevenue > 0 ? formatMoneyInput(goal.annualRevenue) : '',
  }
}

function parseCount(text: string): { ok: true; value: number } | { ok: false; error: string } {
  const clean = text.trim().replace(/\./g, '')
  if (clean === '') return { ok: true, value: 0 }
  if (!/^\d+$/.test(clean)) return { ok: false, error: 'Use um número inteiro, sem vírgula e sem sinal.' }
  const value = Number(clean)
  if (value > 1_000_000_000) return { ok: false, error: 'Número alto demais.' }
  return { ok: true, value }
}

function parseMoney(text: string): { ok: true; value: number } | { ok: false; error: string } {
  if (text.trim() === '') return { ok: true, value: 0 }
  const result = parseMoneyInput(text)
  return result.ok ? { ok: true, value: result.value ?? 0 } : { ok: false, error: result.error }
}

function GoalsModal({
  open,
  onOpenChange,
  pipelines,
  initialMonth,
  initialYear,
  initialPipelineId,
  currentYear,
  onSaved,
  onApply,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  pipelines: { id: string; name: string }[]
  initialMonth: number
  initialYear: number
  initialPipelineId: string | null
  currentYear: number
  onSaved: () => void
  onApply: (month: number, year: number, pipelineId: string | null) => void
}) {
  const fmt = useFormatters()
  const [tab, setTab] = useState<'edit' | 'list'>('edit')
  const [month, setMonth] = useState(initialMonth)
  const [year, setYear] = useState(initialYear)
  const [pipelineId, setPipelineId] = useState<string | null>(initialPipelineId)
  const [draft, setDraft] = useState<GoalDraft>(EMPTY_DRAFT)
  const [errors, setErrors] = useState<Partial<Record<keyof GoalDraft, string>>>({})
  const [loadingGoal, setLoadingGoal] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [allGoals, setAllGoals] = useState<DashboardGoalEntry[]>([])
  const [listState, setListState] = useState<'idle' | 'loading' | 'error' | 'ready'>('idle')
  const loadSeq = React.useRef(0)

  const loadGoal = React.useCallback(async (m: number, y: number, pid: string | null) => {
    const seq = ++loadSeq.current
    setLoadingGoal(true)
    setLoadError(null)
    setErrors({})
    const result = await getDashboardGoal(pid, m, y)
    if (loadSeq.current !== seq) return
    setLoadingGoal(false)
    if (result.error) {
      setLoadError(result.error)
      setDraft(EMPTY_DRAFT)
      return
    }
    setDraft(goalToDraft(result.goal))
  }, [])

  // Ao abrir, começa pelo mês e funil que a tela está mostrando.
  useEffect(() => {
    if (!open) return
    setTab('edit')
    setMonth(initialMonth)
    setYear(initialYear)
    setPipelineId(initialPipelineId)
    void loadGoal(initialMonth, initialYear, initialPipelineId)
  }, [open, initialMonth, initialYear, initialPipelineId, loadGoal])

  async function loadAllGoals() {
    setListState('loading')
    const result = await listDashboardGoals()
    if (result.error) {
      setListState('error')
      return
    }
    setAllGoals(result.goals)
    setListState('ready')
  }

  function changeTab(next: 'edit' | 'list') {
    setTab(next)
    if (next === 'list') void loadAllGoals()
  }

  async function save() {
    const leads = parseCount(draft.leads)
    const sales = parseCount(draft.sales)
    const revenue = parseMoney(draft.revenue)
    const annualRevenue = parseMoney(draft.annualRevenue)
    const nextErrors: Partial<Record<keyof GoalDraft, string>> = {}
    if (!leads.ok) nextErrors.leads = leads.error
    if (!sales.ok) nextErrors.sales = sales.error
    if (!revenue.ok) nextErrors.revenue = revenue.error
    if (!annualRevenue.ok) nextErrors.annualRevenue = annualRevenue.error
    setErrors(nextErrors)
    if (!leads.ok || !sales.ok || !revenue.ok || !annualRevenue.ok) return

    setSaving(true)
    const result = await saveDashboardGoal(pipelineId, month, year, {
      leads: leads.value,
      sales: sales.value,
      revenue: revenue.value,
      annualRevenue: annualRevenue.value,
    })
    setSaving(false)
    if (result.error) {
      toast.error(result.error)
      return
    }
    toast.success(`Metas de ${MONTHS[month - 1].toLowerCase()} de ${year} salvas.`)
    onSaved()
    onOpenChange(false)
  }

  const monthItems = MONTHS.map((name, i) => ({ value: String(i + 1), label: name }))
  const yearValues = Array.from(new Set([currentYear - 1, currentYear, currentYear + 1, year])).sort((a, b) => a - b)
  const yearItems = yearValues.map((y) => ({ value: String(y), label: String(y) }))
  const pipelineItems = [{ value: ALL_PIPELINES, label: 'Todos os funis' }, ...pipelines.map((p) => ({ value: p.id, label: p.name }))]
  const pipelineName = (id: string | null) => (id ? pipelines.find((p) => p.id === id)?.name ?? 'Funil removido' : 'Todos os funis')

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!saving) onOpenChange(next) }}>
      <DialogContent className="max-w-[min(calc(100vw-1.5rem),34rem)] overflow-hidden">
        <DialogHeader>
          <DialogTitle>Metas do dashboard</DialogTitle>
          <DialogDescription>Metas mensais do time. Deixe em branco o que não quiser acompanhar.</DialogDescription>
        </DialogHeader>

        <div className="flex gap-1 rounded-xl p-1" role="tablist" style={{ background: 'rgb(var(--pf-bg-soft))', border: '1px solid rgb(var(--pf-line)/0.09)' }}>
          {([['edit', 'Configurar'], ['list', 'Todas as metas']] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              onClick={() => changeTab(key)}
              className={cn(
                'flex-1 rounded-[10px] px-3 py-1.5 text-sm font-medium transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[rgb(var(--pf-brand-light)/0.6)]',
                tab === key ? 'bg-primary font-semibold text-white' : 'text-slate hover:text-geyser'
              )}
            >
              {label}
            </button>
          ))}
        </div>

        {tab === 'edit' ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <ModalSelect label="Mês" items={monthItems} value={String(month)} disabled={saving} onChange={(v) => { const m = Number(v); setMonth(m); void loadGoal(m, year, pipelineId) }} />
              <ModalSelect label="Ano" items={yearItems} value={String(year)} disabled={saving} onChange={(v) => { const y = Number(v); setYear(y); void loadGoal(month, y, pipelineId) }} />
              <ModalSelect label="Funil" items={pipelineItems} value={pipelineId ?? ALL_PIPELINES} disabled={saving} onChange={(v) => { const pid = v === ALL_PIPELINES ? null : v; setPipelineId(pid); void loadGoal(month, year, pid) }} />
            </div>

            {loadError ? (
              <Notice tone="warning">{loadError}</Notice>
            ) : loadingGoal ? (
              <p className="flex items-center gap-2 py-6 text-sm text-slate"><Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Carregando metas...</p>
            ) : (
              <div className="grid gap-3">
                <GoalInput label="Meta de novas oportunidades" inputMode="numeric" value={draft.leads} error={errors.leads} disabled={saving} onChange={(leads) => setDraft({ ...draft, leads })} />
                <GoalInput label="Meta de vendas" inputMode="numeric" value={draft.sales} error={errors.sales} disabled={saving} onChange={(sales) => setDraft({ ...draft, sales })} />
                <GoalInput label={`Meta de faturamento do mês (${fmt.currencySymbol})`} inputMode="decimal" value={draft.revenue} error={errors.revenue} disabled={saving} onChange={(revenue) => setDraft({ ...draft, revenue })} />
              </div>
            )}

            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button variant="outline" disabled={saving} onClick={() => onOpenChange(false)}>Cancelar</Button>
              <Button onClick={save} disabled={saving || loadingGoal || !!loadError}>{saving ? 'Salvando...' : 'Salvar metas'}</Button>
            </div>
          </div>
        ) : (
          <div className="min-h-[200px] min-w-0">
            {listState === 'loading' || listState === 'idle' ? (
              <p className="flex items-center justify-center gap-2 py-10 text-sm text-slate"><Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Carregando...</p>
            ) : listState === 'error' ? (
              <div className="py-8 text-center">
                <p className="text-sm text-slate">Não foi possível carregar as metas.</p>
                <Button variant="outline" size="sm" className="mt-3" onClick={() => void loadAllGoals()}>Tentar de novo</Button>
              </div>
            ) : allGoals.length === 0 ? (
              <p className="py-10 text-center text-sm text-slate">Nenhuma meta salva ainda.</p>
            ) : (
              <div className="max-h-[340px] w-full min-w-0 overflow-auto rounded-[16px]" style={{ border: '1px solid rgb(var(--pf-line)/0.09)' }}>
                <table className="w-full min-w-[440px] text-sm">
                  <thead className="sticky top-0 text-[11px] font-semibold uppercase tracking-[0.06em] text-slate" style={{ background: 'rgb(var(--pf-surface-elevated))', borderBottom: '1px solid rgb(var(--pf-line)/0.07)' }}>
                    <tr>
                      <th className="px-3 py-2.5 text-left">Mês</th>
                      <th className="px-3 py-2.5 text-left">Funil</th>
                      <th className="px-3 py-2.5 text-right">Oport.</th>
                      <th className="px-3 py-2.5 text-right">Vendas</th>
                      <th className="px-3 py-2.5 text-right">Faturamento</th>
                      <th className="px-3 py-2.5"><span className="sr-only">Ação</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {allGoals.map((entry) => (
                      <tr key={`${entry.year}-${entry.month}-${entry.pipelineId ?? 'todos'}`} style={{ borderBottom: '1px solid rgb(var(--pf-line)/0.06)' }}>
                        <td className="whitespace-nowrap px-3 py-3 font-semibold text-[rgb(var(--pf-heading))]">{MONTHS[entry.month - 1]} {entry.year}</td>
                        <td className="max-w-[110px] truncate px-3 py-3 text-slate">{pipelineName(entry.pipelineId)}</td>
                        <td className="px-3 py-3 text-right text-geyser">{entry.leads > 0 ? fmt.number(entry.leads) : '—'}</td>
                        <td className="px-3 py-3 text-right text-geyser">{entry.sales > 0 ? fmt.number(entry.sales) : '—'}</td>
                        <td className="whitespace-nowrap px-3 py-3 text-right text-geyser">{entry.revenue > 0 ? fmt.currencyValue(entry.revenue) : '—'}</td>
                        <td className="px-3 py-3 text-right">
                          <button
                            type="button"
                            className="whitespace-nowrap rounded text-xs font-semibold text-brand-light hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[rgb(var(--pf-brand-light)/0.6)]"
                            onClick={() => {
                              onApply(entry.month, entry.year, entry.pipelineId && pipelines.some((p) => p.id === entry.pipelineId) ? entry.pipelineId : null)
                              onOpenChange(false)
                            }}
                          >
                            Ver mês
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="mt-4 flex justify-end">
              <Button variant="outline" onClick={() => onOpenChange(false)}>Fechar</Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

function ModalSelect({
  label,
  items,
  value,
  disabled,
  onChange,
}: {
  label: string
  items: { value: string; label: string }[]
  value: string
  disabled?: boolean
  onChange: (value: string) => void
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <span className="text-[12px] font-medium uppercase tracking-[0.08em] text-slate">{label}</span>
      <Select items={items} value={value} disabled={disabled} onValueChange={(v) => { if (typeof v === 'string') onChange(v) }}>
        <SelectTrigger className="w-full min-w-0 overflow-hidden" aria-label={label}>
          <SelectValue className="min-w-0 overflow-hidden" />
        </SelectTrigger>
        <SelectContent>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

function GoalInput({
  label,
  value,
  inputMode,
  error,
  disabled,
  onChange,
}: {
  label: string
  value: string
  inputMode: 'numeric' | 'decimal'
  error?: string
  disabled?: boolean
  onChange: (value: string) => void
}) {
  const id = React.useId()
  return (
    <div className="flex flex-col gap-1.5 text-sm">
      <label htmlFor={id} className="text-[13px] font-medium text-geyser">{label}</label>
      <input
        id={id}
        type="text"
        inputMode={inputMode}
        autoComplete="off"
        placeholder="Sem meta"
        value={value}
        disabled={disabled}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-erro` : undefined}
        onChange={(event) => onChange(event.target.value)}
        className={cn(
          'h-11 w-full rounded-xl border bg-[rgb(var(--pf-bg-soft))] px-3.5 text-sm text-[rgb(var(--pf-heading))] outline-none transition-all duration-200 placeholder:text-slate focus-visible:border-[rgb(var(--pf-brand-light)/0.60)] focus-visible:ring-4 focus-visible:ring-[rgb(var(--pf-brand-light)/0.12)] disabled:opacity-50',
          error ? 'border-danger' : 'border-[rgb(var(--pf-line)/0.12)]'
        )}
      />
      {error && <p id={`${id}-erro`} className="text-xs text-danger">{error}</p>}
    </div>
  )
}
