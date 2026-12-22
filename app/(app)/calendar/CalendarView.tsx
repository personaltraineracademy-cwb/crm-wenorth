'use client'

import { useState, useTransition, useMemo, useEffect, useCallback, useRef } from 'react'
import {
  ChevronLeft, ChevronRight, CalendarDays, CheckCircle2,
  Circle, Clock, User, Building2, Phone, Mail, MessageCircle,
  FileText, Share2, Flag, Zap, CheckSquare, Calendar, Plus,
  ExternalLink, AlertTriangle, RotateCw,
} from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import type { CalendarActivity } from '@/lib/actions/calendar'
import { getCalendarActivities } from '@/lib/actions/calendar'
import { toggleDealActivity } from '@/lib/actions/playbook'
import { getDeals, type DealRow } from '@/lib/actions/deals'
import { getPipelines, type PipelineWithStages } from '@/lib/actions/pipelines'
import { useFormatters } from '@/components/providers/workspace-locale-provider'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { QuickCreateActivityModal } from '@/components/calendar/QuickCreateActivityModal'
import {
  activityDay,
  capitalizeFirst,
  isActivityOverdue,
  isDueOnly,
  monthGrid,
  navigate,
  periodFor,
  weekDays as getWeekDays,
  type CalendarViewMode,
} from '@/components/calendar/calendar-dates'
import { DealDetailSheet } from '@/components/pipeline/DealDetailSheet'
import type { Formatters } from '@/lib/utils/locale'

const ICON_MAP: Record<string, React.ElementType> = {
  call: Phone,
  email: Mail,
  whatsapp: MessageCircle,
  instagram: FileText,
  social: Share2,
  meeting: Calendar,
  task: CheckSquare,
  proposal: Flag,
  closure: Zap,
}

function ActivityTypeIcon({ type, className }: { type: string; className?: string }) {
  const Icon = ICON_MAP[type] ?? Zap
  return <Icon className={className} aria-hidden="true" />
}

const TYPE_COLORS: Record<string, string> = {
  call: 'text-blue-400 bg-blue-500/10',
  email: 'text-indigo-400 bg-indigo-500/10',
  whatsapp: 'text-green-400 bg-green-500/10',
  instagram: 'text-pink-400 bg-pink-500/10',
  social: 'text-cyan-400 bg-cyan-500/10',
  meeting: 'text-violet-400 bg-violet-500/10',
  task: 'text-amber-400 bg-amber-500/10',
  proposal: 'text-orange-400 bg-orange-500/10',
  closure: 'text-rose-400 bg-rose-500/10',
}

const VIEW_OPTIONS: { value: CalendarViewMode; label: string }[] = [
  { value: 'today', label: 'Dia' },
  { value: 'week', label: 'Semana' },
  { value: 'month', label: 'Mês' },
  { value: 'list', label: 'Lista' },
]

const MONTH_HEADER = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom']

/** 'me' = só as minhas (padrão); 'all' = todas que posso ver; 'none' = sem responsável; uuid = um membro. */
type AssigneeFilter = string

/** Instante usado para ordenar (horário agendado ou, sem ele, o prazo). */
function sortRef(a: CalendarActivity): string {
  return a.scheduled_start_at ?? a.due_date ?? ''
}

/** "14:30" para atividade com horário; "Prazo" para atividade só com prazo. */
function timeLabel(a: CalendarActivity, fmt: Formatters): string {
  if (a.scheduled_start_at) return fmt.time(a.scheduled_start_at)
  return isDueOnly(a) ? 'Prazo' : ''
}

/** Data + hora para a Lista e o detalhe: "08/12 14:30" ou "08/12 · prazo". */
function dateTimeLabel(a: CalendarActivity, fmt: Formatters): string {
  if (a.scheduled_start_at) return `${fmt.dateShort(a.scheduled_start_at)} ${fmt.time(a.scheduled_start_at)}`
  if (a.due_date) return `${fmt.dateShort(fmt.dayKey(a.due_date))} · prazo`
  return ''
}

type PopoverState = { activity: CalendarActivity; top: number; left: number }

/** Identifica o que está carregado: período + filtro. */
function periodKey(from: string, to: string, assignee: AssigneeFilter): string {
  return `${from}|${to}|${assignee}`
}

const NO_ACTIVITIES: CalendarActivity[] = []

const POPOVER_WIDTH = 256
const POPOVER_MAX_HEIGHT = 280

interface CalendarViewProps {
  /** Hoje ('AAAA-MM-DD') no fuso do workspace, calculado no servidor. */
  initialDay: string
  /** Instante do servidor; evita diferença de HTML entre servidor e navegador. */
  initialNow: string
  initialActivities: CalendarActivity[]
  initialError: string | null
  initialTruncated: boolean
  members: { id: string; name: string }[]
  currentUserId: string
  isAdmin: boolean
  /** Login mestre na conta de um cliente: não há "Minhas atividades". */
  inMasterEntry: boolean
  /** Nome do login mestre, que não está em `members`. */
  masterName: string | null
  /** Responsável já marcado ao criar uma atividade. */
  defaultAssigneeId: string
}

export function CalendarView({
  initialDay,
  initialNow,
  initialActivities,
  initialError,
  initialTruncated,
  members,
  currentUserId,
  isAdmin,
  inMasterEntry,
  masterName,
  defaultAssigneeId,
}: CalendarViewProps) {
  const initialAssignee: AssigneeFilter = inMasterEntry ? 'all' : 'me'
  const fmt = useFormatters()
  const timezone = fmt.timezone

  const [view, setView] = useState<CalendarViewMode>('week')
  const [selectedDay, setSelectedDay] = useState(initialDay)
  const [assignee, setAssignee] = useState<AssigneeFilter>(initialAssignee)
  const [activities, setActivities] = useState(initialActivities)
  const [loadError, setLoadError] = useState<string | null>(initialError)
  const [truncated, setTruncated] = useState(initialTruncated)
  const [isFetching, setIsFetching] = useState(false)
  // Período/filtro a que `activities` e `loadError` se referem (o servidor carrega a semana de hoje, com o filtro inicial).
  const [loadedKey, setLoadedKey] = useState(() => {
    const p = periodFor('week', initialDay)
    return periodKey(p.from, p.to, initialAssignee)
  })
  const [isPending, startTransition] = useTransition()
  const [now, setNow] = useState(() => new Date(initialNow))

  // Só a resposta da última busca pode mudar a tela (navegar rápido gera respostas fora de ordem).
  const requestIdRef = useRef(0)

  // Criar atividade
  const [showCreateModal, setShowCreateModal] = useState(false)
  const [createInitialDay, setCreateInitialDay] = useState<string | undefined>()

  // Detalhe do negócio
  const [sheetDeal, setSheetDeal] = useState<DealRow | null>(null)
  const [sheetPipeline, setSheetPipeline] = useState<PipelineWithStages | null>(null)
  const [allDeals, setAllDeals] = useState<DealRow[]>([])
  const [sheetLoading, setSheetLoading] = useState(false)
  const [sheetActivityId, setSheetActivityId] = useState<string | null>(null)

  const [popover, setPopover] = useState<PopoverState | null>(null)

  useEffect(() => {
    setNow(new Date())
    const id = setInterval(() => setNow(new Date()), 60_000)
    return () => clearInterval(id)
  }, [])

  useEffect(() => {
    if (initialError) toast.error(initialError)
  }, [initialError])

  useEffect(() => {
    if (!popover) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setPopover(null) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [popover])

  const today = fmt.today(now)
  const period = periodFor(view, selectedDay)
  const todayInPeriod = today >= period.from && today <= period.to
  // Enquanto a busca do período/filtro novo não volta, não mostramos dados do período anterior.
  const stale = loadedKey !== periodKey(period.from, period.to, assignee)
  const shownActivities = stale ? NO_ACTIVITIES : activities
  const shownError = stale ? null : loadError
  // Sem dados válidos do período (carregando ou erro): contadores mostram "—", não 0.
  const unknown = stale || shownError !== null

  const load = useCallback(async (day: string, nextView: CalendarViewMode, nextAssignee: AssigneeFilter) => {
    const requestId = ++requestIdRef.current
    setIsFetching(true)
    const { from, to } = periodFor(nextView, day)
    let result: Awaited<ReturnType<typeof getCalendarActivities>>
    try {
      result = await getCalendarActivities({
        from,
        to,
        assignee: nextAssignee === 'me' ? undefined : nextAssignee,
      })
    } catch {
      result = { error: 'Não foi possível carregar as atividades. Verifique a conexão.' }
    }
    if (requestId !== requestIdRef.current) return

    setLoadedKey(periodKey(from, to, nextAssignee))
    if (result.error) {
      setActivities([])
      setTruncated(false)
      setLoadError(result.error)
      toast.error(result.error)
    } else {
      setActivities(result.data ?? [])
      setTruncated(result.truncated ?? false)
      setLoadError(null)
    }
    setIsFetching(false)
  }, [])

  function goTo(day: string, nextView: CalendarViewMode = view, nextAssignee: AssigneeFilter = assignee) {
    setSelectedDay(day)
    setView(nextView)
    setAssignee(nextAssignee)
    setPopover(null)
    void load(day, nextView, nextAssignee)
  }

  const reload = () => void load(selectedDay, view, assignee)

  const activitiesByDay = useMemo(() => {
    const map = new Map<string, CalendarActivity[]>()
    const sorted = [...shownActivities].sort((a, b) => sortRef(a).localeCompare(sortRef(b)))
    for (const a of sorted) {
      const day = activityDay(a, timezone)
      if (!day) continue
      const list = map.get(day)
      if (list) list.push(a)
      else map.set(day, [a])
    }
    return map
  }, [shownActivities, timezone])

  const sortedActivities = useMemo(
    () => [...shownActivities].sort((a, b) => sortRef(a).localeCompare(sortRef(b))),
    [shownActivities]
  )

  const activitiesFor = (day: string) => activitiesByDay.get(day) ?? []

  const stats = useMemo(() => {
    const total = shownActivities.length
    const done = shownActivities.filter((a) => a.completed_at).length
    const overdue = shownActivities.filter((a) => isActivityOverdue(a, now, timezone)).length
    const todayCount = shownActivities.filter((a) => !a.completed_at && activityDay(a, timezone) === today).length
    return { total, done, overdue, today: todayCount }
  }, [shownActivities, now, timezone, today])

  function handleToggle(activityId: string, complete: boolean) {
    const previous = activities.find((a) => a.id === activityId)?.completed_at ?? null
    const optimistic = complete ? new Date().toISOString() : null
    const apply = (value: string | null) =>
      setActivities((prev) => prev.map((a) => (a.id === activityId ? { ...a, completed_at: value } : a)))

    apply(optimistic)
    setPopover((p) => (p && p.activity.id === activityId ? { ...p, activity: { ...p.activity, completed_at: optimistic } } : p))
    startTransition(async () => {
      let error: string | undefined
      try {
        error = (await toggleDealActivity(activityId, complete)).error
      } catch {
        error = 'Não foi possível atualizar a atividade.'
      }
      if (error) {
        toast.error(error)
        apply(previous)
      } else {
        toast.success(complete ? 'Atividade concluída.' : 'Atividade reaberta.')
      }
    })
  }

  async function handleOpenDeal(dealId: string, activityId: string | null = null) {
    if (sheetLoading) return
    setSheetLoading(true)
    try {
      const [dealsRes, pipelinesRes] = await Promise.all([getDeals(), getPipelines()])
      const deal = dealsRes.find((d) => d.id === dealId)
      if (!deal) { toast.error('Negócio não encontrado, ou você não tem acesso a ele.'); return }
      const pipeline = pipelinesRes.find((p) => p.id === deal.pipeline_id)
      if (!pipeline) { toast.error('Funil do negócio não encontrado.'); return }
      setAllDeals(dealsRes)
      setSheetPipeline(pipeline)
      setSheetActivityId(activityId)
      setSheetDeal(deal)
    } catch {
      toast.error('Não foi possível abrir o negócio.')
    } finally {
      setSheetLoading(false)
    }
  }

  function handleActivityClick(activity: CalendarActivity, anchor: HTMLElement) {
    if (popover?.activity.id === activity.id) {
      setPopover(null)
      return
    }
    // Posição calculada na hora do clique e mantida dentro da tela (inclusive em 375 px).
    const rect = anchor.getBoundingClientRect()
    const vw = window.innerWidth
    const vh = window.innerHeight
    const fitsRight = rect.right + 8 + POPOVER_WIDTH <= vw - 8
    const left = fitsRight
      ? rect.right + 8
      : Math.max(8, Math.min(rect.left, vw - POPOVER_WIDTH - 8))
    const top = fitsRight
      ? Math.max(8, Math.min(rect.top, vh - POPOVER_MAX_HEIGHT - 8))
      : Math.max(8, Math.min(rect.bottom + 8, vh - POPOVER_MAX_HEIGHT - 8))
    setPopover({ activity, top, left })
  }

  function openCreate(day?: string) {
    setCreateInitialDay(day)
    setShowCreateModal(true)
  }

  const weekDays = getWeekDays(selectedDay)
  const monthDays = monthGrid(selectedDay)

  const headerLabel =
    view === 'today'
      ? capitalizeFirst(fmt.dateLong(selectedDay))
      : view === 'week'
      ? `${fmt.dateShort(weekDays[0])} – ${fmt.dateShort(weekDays[6])}`
      : capitalizeFirst(fmt.monthYear(selectedDay))

  const prevLabel = view === 'today' ? 'Dia anterior' : view === 'week' ? 'Semana anterior' : 'Mês anterior'
  const nextLabel = view === 'today' ? 'Próximo dia' : view === 'week' ? 'Próxima semana' : 'Próximo mês'

  const assigneeItems = useMemo(
    () => [
      ...(inMasterEntry ? [] : [{ value: 'me', label: 'Minhas atividades' }]),
      { value: 'all', label: isAdmin ? 'Todos os responsáveis' : 'Todas dos meus negócios' },
      { value: 'none', label: 'Sem responsável' },
      ...members.filter((m) => m.id !== currentUserId).map((m) => ({ value: m.id, label: m.name })),
    ],
    [members, currentUserId, isAdmin, inMasterEntry]
  )

  const busy = isFetching || isPending || stale

  return (
    <div className="flex h-full flex-col gap-4">
      {/* Controles */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => goTo(navigate(view, selectedDay, -1))}
            aria-label={prevLabel}
            title={prevLabel}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-border/30 text-muted-foreground hover:bg-ink/5 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-light/50"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          <span className="min-w-[120px] text-center text-sm font-semibold text-foreground sm:min-w-[160px]" aria-live="polite">
            {headerLabel}
          </span>
          <button
            type="button"
            onClick={() => goTo(navigate(view, selectedDay, 1))}
            aria-label={nextLabel}
            title={nextLabel}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-border/30 text-muted-foreground hover:bg-ink/5 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-light/50"
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => goTo(today)}
            className="ml-1 rounded-lg border border-border/30 px-3 py-1.5 text-xs font-medium text-muted-foreground hover:bg-ink/5 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-light/50"
          >
            Hoje
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => openCreate()}
            className="flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-white transition-all hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-light/50"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Nova atividade
          </button>

          <Select
            items={assigneeItems}
            value={assignee}
            onValueChange={(value) => { if (value) goTo(selectedDay, view, value) }}
          >
            <SelectTrigger size="sm" aria-label="Filtrar por responsável" className="h-8 max-w-[200px] text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {assigneeItems.map((item) => (
                <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>

          <div className="flex items-center gap-1 rounded-xl border border-border/30 p-1" role="group" aria-label="Visão do calendário">
            {VIEW_OPTIONS.map((v) => (
              <button
                key={v.value}
                type="button"
                onClick={() => goTo(selectedDay, v.value)}
                aria-pressed={view === v.value}
                className={cn(
                  'rounded-lg px-2.5 py-1.5 text-xs font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-light/50 sm:px-3',
                  view === v.value ? 'bg-ink/10 text-foreground' : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {v.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Contadores do período carregado */}
      <div className={cn('grid grid-cols-4 gap-2 transition-opacity', busy && 'opacity-50')} aria-busy={busy}>
        {[
          { label: 'No período', value: unknown ? '—' : String(stats.total), color: 'text-foreground' },
          { label: 'Hoje', value: !unknown && todayInPeriod ? String(stats.today) : '—', color: 'text-blue-400' },
          { label: 'Concluídas', value: unknown ? '—' : String(stats.done), color: 'text-green-400' },
          { label: 'Atrasadas', value: unknown ? '—' : String(stats.overdue), color: 'text-red-400' },
        ].map((s) => (
          <div key={s.label} className="rounded-xl border border-border/30 bg-card/40 px-2 py-2.5 text-center sm:px-4">
            <div className={cn('text-xl font-bold', s.color)}>{s.value}</div>
            <div className="text-[10px] text-muted-foreground">{s.label}</div>
          </div>
        ))}
      </div>

      {truncated && !stale && !shownError && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-500/20 bg-amber-500/5 px-4 py-2.5 text-xs text-amber-400" role="status">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          Este período tem mais de 5.000 atividades e só as primeiras foram carregadas. Filtre por responsável ou use a visão Semana ou Dia para ver todas.
        </div>
      )}

      {shownError ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-red-500/20 bg-red-500/5 py-12 text-center" role="alert">
          <AlertTriangle className="mb-3 h-8 w-8 text-red-400" aria-hidden="true" />
          <p className="text-sm text-foreground">{shownError}</p>
          <button
            type="button"
            onClick={reload}
            disabled={isFetching}
            className="mt-4 flex items-center gap-1.5 rounded-lg border border-border/30 px-4 py-2 text-xs font-medium text-foreground hover:bg-ink/5 disabled:opacity-50"
          >
            <RotateCw className={cn('h-3.5 w-3.5', isFetching && 'animate-spin')} aria-hidden="true" />
            {isFetching ? 'Carregando…' : 'Tentar de novo'}
          </button>
        </div>
      ) : (
        <>
          {view === 'month' && (
            <div className="rounded-xl border border-border/30 bg-card/30 p-2 sm:p-3">
              <div className="mb-2 grid grid-cols-7 gap-1">
                {MONTH_HEADER.map((d) => (
                  <div key={d} className="py-1 text-center text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                    {d}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-1">
                {monthDays.map((dayStr, idx) => {
                  if (!dayStr) return <div key={`pad-${idx}`} />
                  const dayActs = activitiesFor(dayStr)
                  const isSelected = dayStr === selectedDay
                  const isTodayDay = dayStr === today
                  return (
                    <div
                      key={dayStr}
                      className={cn(
                        'group relative flex min-h-[48px] flex-col rounded-lg border p-1 transition-all sm:min-h-[56px] sm:p-1.5',
                        isSelected
                          ? 'border-brand-light/40 bg-brand-light/10'
                          : isTodayDay
                          ? 'border-brand-light/20 bg-brand-light/5'
                          : 'border-transparent hover:border-border/30 hover:bg-ink/3'
                      )}
                    >
                      <div className="mb-1 flex items-center justify-between">
                        <button
                          type="button"
                          onClick={() => goTo(dayStr, 'today')}
                          aria-label={`Ver ${fmt.dateLong(dayStr)}${dayActs.length ? `, ${dayActs.length} atividade${dayActs.length > 1 ? 's' : ''}` : ''}`}
                          className={cn(
                            'flex h-5 w-5 items-center justify-center rounded-full text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-light/50',
                            isTodayDay ? 'bg-primary font-bold text-white' : 'text-muted-foreground'
                          )}
                        >
                          {Number(dayStr.slice(8))}
                        </button>
                        <button
                          type="button"
                          onClick={() => openCreate(dayStr)}
                          aria-label={`Nova atividade em ${fmt.date(dayStr)}`}
                          title="Nova atividade"
                          className="hidden h-4 w-4 items-center justify-center rounded text-muted-foreground hover:text-brand-light sm:group-hover:flex"
                        >
                          <Plus className="h-3 w-3" aria-hidden="true" />
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-0.5">
                        {dayActs.slice(0, 3).map((a) => (
                          <button
                            key={a.id}
                            type="button"
                            className={cn(
                              'h-2 w-2 cursor-pointer rounded-full',
                              a.completed_at ? 'bg-green-500/50' : isActivityOverdue(a, now, timezone) ? 'bg-red-500' : 'bg-primary/70'
                            )}
                            title={a.title}
                            aria-label={`${a.title} (${timeLabel(a, fmt)})`}
                            onClick={(e) => { e.stopPropagation(); handleActivityClick(a, e.currentTarget) }}
                          />
                        ))}
                        {dayActs.length > 3 && (
                          <span className="text-[9px] text-muted-foreground">+{dayActs.length - 3}</span>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          {view === 'week' && (
            // No celular, um dia embaixo do outro; a partir de md, as 7 colunas.
            <div className="grid grid-cols-1 gap-1.5 md:grid-cols-7">
              {weekDays.map((dayStr) => {
                const dayActs = activitiesFor(dayStr)
                const isTodayDay = dayStr === today
                const isSelected = dayStr === selectedDay
                return (
                  <div
                    key={dayStr}
                    className={cn(
                      'group/day rounded-xl border p-2 md:min-h-[140px]',
                      isSelected ? 'border-brand-light/40 bg-brand-light/5' : isTodayDay ? 'border-brand-light/20 bg-brand-light/5' : 'border-border/20 bg-card/20'
                    )}
                  >
                    <div className="mb-2 flex w-full items-center justify-between">
                      <button
                        type="button"
                        onClick={() => goTo(dayStr, 'today')}
                        aria-label={`Ver ${fmt.dateLong(dayStr)}`}
                        className="flex items-center gap-1 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-light/50"
                      >
                        <span className="text-[10px] font-semibold uppercase text-muted-foreground">
                          {fmt.weekdayShort(dayStr).replace('.', '')}
                        </span>
                        <span className={cn(
                          'flex h-5 w-5 items-center justify-center rounded-full text-xs font-bold',
                          isTodayDay ? 'bg-primary text-white' : 'text-foreground'
                        )}>
                          {Number(dayStr.slice(8))}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openCreate(dayStr)}
                        aria-label={`Nova atividade em ${fmt.date(dayStr)}`}
                        title="Nova atividade"
                        className="flex h-5 w-5 items-center justify-center rounded text-muted-foreground hover:text-brand-light md:hidden md:group-hover/day:flex"
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                    <div className="flex flex-col gap-1">
                      {dayActs.map((a) => (
                        <ActivityChip
                          key={a.id}
                          activity={a}
                          onToggle={handleToggle}
                          onClick={handleActivityClick}
                          compact
                          now={now}
                          fmt={fmt}
                        />
                      ))}
                      {dayActs.length === 0 && !stale && (
                        <span className="text-[10px] text-muted-foreground md:hidden">Sem atividades</span>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          {(view === 'today' || view === 'list') && (
            <ActivityList
              activities={view === 'today' ? activitiesFor(selectedDay) : sortedActivities}
              onToggle={handleToggle}
              onClick={handleActivityClick}
              emptyLabel={
                stale ? 'Carregando atividades…' : view === 'today' ? 'Nenhuma atividade neste dia' : 'Nenhuma atividade neste mês'
              }
              onCreateForDate={view === 'today' && !stale ? () => openCreate(selectedDay) : undefined}
              showDate={view === 'list'}
              now={now}
              fmt={fmt}
            />
          )}
        </>
      )}

      {/* Detalhe rápido da atividade */}
      {popover && (
        <div className="fixed inset-0 z-40" onClick={() => setPopover(null)}>
          <div
            className="absolute"
            style={{ top: popover.top, left: popover.left, width: POPOVER_WIDTH }}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-label={popover.activity.title}
          >
            <div className="rounded-xl border border-border/50 bg-background shadow-2xl">
              <div className="space-y-3 p-4">
                <div className="flex items-start gap-2">
                  <span className={cn('mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md', TYPE_COLORS[popover.activity.activity_type] ?? 'bg-brand-light/10 text-brand-light')}>
                    <ActivityTypeIcon type={popover.activity.activity_type} className="h-3.5 w-3.5" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold leading-snug text-foreground">{popover.activity.title}</p>
                    <p className={cn('mt-0.5 text-[11px] font-medium', isActivityOverdue(popover.activity, now, timezone) ? 'text-red-400' : 'text-muted-foreground')}>
                      <Clock className="mr-1 inline h-2.5 w-2.5" aria-hidden="true" />
                      {popover.activity.scheduled_start_at
                        ? fmt.dateTime(popover.activity.scheduled_start_at)
                        : popover.activity.due_date
                        ? `Prazo: ${fmt.date(fmt.dayKey(popover.activity.due_date))} (sem horário)`
                        : 'Sem data'}
                      {popover.activity.completed_at
                        ? ' · Concluída'
                        : isActivityOverdue(popover.activity, now, timezone) && ' · Atrasada'}
                    </p>
                  </div>
                </div>
                {(popover.activity.deal_title || popover.activity.lead_name || popover.activity.assignee_name) && (
                  <div className="space-y-1 text-[11px] text-muted-foreground">
                    {popover.activity.deal_title && (
                      <p className="flex items-center gap-1.5"><Building2 className="h-3 w-3" aria-hidden="true" />{popover.activity.deal_title}</p>
                    )}
                    {popover.activity.lead_name && (
                      <p className="flex items-center gap-1.5"><User className="h-3 w-3" aria-hidden="true" />{popover.activity.lead_name}</p>
                    )}
                    <p className="flex items-center gap-1.5">
                      <User className="h-3 w-3" aria-hidden="true" />
                      Responsável: {popover.activity.assignee_name ?? (popover.activity.assigned_to ? 'Membro' : 'Nenhum')}
                    </p>
                  </div>
                )}
                {popover.activity.notes && (
                  <p className="line-clamp-3 text-[11px] italic leading-relaxed text-muted-foreground">{popover.activity.notes}</p>
                )}
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => handleToggle(popover.activity.id, !popover.activity.completed_at)}
                    disabled={isPending}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-border/30 px-3 py-2 text-[11px] font-semibold text-foreground hover:bg-ink/5 disabled:opacity-50"
                  >
                    {popover.activity.completed_at ? 'Reabrir' : 'Concluir'}
                  </button>
                  <button
                    type="button"
                    onClick={() => { void handleOpenDeal(popover.activity.deal_id, popover.activity.id); setPopover(null) }}
                    disabled={sheetLoading}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-brand-light/10 px-3 py-2 text-[11px] font-bold text-brand-light transition-all hover:bg-brand-light/20 disabled:opacity-50"
                  >
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    {sheetLoading ? 'Carregando…' : 'Abrir negócio'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {showCreateModal && (
        <QuickCreateActivityModal
          initialDay={createInitialDay}
          members={members}
          currentUserId={defaultAssigneeId}
          onClose={() => setShowCreateModal(false)}
          onCreated={() => {
            setShowCreateModal(false)
            reload()
          }}
        />
      )}

      {sheetDeal && sheetPipeline && (
        <DealDetailSheet
          deal={sheetDeal}
          pipeline={sheetPipeline}
          allDeals={allDeals}
          members={members}
          isAdmin={isAdmin}
          currentUserId={currentUserId}
          currentUserName={members.find((m) => m.id === currentUserId)?.name ?? masterName}
          initialActivityId={sheetActivityId}
          onClose={() => { setSheetDeal(null); reload() }}
          onUpdate={(updated) => setSheetDeal(updated)}
          onDelete={() => { setSheetDeal(null); reload() }}
        />
      )}
    </div>
  )
}

function ActivityChip({
  activity,
  onToggle,
  onClick,
  compact = false,
  showDate = false,
  now,
  fmt,
}: {
  activity: CalendarActivity
  onToggle: (id: string, complete: boolean) => void
  onClick: (activity: CalendarActivity, anchor: HTMLElement) => void
  compact?: boolean
  showDate?: boolean
  now: Date
  fmt: Formatters
}) {
  const done = !!activity.completed_at
  const overdue = isActivityOverdue(activity, now, fmt.timezone)
  const color = done
    ? 'bg-green-500/10 border-green-500/20 text-green-400'
    : overdue
    ? 'bg-red-500/10 border-red-500/20 text-red-400'
    : TYPE_COLORS[activity.activity_type] ?? 'text-brand-light bg-brand-light/10'
  const when = showDate ? dateTimeLabel(activity, fmt) : timeLabel(activity, fmt)
  const toggleLabel = done ? `Reabrir "${activity.title}"` : `Concluir "${activity.title}"`

  if (compact) {
    return (
      <div className="group/chip flex w-full items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-medium transition-all">
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); onToggle(activity.id, !done) }}
          aria-label={toggleLabel}
          title={toggleLabel}
          className={cn('shrink-0 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-light/50', done ? 'text-green-400' : 'text-muted-foreground hover:text-green-400')}
        >
          {done ? <CheckCircle2 className="h-3 w-3" aria-hidden="true" /> : <Circle className="h-3 w-3" aria-hidden="true" />}
        </button>
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); onClick(activity, e.currentTarget) }}
          className={cn(
            'flex min-w-0 flex-1 items-center gap-1 truncate rounded border px-1 py-0.5 text-left group-hover/chip:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-light/50',
            color,
            done && 'line-through'
          )}
        >
          {when && <span className="shrink-0 opacity-80">{when}</span>}
          <span className="truncate">{activity.title}</span>
        </button>
      </div>
    )
  }

  return (
    <div
      className={cn(
        'group flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-all',
        done ? 'border-border/20 bg-card/20 opacity-60' : overdue ? 'border-red-500/20 bg-red-500/5' : 'border-border/30 bg-card/30 hover:bg-card/50'
      )}
      onClick={(e) => { e.stopPropagation(); onClick(activity, e.currentTarget) }}
    >
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); onToggle(activity.id, !done) }}
        aria-label={toggleLabel}
        title={toggleLabel}
        className={cn('mt-0.5 shrink-0 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-light/50', done ? 'text-green-400' : 'text-muted-foreground hover:text-green-400')}
      >
        {done ? <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> : <Circle className="h-4 w-4" aria-hidden="true" />}
      </button>

      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span className={cn(
              'flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-[10px]',
              TYPE_COLORS[activity.activity_type] ?? 'text-brand-light bg-brand-light/10'
            )}>
              <ActivityTypeIcon type={activity.activity_type} className="h-3 w-3" />
            </span>
            <span className={cn('truncate text-sm font-medium', done && 'text-muted-foreground line-through')}>
              {activity.title}
            </span>
          </div>
          {when && (
            <span className={cn(
              'flex shrink-0 items-center gap-1 text-[10px] font-medium',
              overdue ? 'text-red-400' : 'text-muted-foreground'
            )}>
              <Clock className="h-2.5 w-2.5" aria-hidden="true" />
              {when}
            </span>
          )}
        </div>

        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5">
          {activity.deal_title && (
            <span className="flex items-center gap-1 text-[10.5px] text-muted-foreground">
              <Building2 className="h-3 w-3" aria-hidden="true" />
              {activity.deal_title}
            </span>
          )}
          {activity.lead_name && (
            <span className="flex items-center gap-1 text-[10.5px] text-muted-foreground">
              <User className="h-3 w-3" aria-hidden="true" />
              {activity.lead_name}
            </span>
          )}
          {activity.assignee_name && (
            <span className="flex items-center gap-1 text-[10.5px] text-muted-foreground">
              <User className="h-3 w-3" aria-hidden="true" />
              {activity.assignee_name}
            </span>
          )}
        </div>

        {activity.notes && (
          <p className="mt-1 line-clamp-2 text-[10.5px] leading-relaxed text-muted-foreground">
            {activity.notes}
          </p>
        )}
      </div>
    </div>
  )
}

function ActivityList({
  activities,
  onToggle,
  onClick,
  emptyLabel,
  onCreateForDate,
  showDate,
  now,
  fmt,
}: {
  activities: CalendarActivity[]
  onToggle: (id: string, complete: boolean) => void
  onClick: (activity: CalendarActivity, anchor: HTMLElement) => void
  emptyLabel: string
  onCreateForDate?: () => void
  showDate: boolean
  now: Date
  fmt: Formatters
}) {
  if (activities.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-border/20 bg-card/20 py-16 text-center">
        <CalendarDays className="mb-3 h-10 w-10 text-muted-foreground/20" aria-hidden="true" />
        <p className="text-sm text-muted-foreground">{emptyLabel}</p>
        {onCreateForDate && (
          <button
            type="button"
            onClick={onCreateForDate}
            className="mt-4 flex items-center gap-1.5 rounded-lg bg-brand-light/10 px-4 py-2 text-xs font-bold text-brand-light transition-all hover:bg-brand-light/20"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Criar atividade para este dia
          </button>
        )}
      </div>
    )
  }

  const pending = activities.filter((a) => !a.completed_at)
  const done = activities.filter((a) => a.completed_at)

  return (
    <div className="flex flex-col gap-4">
      {pending.length > 0 && (
        <div className="flex flex-col gap-2">
          {pending.map((a) => (
            <ActivityChip key={a.id} activity={a} onToggle={onToggle} onClick={onClick} showDate={showDate} now={now} fmt={fmt} />
          ))}
        </div>
      )}
      {done.length > 0 && (
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-2 px-1">
            <div className="h-px flex-1 bg-border/20" />
            <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              Concluídas ({done.length})
            </span>
            <div className="h-px flex-1 bg-border/20" />
          </div>
          {done.map((a) => (
            <ActivityChip key={a.id} activity={a} onToggle={onToggle} onClick={onClick} showDate={showDate} now={now} fmt={fmt} />
          ))}
        </div>
      )}
    </div>
  )
}
