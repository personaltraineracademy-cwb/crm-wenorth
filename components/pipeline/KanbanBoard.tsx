'use client'

import { useCallback, useRef, useState, useMemo, useTransition, useEffect } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  pointerWithin,
  rectIntersection,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core'
import {
  LayoutGrid,
  List,
  ChevronDown,
  UserCircle,
  ArrowUpDown,
  SlidersHorizontal,
  Plus,
  X,
  Trophy,
  XCircle,
  Settings,
  Check,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { toast } from 'sonner'
import { moveDeal, type DealRow } from '@/lib/actions/deals'
import type { PipelineWithStages } from '@/lib/actions/pipelines'
import { useFormatters } from '@/components/providers/workspace-locale-provider'
import { cn } from '@/lib/utils/cn'
import { KanbanColumn } from './KanbanColumn'
import { DealCard } from './DealCard'
import { DealForm } from './DealForm'
import { PipelineSettingsModal } from './PipelineSettingsModal'
import { DealDetailSheet } from './DealDetailSheet'
import { LostReasonDialog } from './LostReasonDialog'

interface KanbanBoardProps {
  pipelines: PipelineWithStages[]
  initialDeals: DealRow[]
  initialMembers?: { id: string; name: string }[]
  currentUserId?: string
  isAdmin?: boolean
  /** Login mestre na conta de um cliente: não há "Minhas negociações". */
  inMasterEntry?: boolean
  /** Nome do login mestre, que não está em `initialMembers`. */
  masterName?: string | null
}

type StatusFilter = 'all' | 'open' | 'won' | 'lost'
type TemperatureFilter = 'all' | 'cold' | 'warm' | 'hot'
type ActivityFilter = 'all' | 'pending' | 'done' | 'none'
type DealStatus = 'open' | 'won' | 'lost'
type SortBy = 'created_desc' | 'created_asc' | 'alpha_asc' | 'alpha_desc' | 'close_date' | 'next_task' | 'value_desc' | 'time_in_stage'

type OpenDropdown = 'pipeline' | 'owner' | 'status' | 'sort' | 'advanced' | null

const STATUS_OPTIONS: { value: StatusFilter; label: string }[] = [
  { value: 'all',  label: 'Todos os status' },
  { value: 'open', label: 'Em andamento' },
  { value: 'won',  label: 'Ganho' },
  { value: 'lost', label: 'Perdido' },
]

const SORT_OPTIONS: { value: SortBy; label: string }[] = [
  { value: 'created_desc',  label: 'Criadas por último' },
  { value: 'created_asc',   label: 'Criadas primeiro' },
  { value: 'alpha_asc',     label: 'Alfabética A-Z' },
  { value: 'alpha_desc',    label: 'Alfabética Z-A' },
  { value: 'value_desc',    label: 'Maior valor' },
  { value: 'close_date',    label: 'Previsão de fechamento' },
  { value: 'next_task',     label: 'Próxima tarefa' },
  { value: 'time_in_stage', label: 'Mais parado na etapa' },
]

const TEMPERATURE_FILTERS: { value: TemperatureFilter; label: string }[] = [
  { value: 'all', label: 'Todas' },
  { value: 'cold', label: 'Frio' },
  { value: 'warm', label: 'Morno' },
  { value: 'hot', label: 'Quente' },
]

const ACTIVITY_FILTERS: { value: ActivityFilter; label: string }[] = [
  { value: 'all', label: 'Todas' },
  { value: 'pending', label: 'Pendentes' },
  { value: 'done', label: 'Concluídas' },
  { value: 'none', label: 'Sem atividade' },
]

function dealStatusForStage(statusKind?: string): DealStatus {
  if (statusKind === 'won') return 'won'
  if (statusKind === 'lost') return 'lost'
  return 'open'
}

// Vale a etapa sob o ponteiro: pela área do cartão, soltar sobre "Ganho" caía em "Perdido" ao lado.
// Sem ponteiro (teclado), volta à regra padrão.
const collisionDetection: CollisionDetection = (args) => {
  const hits = pointerWithin(args)
  return hits.length > 0 ? hits : rectIntersection(args)
}

// Troca a URL sem ir ao servidor (o Next 14.2 sincroniza useSearchParams com
// history.replaceState). A chave da página inclui os parâmetros da URL, então
// router.replace remontaria o quadro inteiro.
function replaceUrlOnly(params: URLSearchParams) {
  const rest = params.toString()
  // Estado null: com o estado interno do Next, ele ignoraria a troca e
  // useSearchParams ficaria com a URL antiga.
  window.history.replaceState(null, '',rest ? `/pipeline?${rest}` : '/pipeline')
}

export function KanbanBoard({ pipelines, initialDeals, initialMembers = [], currentUserId, isAdmin = false, inMasterEntry = false, masterName = null }: KanbanBoardProps) {
  const router = useRouter()
  const searchParams = useSearchParams()

  const fmt = useFormatters()
  const [deals, setDeals] = useState<DealRow[]>(initialDeals)
  // Funil pedido na URL só vale se existir (e o usuário tiver acesso). Senão,
  // cai no primeiro funil em vez de deixar a tela morta.
  const requestedPipelineId = searchParams.get('id')
  const activePipelineId = requestedPipelineId && pipelines.some((p) => p.id === requestedPipelineId)
    ? requestedPipelineId
    : (pipelines[0]?.id ?? '')
  const [activeId, setActiveId] = useState<string | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [selectedDeal, setSelectedDeal] = useState<DealRow | null>(null)
  const [defaultStageId, setDefaultStageId] = useState<string>('')
  const [settingsModalOpen, setSettingsModalOpen] = useState(false)
  const [editingPipeline, setEditingPipeline] = useState<PipelineWithStages | null>(null)
  const [detailDeal, setDetailDeal] = useState<DealRow | null>(null)
  const [detailStartsWithNewActivity, setDetailStartsWithNewActivity] = useState(false)
  /** Movimento para a etapa de perda esperando o motivo. */
  const [pendingLostMove, setPendingLostMove] = useState<{ dealId: string; stageId: string } | null>(null)

  // Filters
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('open')
  const [selectedOwners, setSelectedOwners] = useState<string[]>([])
  const [ownerSearch, setOwnerSearch] = useState('')
  const [sortBy, setSortBy] = useState<SortBy>('created_desc')
  const [temperatureFilter, setTemperatureFilter] = useState<TemperatureFilter>('all')
  const [activityFilter, setActivityFilter] = useState<ActivityFilter>('all')
  const [openDropdown, setOpenDropdown] = useState<OpenDropdown>(null)

  const wasDragging = useRef(false)
  const toolbarRef = useRef<HTMLDivElement>(null)
  const [, startTransition] = useTransition()

  // Close dropdown when clicking outside toolbar
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (toolbarRef.current && !toolbarRef.current.contains(e.target as Node)) {
        setOpenDropdown(null)
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenDropdown(null)
    }
    document.addEventListener('mousedown', handler)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', handler)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [])

  useEffect(() => { setDeals(initialDeals) }, [initialDeals])

  // ?id= de um funil inexistente ou sem acesso: avisa e limpa a URL (o quadro
  // já mostra o primeiro funil). O id fixo do toast evita aviso repetido.
  const requestedPipelineMissing = !!requestedPipelineId && !pipelines.some((p) => p.id === requestedPipelineId)
  useEffect(() => {
    if (!requestedPipelineMissing) return
    toast.error('Funil não encontrado ou sem acesso. Mostrando outro funil.', { id: 'funil-sem-acesso' })
    const params = new URLSearchParams(searchParams.toString())
    params.delete('id')
    replaceUrlOnly(params)
  }, [requestedPipelineMissing, searchParams])

  // Link direto /pipeline?deal=ID (notificação, e-mail de lembrete, calendário).
  // O negócio sempre abre NO FUNIL DELE: se for de outro funil, a URL troca de
  // funil primeiro. Antes a folha abria com as etapas do funil errado e deixava
  // mover o negócio para uma etapa de outro funil.
  useEffect(() => {
    const dealId = searchParams.get('deal')
    if (!dealId) return
    const target = deals.find((d) => d.id === dealId)
    const params = new URLSearchParams(searchParams.toString())

    if (target && target.pipeline_id !== activePipelineId && pipelines.some((p) => p.id === target.pipeline_id)) {
      params.set('id', target.pipeline_id)
      router.replace(`/pipeline?${params.toString()}`, { scroll: false })
      return
    }

    if (target && target.pipeline_id === activePipelineId) {
      setDetailStartsWithNewActivity(false)
      setDetailDeal(target)
    } else {
      toast.error('Negócio não encontrado ou sem acesso.', { id: 'negocio-sem-acesso' })
    }
    params.delete('deal')
    // Só limpa a barra de endereço. router.replace refazia a página no servidor e,
    // quando a resposta chegava, remontava o quadro e fechava a folha recém-aberta.
    replaceUrlOnly(params)
  }, [searchParams, deals, activePipelineId, pipelines, router])

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
    useSensor(KeyboardSensor),
  )

  const activePipeline = pipelines.find((p) => p.id === activePipelineId)
  const stages = useMemo(() => activePipeline?.stages ?? [], [activePipeline])
  const stageStatusMap = useMemo(
    () => new Map(stages.map((s) => [s.id, dealStatusForStage(s.status_kind)])),
    [stages]
  )
  const terminalStageIds = useMemo(() => ({
    won:  stages.find((s) => s.status_kind === 'won')?.id  ?? null,
    lost: stages.find((s) => s.status_kind === 'lost')?.id ?? null,
  }), [stages])
  const getVisibleStageId = useCallback((deal: DealRow) => {
    if (deal.status === 'won'  && terminalStageIds.won)  return terminalStageIds.won
    if (deal.status === 'lost' && terminalStageIds.lost) return terminalStageIds.lost
    return deal.stage_id
  }, [terminalStageIds])

  const collapseTerminals = statusFilter === 'open'
  const visibleStages = useMemo(
    () => collapseTerminals ? stages.filter((s) => s.status_kind !== 'won' && s.status_kind !== 'lost') : stages,
    [stages, collapseTerminals]
  )

  // Filtros de responsável, temperatura e atividade. Valem para as colunas E
  // para as pílulas Ganho/Perdido (antes as pílulas ignoravam esses filtros).
  const matchesSideFilters = useCallback((d: DealRow) => {
    if (selectedOwners.length > 0 && !selectedOwners.includes(d.owner_id)) return false
    if (temperatureFilter !== 'all' && d.temperature !== temperatureFilter) return false
    if (activityFilter === 'pending' && !(d.activities_total > 0 && d.activities_done < d.activities_total)) return false
    if (activityFilter === 'done' && !(d.activities_total > 0 && d.activities_done === d.activities_total)) return false
    if (activityFilter === 'none' && d.activities_total !== 0) return false
    return true
  }, [selectedOwners, temperatureFilter, activityFilter])

  const pipelineDeals = useMemo(() => {
    const filtered = deals.filter((d) => {
      if (d.pipeline_id !== activePipelineId) return false
      if (statusFilter !== 'all') {
        const effectiveStatus = stageStatusMap.get(getVisibleStageId(d)) ?? d.status
        if (effectiveStatus !== statusFilter) return false
      }
      return matchesSideFilters(d)
    })

    const sorted = [...filtered]
    if (sortBy === 'created_desc') {
      sorted.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    } else if (sortBy === 'created_asc') {
      sorted.sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
    } else if (sortBy === 'alpha_asc') {
      sorted.sort((a, b) => (a.lead?.name ?? a.title).localeCompare(b.lead?.name ?? b.title))
    } else if (sortBy === 'alpha_desc') {
      sorted.sort((a, b) => (b.lead?.name ?? b.title).localeCompare(a.lead?.name ?? a.title))
    } else if (sortBy === 'value_desc') {
      sorted.sort((a, b) => (b.value ?? 0) - (a.value ?? 0))
    } else if (sortBy === 'close_date') {
      sorted.sort((a, b) => {
        const aD = a.expected_close_date ?? a.due_date
        const bD = b.expected_close_date ?? b.due_date
        if (!aD && !bD) return 0
        if (!aD) return 1
        if (!bD) return -1
        // Dias puros 'AAAA-MM-DD': comparar o texto já dá a ordem certa.
        return aD.localeCompare(bD)
      })
    } else if (sortBy === 'next_task') {
      sorted.sort((a, b) => {
        if (!a.next_activity_at) return 1
        if (!b.next_activity_at) return -1
        return new Date(a.next_activity_at).getTime() - new Date(b.next_activity_at).getTime()
      })
    } else if (sortBy === 'time_in_stage') {
      sorted.sort(
        (a, b) => new Date(a.stage_entered_at ?? a.updated_at).getTime() - new Date(b.stage_entered_at ?? b.updated_at).getTime()
      )
    }

    return sorted
  }, [deals, activePipelineId, statusFilter, sortBy, stageStatusMap, getVisibleStageId, matchesSideFilters])

  const activeDeal = activeId ? deals.find((d) => d.id === activeId) : null

  const stats = useMemo(() => ({
    total: pipelineDeals.length,
    pipelineValue: pipelineDeals.reduce((s, d) => s + (d.value ?? 0), 0),
  }), [pipelineDeals])

  const terminalStats = useMemo(() => {
    const inPipeline = deals.filter((d) => d.pipeline_id === activePipelineId && matchesSideFilters(d))
    const won  = inPipeline.filter((d) => d.status === 'won')
    const lost = inPipeline.filter((d) => d.status === 'lost')
    return {
      won:  { count: won.length,  value: won.reduce((s, d)  => s + (d.value ?? 0), 0) },
      lost: { count: lost.length, value: lost.reduce((s, d) => s + (d.value ?? 0), 0) },
    }
  }, [deals, activePipelineId, matchesSideFilters])

  const dealTitle  = useCallback((id: string | number) => deals.find((d) => d.id === id)?.title ?? 'negócio', [deals])
  const stageName  = useCallback((id: string | number | undefined) => stages.find((s) => s.id === id)?.name ?? 'etapa', [stages])
  const announcements = useMemo(() => ({
    onDragStart: ({ active }: { active: { id: string | number } }) =>
      `Negócio ${dealTitle(active.id)} selecionado. Use as setas para mover.`,
    onDragOver: ({ active, over }: { active: { id: string | number }; over: { id: string | number } | null }) =>
      over ? `${dealTitle(active.id)} sobre a etapa ${stageName(over.id)}.` : undefined,
    onDragEnd: ({ active, over }: { active: { id: string | number }; over: { id: string | number } | null }) =>
      over ? `${dealTitle(active.id)} solto na etapa ${stageName(over.id)}.` : `${dealTitle(active.id)} solto.`,
    onDragCancel: ({ active }: { active: { id: string | number } }) =>
      `Movimentação de ${dealTitle(active.id)} cancelada.`,
  }), [dealTitle, stageName])

  function handleDragStart({ active }: DragStartEvent) {
    wasDragging.current = true
    setActiveId(active.id as string)
  }

  function handleDragEnd({ active, over }: DragEndEvent) {
    setActiveId(null)
    setTimeout(() => { wasDragging.current = false }, 0)
    if (!over || active.id === over.id) return
    const targetStageId = String(over.id)
    const targetStage = stages.find((s) => s.id === targetStageId)
    if (!targetStage) return
    const dealId = String(active.id)
    const deal = deals.find((d) => d.id === dealId)
    // Só move dentro do funil do próprio negócio.
    if (!deal || deal.pipeline_id !== activePipelineId || targetStage.pipeline_id !== deal.pipeline_id) return
    if (deal.stage_id === targetStageId) return

    if (targetStage.status_kind === 'lost') {
      setPendingLostMove({ dealId, stageId: targetStageId })
      return
    }
    performMove(dealId, targetStageId)
  }

  /**
   * Move otimista: o cartão muda de coluna na hora e volta sozinho se o
   * servidor recusar ou a conexão cair. O desfazer mexe só neste negócio
   * (antes restaurava a lista inteira e desfazia outros movimentos).
   */
  function performMove(dealId: string, targetStageId: string, lostReason?: string | null) {
    const targetStage = stages.find((s) => s.id === targetStageId)
    const before = deals.find((d) => d.id === dealId)
    if (!targetStage || !before) return
    const nextStatus = dealStatusForStage(targetStage.status_kind)

    setDeals((prev) => prev.map((d) => (d.id === dealId
      ? {
          ...d,
          stage_id: targetStageId,
          status: nextStatus,
          stage_entered_at: new Date().toISOString(),
          lost_reason: nextStatus === 'lost' ? (lostReason ?? null) : null,
        }
      : d)))

    const restore = (message: string) => {
      setDeals((prev) => prev.map((d) => (d.id === dealId
        ? { ...d, stage_id: before.stage_id, status: before.status, stage_entered_at: before.stage_entered_at, lost_reason: before.lost_reason, closed_at: before.closed_at }
        : d)))
      toast.error(message)
    }

    startTransition(async () => {
      try {
        const result = await moveDeal(dealId, targetStageId, nextStatus === 'lost' ? { lostReason: lostReason ?? null } : undefined)
        if (result.error) { restore(result.error); return }
        const saved = result.deal
        if (saved) {
          setDeals((prev) => prev.map((d) => (d.id === dealId ? { ...d, ...saved } : d)))
        }
        toast.success(`Movido para "${targetStage.name}"`)
      } catch {
        restore('Não foi possível mover o negócio. Verifique a conexão e tente de novo.')
      }
    })
  }

  function handleAddDeal(stageId: string) {
    setSelectedDeal(null)
    setDefaultStageId(stageId)
    setFormOpen(true)
  }

  function handleOpenDetail(deal: DealRow) {
    setDetailStartsWithNewActivity(false)
    setDetailDeal(deal)
  }

  function handleCreateTask(deal: DealRow) {
    setDetailStartsWithNewActivity(true)
    setDetailDeal(deal)
  }

  const currentUserName = initialMembers.find((m) => m.id === currentUserId)?.name ?? masterName
  const dealCountsByStage = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const d of deals) counts[d.stage_id] = (counts[d.stage_id] ?? 0) + 1
    return counts
  }, [deals])
  const pendingLostDeal = pendingLostMove ? deals.find((d) => d.id === pendingLostMove.dealId) : null
  const pendingLostStage = pendingLostMove ? stages.find((s) => s.id === pendingLostMove.stageId) : null

  // ── Derived filter state for UI ──
  const currentSortLabel  = SORT_OPTIONS.find((o) => o.value === sortBy)?.label ?? 'Ordenar'
  const currentStatusLabel = statusFilter === 'all' ? 'Todos os status' : STATUS_OPTIONS.find((o) => o.value === statusFilter)?.label ?? 'Status'
  const ownerLabel =
    selectedOwners.length === 0 ? 'Todas as negociações' :
    selectedOwners.length === 1 && selectedOwners[0] === currentUserId ? 'Minhas negociações' :
    `${selectedOwners.length} ${selectedOwners.length > 1 ? 'responsáveis' : 'responsável'}`
  const advancedActive = temperatureFilter !== 'all' || activityFilter !== 'all'
  const totalActiveFilters =
    (statusFilter !== 'open' ? 1 : 0) +
    (selectedOwners.length > 0 ? 1 : 0) +
    (temperatureFilter !== 'all' ? 1 : 0) +
    (activityFilter !== 'all' ? 1 : 0) +
    (sortBy !== 'created_desc' ? 1 : 0)

  const filteredMembers = initialMembers.filter((m) =>
    m.name.toLowerCase().includes(ownerSearch.toLowerCase())
  )

  function toggleOwner(id: string) {
    setSelectedOwners((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    )
  }

  function selectMyDeals() {
    if (!currentUserId) return
    setSelectedOwners([currentUserId])
    setOpenDropdown(null)
  }

  function clearOwners() {
    setSelectedOwners([])
    setOwnerSearch('')
    setOpenDropdown(null)
  }

  if (!activePipeline) {
    return (
      <>
        <div className="flex min-h-64 flex-col items-center justify-center gap-3 rounded-xl border border-dashed px-6 py-10 text-center">
          <p className="text-sm font-semibold text-foreground">Nenhum funil disponível</p>
          {isAdmin ? (
            <>
              <p className="max-w-sm text-sm text-muted-foreground">
                Crie o primeiro funil de vendas para começar a organizar seus negócios.
              </p>
              <Button size="sm" className="gap-1.5" onClick={() => { setEditingPipeline(null); setSettingsModalOpen(true) }}>
                <Plus className="h-3.5 w-3.5" />
                Criar funil
              </Button>
            </>
          ) : (
            <p className="max-w-sm text-sm text-muted-foreground">
              Você ainda não foi incluído em nenhum funil. Peça a um administrador do workspace para criar um funil ou dar acesso a você.
            </p>
          )}
        </div>
        {isAdmin && (
          <PipelineSettingsModal
            open={settingsModalOpen}
            onOpenChange={setSettingsModalOpen}
            pipeline={null}
            onSaveSuccess={() => router.refresh()}
          />
        )}
      </>
    )
  }

  return (
    <>
      {/* ── Toolbar ─────────────────────────────────────────────────── */}
      <div ref={toolbarRef} className="mb-3 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          {/* View toggle */}
          <div className="flex items-center rounded-lg border border-border/40 bg-card/60 p-0.5">
            <button
              type="button"
              aria-pressed="true"
              aria-label="Visão em quadro (Kanban)"
              className="flex h-7 w-7 items-center justify-center rounded-md bg-primary text-primary-foreground transition-colors"
              title="Quadro"
            >
              <LayoutGrid className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => router.push('/leads')}
              aria-label="Ver em lista (Leads)"
              className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:text-foreground"
              title="Lista"
            >
              <List className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* ── Pipeline dropdown ── */}
          <PillDropdown
            label={activePipeline.name}
            open={openDropdown === 'pipeline'}
            onToggle={() => setOpenDropdown((o) => (o === 'pipeline' ? null : 'pipeline'))}
            icon={<span className="text-muted-foreground">≡</span>}
          >
            <div className="min-w-[180px] py-1">
              <p className="px-3 pb-1 pt-2 text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
                Funil de vendas
              </p>
              {pipelines.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => { setOpenDropdown(null); if (p.id !== activePipelineId) router.push(`/pipeline?id=${p.id}`) }}
                  className={cn(
                    'flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] transition-colors hover:bg-ink/5',
                    p.id === activePipelineId ? 'font-semibold text-brand-light' : 'text-foreground'
                  )}
                >
                  {p.id === activePipelineId && <Check className="h-3.5 w-3.5 text-brand-light" />}
                  {p.id !== activePipelineId && <span className="w-3.5" />}
                  {p.name}
                </button>
              ))}
            </div>
          </PillDropdown>

          {/* ── Owner dropdown ── */}
          <PillDropdown
            label={ownerLabel}
            open={openDropdown === 'owner'}
            onToggle={() => { setOwnerSearch(''); setOpenDropdown((o) => (o === 'owner' ? null : 'owner')) }}
            icon={<UserCircle className="h-3.5 w-3.5 text-muted-foreground" />}
            active={selectedOwners.length > 0}
          >
            <div className="w-[240px]">
              <div className="p-2">
                <input
                  autoFocus
                  type="text"
                  placeholder="Pesquisar..."
                  aria-label="Pesquisar responsável"
                  value={ownerSearch}
                  onChange={(e) => setOwnerSearch(e.target.value)}
                  className="h-8 w-full rounded-lg border border-border/40 bg-[rgb(var(--pf-bunker))] px-3 text-[13px] text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-brand-light/40"
                />
              </div>
              {!ownerSearch && (
                <>
                  <button
                    type="button"
                    onClick={() => { setSelectedOwners([]); setOpenDropdown(null) }}
                    className={cn('flex w-full items-center gap-2 px-3 py-2 text-[13px] transition-colors hover:bg-ink/5', selectedOwners.length === 0 && 'font-semibold text-brand-light')}
                  >
                    {selectedOwners.length === 0 && <Check className="h-3.5 w-3.5" />}
                    {selectedOwners.length !== 0 && <span className="w-3.5" />}
                    Todas as negociações
                  </button>
                  {currentUserId && !inMasterEntry && (
                    <button
                      type="button"
                      onClick={selectMyDeals}
                      className={cn('flex w-full items-center gap-2 px-3 py-2 text-[13px] transition-colors hover:bg-ink/5', selectedOwners.length === 1 && selectedOwners[0] === currentUserId && 'font-semibold text-brand-light')}
                    >
                      {selectedOwners.length === 1 && selectedOwners[0] === currentUserId
                        ? <Check className="h-3.5 w-3.5" />
                        : <span className="w-3.5" />}
                      Minhas negociações
                    </button>
                  )}
                  <div className="mx-3 my-1 border-t border-border/30" />
                </>
              )}
              <p className="px-3 pb-1 pt-1 text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
                Responsáveis
              </p>
              <div className="max-h-[200px] overflow-y-auto">
                {filteredMembers.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => toggleOwner(m.id)}
                    className="flex w-full items-center gap-2.5 px-3 py-2 text-[13px] transition-colors hover:bg-ink/5"
                  >
                    <span
                      className={cn(
                        'flex h-4 w-4 flex-shrink-0 items-center justify-center rounded border transition-colors',
                        selectedOwners.includes(m.id)
                          ? 'border-brand-light bg-primary text-primary-foreground'
                          : 'border-border/60 bg-transparent'
                      )}
                    >
                      {selectedOwners.includes(m.id) && <Check className="h-2.5 w-2.5" />}
                    </span>
                    <span className="truncate text-foreground">{m.name}</span>
                  </button>
                ))}
                {filteredMembers.length === 0 && (
                  <p className="px-3 py-3 text-[12px] text-muted-foreground">Nenhum responsável encontrado</p>
                )}
              </div>
              <div className="flex items-center gap-2 border-t border-border/30 p-2">
                <button
                  type="button"
                  onClick={clearOwners}
                  className="flex-1 rounded-lg border border-border/40 py-1.5 text-[12px] text-muted-foreground transition-colors hover:border-border/70 hover:text-foreground"
                >
                  Limpar
                </button>
                <button
                  type="button"
                  onClick={() => setOpenDropdown(null)}
                  className="flex-1 rounded-lg bg-primary py-1.5 text-[12px] font-semibold text-primary-foreground transition-opacity hover:opacity-90"
                >
                  Aplicar
                </button>
              </div>
            </div>
          </PillDropdown>

          {/* ── Status dropdown ── */}
          <PillDropdown
            label={currentStatusLabel}
            open={openDropdown === 'status'}
            onToggle={() => setOpenDropdown((o) => (o === 'status' ? null : 'status'))}
            active={statusFilter !== 'all'}
          >
            <div className="min-w-[180px] py-1">
              <p className="px-3 pb-1 pt-2 text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
                Status da negociação
              </p>
              {STATUS_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => { setStatusFilter(opt.value); setOpenDropdown(null) }}
                  className={cn(
                    'flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] transition-colors hover:bg-ink/5',
                    statusFilter === opt.value ? 'font-semibold text-brand-light' : 'text-foreground'
                  )}
                >
                  {statusFilter === opt.value ? <Check className="h-3.5 w-3.5 text-brand-light" /> : <span className="w-3.5" />}
                  {opt.label}
                </button>
              ))}
            </div>
          </PillDropdown>

          {/* ── Sort dropdown ── */}
          <PillDropdown
            label={currentSortLabel}
            open={openDropdown === 'sort'}
            onToggle={() => setOpenDropdown((o) => (o === 'sort' ? null : 'sort'))}
            icon={<ArrowUpDown className="h-3.5 w-3.5 text-muted-foreground" />}
            active={sortBy !== 'created_desc'}
          >
            <div className="min-w-[210px] py-1">
              <p className="px-3 pb-1 pt-2 text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
                Ordenação
              </p>
              {SORT_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => { setSortBy(opt.value); setOpenDropdown(null) }}
                  className={cn(
                    'flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] transition-colors hover:bg-ink/5',
                    sortBy === opt.value ? 'font-semibold text-brand-light' : 'text-foreground'
                  )}
                >
                  {sortBy === opt.value ? <Check className="h-3.5 w-3.5 text-brand-light" /> : <span className="w-3.5" />}
                  {opt.label}
                </button>
              ))}
            </div>
          </PillDropdown>

          {/* ── Advanced filters button ── */}
          <PillDropdown
            label={`Filtros${totalActiveFilters > 0 ? ` (${totalActiveFilters})` : ''}`}
            open={openDropdown === 'advanced'}
            onToggle={() => setOpenDropdown((o) => (o === 'advanced' ? null : 'advanced'))}
            icon={<SlidersHorizontal className="h-3.5 w-3.5 text-muted-foreground" />}
            active={advancedActive}
          >
            <div className="w-[260px] p-3 space-y-3">
              <div>
                <p className="mb-1.5 text-[10px] font-bold uppercase tracking-widest text-muted-foreground">Temperatura</p>
                <div className="flex flex-wrap gap-1.5">
                  {TEMPERATURE_FILTERS.map((f) => (
                    <button
                      key={f.value}
                      type="button"
                      onClick={() => setTemperatureFilter(f.value)}
                      className={cn(
                        'rounded-lg px-2.5 py-1 text-[11.5px] font-medium transition-colors border',
                        temperatureFilter === f.value
                          ? 'border-brand-light/40 bg-brand-light/10 text-brand-light'
                          : 'border-border/40 text-muted-foreground hover:border-border/70 hover:text-foreground'
                      )}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <p className="mb-1.5 text-[10px] font-bold uppercase tracking-widest text-muted-foreground">Atividades</p>
                <div className="flex flex-wrap gap-1.5">
                  {ACTIVITY_FILTERS.map((f) => (
                    <button
                      key={f.value}
                      type="button"
                      onClick={() => setActivityFilter(f.value)}
                      className={cn(
                        'rounded-lg px-2.5 py-1 text-[11.5px] font-medium transition-colors border',
                        activityFilter === f.value
                          ? 'border-brand-light/40 bg-brand-light/10 text-brand-light'
                          : 'border-border/40 text-muted-foreground hover:border-border/70 hover:text-foreground'
                      )}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>
              {advancedActive && (
                <button
                  type="button"
                  onClick={() => { setTemperatureFilter('all'); setActivityFilter('all') }}
                  className="flex items-center gap-1 text-[11.5px] text-muted-foreground transition-colors hover:text-foreground"
                >
                  <X className="h-3 w-3" /> Limpar filtros
                </button>
              )}
            </div>
          </PillDropdown>

          {/* ── Right actions ── */}
          <div className="ml-auto flex shrink-0 items-center gap-1.5">
            {isAdmin && (
              <button
                type="button"
                onClick={() => { setEditingPipeline(activePipeline); setSettingsModalOpen(true) }}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-border/40 bg-card/60 text-muted-foreground transition-colors hover:border-border/70 hover:text-foreground"
                title="Configurar funil"
                aria-label="Configurar funil"
              >
                <Settings className="h-3.5 w-3.5" />
              </button>
            )}
            <Button
              size="sm"
              className="h-8 gap-1.5 text-[12.5px]"
              onClick={() => handleAddDeal(visibleStages[0]?.id ?? stages[0]?.id ?? '')}
            >
              <Plus className="h-3.5 w-3.5" />
              Criar
            </Button>
          </div>
        </div>

        {/* Active filter chips */}
        {(stats.total > 0 || selectedOwners.length > 0 || statusFilter !== 'open') && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-full bg-muted/20 px-2.5 py-0.5 text-[11.5px] font-medium text-muted-foreground">
              {stats.total} {stats.total === 1 ? 'negociação' : 'negociações'} · {fmt.currencyValue(stats.pipelineValue)}
            </span>
            {statusFilter !== 'all' && (
              <FilterChip
                label={STATUS_OPTIONS.find((o) => o.value === statusFilter)?.label ?? ''}
                onRemove={() => setStatusFilter('all')}
              />
            )}
            {selectedOwners.length > 0 && (
              <FilterChip label={ownerLabel} onRemove={clearOwners} />
            )}
            {temperatureFilter !== 'all' && (
              <FilterChip
                label={TEMPERATURE_FILTERS.find((f) => f.value === temperatureFilter)?.label ?? ''}
                onRemove={() => setTemperatureFilter('all')}
              />
            )}
            {activityFilter !== 'all' && (
              <FilterChip
                label={ACTIVITY_FILTERS.find((f) => f.value === activityFilter)?.label ?? ''}
                onRemove={() => setActivityFilter('all')}
              />
            )}
          </div>
        )}
      </div>

      {/* ── Kanban board ─────────────────────────────────────────────── */}
      <DndContext id="pipeline-kanban" sensors={sensors} collisionDetection={collisionDetection} onDragStart={handleDragStart} onDragEnd={handleDragEnd} accessibility={{ announcements }}>
        {/* O quadro ocupa o resto da altura da tela: cada coluna vai até embaixo e
            os cartões rolam dentro dela. Em tela baixa, a página rola. */}
        <div className="kanban-board flex min-h-[420px] flex-1 gap-3 overflow-x-auto overflow-y-hidden pb-4 pt-1">
          {visibleStages.map((stage, index) => {
            const stageDeals = pipelineDeals.filter((d) => getVisibleStageId(d) === stage.id)
            return (
              <KanbanColumn
                key={stage.id}
                stage={stage}
                deals={stageDeals}
                columnIndex={index}
                onAddDeal={handleAddDeal}
                onEditDeal={handleOpenDetail}
                onCreateTask={handleCreateTask}
                wasDragging={wasDragging}
              />
            )
          })}

          {collapseTerminals && (
            <div className="flex flex-shrink-0 flex-col gap-2">
              {terminalStageIds.won && (
                <TerminalStagePill
                  stageId={terminalStageIds.won}
                  kind="won"
                  count={terminalStats.won.count}
                  value={terminalStats.won.value}
                  formatValue={fmt.currencyValue}
                  onExpand={() => setStatusFilter('won')}
                />
              )}
              {terminalStageIds.lost && (
                <TerminalStagePill
                  stageId={terminalStageIds.lost}
                  kind="lost"
                  count={terminalStats.lost.count}
                  value={terminalStats.lost.value}
                  formatValue={fmt.currencyValue}
                  onExpand={() => setStatusFilter('lost')}
                />
              )}
            </div>
          )}
        </div>

        <DragOverlay dropAnimation={null}>
          {activeDeal ? (
            <DealCard
              deal={activeDeal}
              stageColor={stages.find((s) => s.id === getVisibleStageId(activeDeal))?.color ?? 'slate'}
              isOverlay
            />
          ) : null}
        </DragOverlay>
      </DndContext>

      <DealForm
        open={formOpen}
        onOpenChange={setFormOpen}
        onSaved={() => router.refresh()}
        deal={selectedDeal}
        pipelineId={activePipelineId}
        defaultStageId={defaultStageId}
        stages={stages}
      />

      {isAdmin && (
        <PipelineSettingsModal
          open={settingsModalOpen}
          onOpenChange={(open) => setSettingsModalOpen(open)}
          pipeline={editingPipeline}
          dealCountsByStage={dealCountsByStage}
          onSaveSuccess={() => router.refresh()}
        />
      )}

      <LostReasonDialog
        open={!!pendingLostMove}
        dealTitle={pendingLostDeal?.lead?.name ?? pendingLostDeal?.title ?? 'negócio'}
        stageName={pendingLostStage?.name ?? 'Perdido'}
        onCancel={() => setPendingLostMove(null)}
        onConfirm={(reason) => {
          const move = pendingLostMove
          setPendingLostMove(null)
          if (move) performMove(move.dealId, move.stageId, reason)
        }}
      />

      {detailDeal && (
        <DealDetailSheet
          key={detailDeal.id}
          deal={detailDeal}
          pipeline={pipelines.find((p) => p.id === detailDeal.pipeline_id) ?? activePipeline}
          allDeals={pipelineDeals}
          members={initialMembers}
          isAdmin={isAdmin}
          currentUserId={currentUserId ?? null}
          currentUserName={currentUserName}
          startWithNewActivity={detailStartsWithNewActivity}
          onClose={() => { setDetailDeal(null); setDetailStartsWithNewActivity(false) }}
          onUpdate={(updated) => {
            setDeals((prev) => prev.map((d) => (d.id === updated.id ? updated : d)))
          }}
          onDelete={(dealId) => {
            setDeals((prev) => prev.filter((d) => d.id !== dealId))
            setDetailDeal(null)
          }}
        />
      )}
    </>
  )
}

// ── Pill dropdown wrapper ────────────────────────────────────────────────────
function PillDropdown({
  label,
  icon,
  open,
  onToggle,
  active,
  children,
}: {
  label: string
  icon?: React.ReactNode
  open: boolean
  onToggle: () => void
  active?: boolean
  children: React.ReactNode
}) {
  return (
    <div className="relative">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-haspopup="true"
        className={cn(
          'flex h-9 items-center gap-1.5 rounded-lg border px-3 text-[12.5px] font-medium transition-colors',
          active
            ? 'border-brand-light/40 bg-brand-light/10 text-brand-light'
            : open
              ? 'border-border/70 bg-card/80 text-foreground'
              : 'border-border/40 bg-card/60 text-foreground/80 hover:border-border/70 hover:text-foreground'
        )}
      >
        {icon}
        <span className="max-w-[140px] truncate">{label}</span>
        <ChevronDown className={cn('h-3.5 w-3.5 text-muted-foreground transition-transform', open && 'rotate-180')} />
      </button>

      {open && (
        <div
          className="absolute left-0 top-[calc(100%+6px)] z-50 max-w-[calc(100vw-2rem)] rounded-xl border border-border/40 bg-[rgb(var(--pf-bg-soft))] shadow-xl shadow-black/40"
          style={{ backdropFilter: 'blur(12px)' }}
        >
          {children}
        </div>
      )}
    </div>
  )
}

// ── Active filter chip ───────────────────────────────────────────────────────
function FilterChip({ label, onRemove }: { label: string; onRemove: () => void }) {
  return (
    <span className="flex items-center gap-1 rounded-full border border-border/40 bg-muted/10 pl-2.5 pr-1.5 py-0.5 text-[11.5px] font-medium text-foreground/70">
      {label}
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Remover filtro ${label}`}
        className="flex h-4 w-4 items-center justify-center rounded-full hover:bg-ink/10 text-muted-foreground hover:text-foreground transition-colors"
      >
        <X className="h-2.5 w-2.5" />
      </button>
    </span>
  )
}

// ── Terminal stage pill ──────────────────────────────────────────────────────
function TerminalStagePill({
  stageId,
  kind,
  count,
  value,
  formatValue,
  onExpand,
}: {
  stageId: string
  kind: 'won' | 'lost'
  count: number
  value: number
  formatValue: (value: number) => string
  onExpand: () => void
}) {
  const { setNodeRef, isOver } = useDroppable({ id: stageId })
  const isWon = kind === 'won'
  const Icon = isWon ? Trophy : XCircle
  const accent = isWon ? '34,197,94' : '244,63,94'
  // Texto com cor que muda com o tema (legível no claro e no escuro).
  const accentText = isWon ? 'text-green-400' : 'text-rose-400'

  return (
    <button
      ref={setNodeRef}
      type="button"
      onClick={onExpand}
      title={`${isWon ? 'Ganhos' : 'Perdidos'}: ${count} negócio${count === 1 ? '' : 's'} · ${formatValue(value)} — clique para ver`}
      aria-label={`${isWon ? 'Ganhos' : 'Perdidos'}: ${count} negócio${count === 1 ? '' : 's'}. Ver coluna`}
      className="flex w-[120px] flex-col items-center gap-1.5 rounded-xl px-3 py-4 text-center transition-all"
      style={{
        background: isOver ? `rgba(${accent},0.12)` : `rgba(${accent},0.05)`,
        boxShadow: isOver ? `inset 0 0 0 2px rgba(${accent},0.45)` : `inset 0 0 0 1px rgba(${accent},0.18)`,
      }}
    >
      <Icon className={`h-4 w-4 ${accentText}`} />
      <span className="text-[12px] font-bold text-foreground">{isWon ? 'Ganho' : 'Perdido'}</span>
      <span
        className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${accentText}`}
        style={{ background: `rgba(${accent},0.15)` }}
      >
        {count}
      </span>
      {count > 0 && (
        <span className={`text-[10.5px] font-semibold ${accentText}`}>
          {formatValue(value)}
        </span>
      )}
      <span className="mt-1 text-[9.5px] uppercase tracking-wide text-muted-foreground">
        {isOver ? 'Soltar aqui' : 'Ver coluna'}
      </span>
    </button>
  )
}
