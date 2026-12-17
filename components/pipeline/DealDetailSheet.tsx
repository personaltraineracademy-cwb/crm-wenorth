'use client'

import React, { useState, useEffect, useTransition, useRef, useCallback, type KeyboardEvent } from 'react'
import {
  FileText,
  ChevronLeft, ChevronRight, X, Plus,
  Edit2, CheckSquare, Square, BookTemplate, CalendarClock,
  ChevronDown, ChevronUp, Bell, Eraser, Trash2,
} from 'lucide-react'
import { cn } from '@/lib/utils/cn'
import { useFormatters } from '@/components/providers/workspace-locale-provider'
import { toDayKey, todayKey } from '@/lib/utils/locale'
import type { DealRow } from '@/lib/actions/deals'
import type { PipelineWithStages } from '@/lib/actions/pipelines'
import type { DealActivity, Playbook, PlaybookActivity, LeadConversion } from '@/types/supabase'
import type { Database } from '@/types/supabase'
type DealRow2 = Database['public']['Tables']['deals']['Row']
type Formatters = ReturnType<typeof useFormatters>
import {
  toggleDealActivity,
  clearDealActivities,
} from '@/lib/actions/playbook'
import { getPlaybooks, seedPlaybooksIfEmpty } from '@/lib/actions/playbook-templates'
import { ACTIVITY_TYPE_DEFAULTS } from '@/lib/utils/playbook-constants'
import { moveDeal, updateDeal, deleteDeal, reassignDealOwner } from '@/lib/actions/deals'
import { toast } from 'sonner'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { LostReasonDialog } from './LostReasonDialog'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { ActivityUnifiedModal, ActivityIcon, type ActivityModalTab } from './ActivityUnifiedModal'
import { PlaybookSelectorModal } from './PlaybookSelectorModal'
import { ContactTab } from './deal-detail/ContactTab'
import { CompanyTab } from './deal-detail/CompanyTab'
import { DealInfoTab } from './deal-detail/DealInfoTab'
import { HistoryTab } from './deal-detail/HistoryTab'
import { NotesTab } from './deal-detail/NotesTab'
import { CustomFieldsManagerModal } from './deal-detail/CustomFieldsManagerModal'
import { getContact, type ContactOption } from '@/lib/actions/contacts'
import { getCompany, type CompanyWithStats } from '@/lib/actions/companies'
import { createLead, updateLead } from '@/lib/actions/leads'
import { getDealSheetData } from '@/lib/actions/deal-sheet'
import { MessagesPanel } from '@/components/inbox/MessagesPanel'
import type { Contact, Company, CustomFieldDefinition, CustomFieldValue, DealHistory, CustomFieldEntity } from '@/types/supabase'
import { ScriptRenderer } from './ScriptFormatting'

// ── Helpers ───────────────────────────────────────────────────────────────────

function groupActivities(acts: DealActivity[]) {
  const scheduled = acts
    .filter((a) => !a.completed_at && a.scheduled_start_at)
    .sort((a, b) => new Date(a.scheduled_start_at!).getTime() - new Date(b.scheduled_start_at!).getTime())
  const pending = acts
    .filter((a) => !a.completed_at && !a.scheduled_start_at)
    .sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0))
  const done = acts
    .filter((a) => !!a.completed_at)
    .sort((a, b) => new Date(b.completed_at!).getTime() - new Date(a.completed_at!).getTime())
  return { scheduled, pending, done }
}

function sortForList(acts: DealActivity[]): DealActivity[] {
  return [...acts].sort((a, b) => {
    const dayA = a.day_offset ?? 999
    const dayB = b.day_offset ?? 999
    if (dayA !== dayB) return dayA - dayB
    return (a.order_index ?? 0) - (b.order_index ?? 0)
  })
}

/**
 * Mesma regra do cartão do quadro: atrasada = o horário agendado já passou.
 * "Hoje" = ainda vai acontecer hoje (no fuso do workspace).
 */
function getActivityStatus(act: DealActivity, timeZone: string): 'done' | 'overdue' | 'today' | 'upcoming' {
  if (act.completed_at) return 'done'
  const dateRef = act.scheduled_start_at ?? act.due_date
  if (!dateRef) return 'upcoming'
  const due = new Date(dateRef).getTime()
  if (Number.isNaN(due)) return 'upcoming'
  if (due < Date.now()) return 'overdue'
  if (toDayKey(dateRef, timeZone) === todayKey(timeZone)) return 'today'
  return 'upcoming'
}

const _PRIORITY_CONFIG = {
  urgent: { label: 'Urgente', color: 'bg-red-500' },
  high:   { label: 'Alta',    color: 'bg-amber-500' },
  normal: { label: 'Normal',  color: 'bg-blue-500' },
  low:    { label: 'Baixa',   color: 'bg-slate-400' },
} as const

// ── Sub-components ────────────────────────────────────────────────────────────

function ActivityRow({
  act, fmt, isSelected, onToggle, onSelect, onSchedule,
}: {
  act: DealActivity
  fmt: Formatters
  isSelected: boolean
  onToggle: (act: DealActivity) => void
  onSelect: (act: DealActivity) => void
  onSchedule: (act: DealActivity) => void
}) {
  const isDone = !!act.completed_at
  const status = getActivityStatus(act, fmt.timezone)

  return (
    <div
      id={`deal-activity-${act.id}`}
      role="button"
      tabIndex={0}
      aria-label={`Atividade: ${act.title}`}
      onKeyDown={(event) => {
        if ((event.key === 'Enter' || event.key === ' ') && event.target === event.currentTarget) {
          event.preventDefault()
          onSelect(act)
        }
      }}
      className={cn(
        'group flex items-center gap-3 px-4 py-2.5 transition-all cursor-pointer border-l-2',
        isSelected
          ? 'border-brand-light bg-brand-light/6'
          : 'border-transparent hover:bg-muted/20 hover:border-border/30',
        isDone && !isSelected && 'opacity-50',
      )}
      onClick={() => onSelect(act)}
    >
      {/* Dia */}
      <span className="w-5 flex-shrink-0 text-center text-[11px] font-black tabular-nums ui-muted-subtle select-none">
        {act.day_offset ?? '—'}
      </span>

      {/* Ícone do tipo */}
      <span className={cn(
        'flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-md',
        isSelected ? 'bg-brand-light/15 text-brand-light' : 'bg-muted/50 ui-muted-readable',
      )}>
        <ActivityIcon activityType={act.activity_type} iconKey={act.icon_key} className="h-3 w-3" />
      </span>

      {/* Título */}
      <span className={cn(
        'min-w-0 flex-1 truncate text-[13px] leading-snug',
        isDone ? 'line-through ui-muted-subtle' : isSelected ? 'font-semibold text-foreground' : 'font-medium text-foreground/80',
      )}>
        {act.title}
      </span>

      {/* Indicadores compactos */}
      <div className="flex flex-shrink-0 items-center gap-1.5">
        {act.scheduled_start_at && !isDone && (
          <span className="text-[10px] font-bold text-brand-light/70">
            {fmt.dateShort(act.scheduled_start_at)}
          </span>
        )}
        {status === 'overdue' && !isDone && <span className="h-1.5 w-1.5 rounded-full bg-red-500" title="Atrasada" />}
        {status === 'today' && !isDone && <span className="h-1.5 w-1.5 rounded-full bg-amber-400" title="Hoje" />}
        {act.reminder_at && !isDone && <span title="Lembrete agendado"><Bell className="h-3 w-3 ui-muted-subtle" /></span>}
        <button
          type="button"
          aria-label={isDone ? `Reabrir ${act.title}` : `Concluir ${act.title}`}
          className="flex-shrink-0 opacity-100 transition-opacity focus:opacity-100 md:opacity-0 md:group-hover:opacity-100"
          onClick={(e) => { e.stopPropagation(); onToggle(act) }}
        >
          {isDone
            ? <CheckSquare className="h-4 w-4 text-brand-light" />
            : <Square className="h-4 w-4 ui-muted-subtle hover:text-brand-light transition-colors" />}
        </button>
        <button
          type="button"
          title="Agendar"
          aria-label={`Agendar ${act.title}`}
          className="flex-shrink-0 rounded p-0.5 opacity-100 transition-opacity ui-muted-subtle hover:text-brand-light focus:opacity-100 md:opacity-0 md:group-hover:opacity-100"
          onClick={(e) => { e.stopPropagation(); onSchedule(act) }}
        >
          <CalendarClock className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  )
}

function daysSince(iso: string | null): number {
  if (!iso) return 0
  return Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000))
}

/**
 * Jornada do negócio em "chevrons" (estilo breadcrumb de funil): cada etapa é
 * um segmento em seta. Concluídas em canary suave, atual em canary cheio com os
 * dias na etapa, futuras em cinza. Clicar move o negócio para a etapa.
 */
function JourneyMap({ stages, currentStageId, stageEnteredAt, disabled = false, onMove }: {
  stages: PipelineWithStages['stages']
  currentStageId: string
  stageEnteredAt: string | null
  disabled?: boolean
  onMove: (stageId: string) => void
}) {
  const currentIdx = stages.findIndex((s) => s.id === currentStageId)
  const currentDays = daysSince(stageEnteredAt)
  const POINT = 11 // px do bico/entalhe do chevron

  return (
    <div className="flex items-stretch gap-[3px] overflow-x-auto pb-1 scrollbar-none">
      {stages.map((stage, i) => {
        const isDone = i < currentIdx
        const isCurrent = i === currentIdx
        const isFirst = i === 0
        const isLast = i === stages.length - 1

        // clip-path do chevron: bico à direita (exceto último) e entalhe à
        // esquerda (exceto primeiro), encaixando como num funil.
        const notch = isFirst ? '' : `, ${POINT}px 50%`
        const clip = isLast
          ? `polygon(0 0, 100% 0, 100% 100%, 0 100%${notch})`
          : `polygon(0 0, calc(100% - ${POINT}px) 0, 100% 50%, calc(100% - ${POINT}px) 100%, 0 100%${notch})`

        return (
          <button
            key={stage.id}
            type="button"
            onClick={(e) => {
              e.preventDefault()
              e.stopPropagation()
              if (!isCurrent && !disabled) onMove(stage.id)
            }}
            disabled={isCurrent || disabled}
            aria-current={isCurrent ? 'step' : undefined}
            title={isCurrent ? `${stage.name} · ${currentDays} ${currentDays === 1 ? 'dia' : 'dias'} nesta etapa` : `Mover para ${stage.name}`}
            style={{
              clipPath: clip,
              paddingLeft: isFirst ? 14 : POINT + 10,
              paddingRight: isLast ? 14 : POINT + 10,
            }}
            className={cn(
              'flex min-w-[120px] flex-1 items-center justify-center py-2.5 text-center transition-colors outline-none',
              isCurrent
                ? 'bg-primary text-primary-foreground'
                : isDone
                ? 'cursor-pointer bg-brand-light/20 text-brand-light hover:bg-brand-light/30'
                : 'cursor-pointer bg-ink/[0.05] text-muted-foreground hover:bg-ink/[0.09] hover:text-geyser'
            )}
          >
            <span className="truncate text-[11px] font-bold tracking-tight">
              {stage.name}
              {isCurrent && (
                <span className="ml-1 font-semibold opacity-80">
                  ({currentDays} {currentDays === 1 ? 'dia' : 'dias'})
                </span>
              )}
            </span>
          </button>
        )
      })}
    </div>
  )
}

function ScriptPanel({ activity, variables, onEdit, onComplete, onBack }: {
  activity: DealActivity | null
  variables: Record<string, string | null | undefined>
  onEdit: () => void
  onComplete: () => void
  /** Celular: volta para a lista de atividades. */
  onBack: () => void
}) {
  if (!activity) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
        <FileText className="h-10 w-10 text-muted-foreground/15" />
        <p className="text-[13px] font-medium ui-muted-subtle">Selecione uma atividade para ver os detalhes.</p>
      </div>
    )
  }

  const meta = ACTIVITY_TYPE_DEFAULTS[activity.activity_type]
  const isDone = !!activity.completed_at

  return (
    <div className="flex h-full flex-col">
      {/* Título */}
      <div className="flex-shrink-0 border-b border-border/20 px-4 py-5 md:px-8 md:py-6">
        <button
          type="button"
          onClick={onBack}
          className="mb-3 flex items-center gap-1 text-[12px] font-semibold text-muted-foreground hover:text-foreground md:hidden"
        >
          <ChevronLeft className="h-4 w-4" /> Voltar para a lista
        </button>
        <div className="mb-2.5 flex flex-wrap items-center gap-2">
          <ActivityIcon activityType={activity.activity_type} iconKey={activity.icon_key} className="h-3.5 w-3.5 ui-muted-subtle" />
          <span className="text-[11px] font-bold uppercase tracking-wider ui-muted-subtle">{meta?.label ?? 'Atividade'}</span>
          <span className="text-border/50">·</span>
          <span className="text-[11px] font-bold uppercase tracking-wider ui-muted-subtle">Dia {activity.day_offset}</span>
          {activity.is_custom && (
            <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-500">Personalizada</span>
          )}
        </div>
        <h2 className="text-[20px] font-bold leading-tight text-foreground">{activity.title}</h2>
      </div>

      {/* Script */}
      <div className="flex-1 overflow-y-auto px-4 py-5 scrollbar-none md:px-8 md:py-6">
        {activity.script ? (
          <>
            <p className="mb-5 text-[11px] font-bold uppercase tracking-widest ui-muted-subtle">Script sugerido</p>
            <ScriptRenderer text={activity.script} variables={variables} />
          </>
        ) : (
          <div className="flex h-full items-center justify-center text-[13px] font-medium ui-muted-subtle italic">
            Esta atividade não possui um script configurado.
          </div>
        )}
      </div>

      {/* Ações */}
      <div className="flex flex-shrink-0 items-center gap-3 border-t border-border/20 px-4 py-4 md:px-8">
        <button
          type="button"
          onClick={onComplete}
          className={cn(
            'flex flex-[2] items-center justify-center gap-2 rounded-xl py-3.5 text-[14px] font-bold transition-all active:scale-[0.98]',
            isDone
              ? 'bg-muted/50 text-geyser hover:bg-muted/70'
              : 'bg-primary text-primary-foreground hover:bg-primary/90 shadow-md shadow-primary/20',
          )}
        >
          {isDone ? <Square className="h-4 w-4" /> : <CheckSquare className="h-4 w-4" />}
          {isDone ? 'Reabrir atividade' : 'Concluir atividade'}
        </button>
        <button
          type="button"
          onClick={onEdit}
          className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-border/40 py-3.5 text-[14px] font-bold ui-muted-readable transition-all hover:border-brand-light/40 hover:text-brand-light active:scale-[0.98]"
        >
          <Edit2 className="h-4 w-4" />
          Editar
        </button>
      </div>
    </div>
  )
}

// ── Main ──────────────────────────────────────────────────────────────────────

type Tab = 'activities' | 'contact' | 'company' | 'deal' | 'notes' | 'history' | 'messages'

const DETAIL_TABS: { key: Tab; label: string }[] = [
  { key: 'activities', label: 'Atividades' },
  { key: 'messages', label: 'Mensagens' },
  { key: 'contact', label: 'Contato' },
  { key: 'company', label: 'Empresa' },
  { key: 'deal', label: 'Negócio' },
  { key: 'notes', label: 'Notas' },
  { key: 'history', label: 'Histórico' },
]

interface DealDetailSheetProps {
  deal: DealRow
  pipeline: PipelineWithStages
  allDeals: DealRow[]
  members: { id: string; name: string }[]
  isAdmin?: boolean
  currentUserId?: string | null
  /** Nome de quem está usando, para trocar [SEU NOME] nos scripts. */
  currentUserName?: string | null
  /** Abre a folha já com uma atividade nova em edição (botão "Criar tarefa" do cartão). */
  startWithNewActivity?: boolean
  /** Abre com esta atividade selecionada e visível (ex.: clicada no calendário). */
  initialActivityId?: string | null
  onClose: () => void
  onUpdate: (deal: DealRow) => void
  onDelete: (dealId: string) => void
}

export function DealDetailSheet({ deal: initialDeal, pipeline, allDeals, members, isAdmin = false, currentUserId = null, currentUserName = null, startWithNewActivity = false, initialActivityId = null, onClose, onUpdate, onDelete }: DealDetailSheetProps) {
  const fmt = useFormatters()
  const [deal, setDeal] = useState(initialDeal)
  // Cópia sempre atual do negócio para atualizações fora do ciclo de render.
  const dealRef = useRef(initialDeal)
  dealRef.current = deal
  const [tab, setTab] = useState<Tab>('activities')
  const [activities, setActivities] = useState<DealActivity[]>([])
  const [selected, setSelected] = useState<DealActivity | null>(null)
  // Atividade pedida por quem abriu a folha: vale uma vez, na primeira carga que a contém.
  const pendingActivityIdRef = useRef<string | null>(initialActivityId)
  const [scrollToActivityId, setScrollToActivityId] = useState<string | null>(null)
  const [showDone, setShowDone] = useState(false)

  const [playbooks, setPlaybooks] = useState<(Playbook & { activities: PlaybookActivity[] })[]>([])
  const [loading, setLoading] = useState(false)
  /** activity null = atividade nova (só é gravada no Salvar do modal). */
  const [activeActivity, setActiveActivity] = useState<{ activity: DealActivity | null; tab: ActivityModalTab } | null>(
    startWithNewActivity ? { activity: null, tab: 'content' } : null
  )
  /** De qual negócio são as atividades carregadas (null = ainda carregando). */
  const [activitiesDealId, setActivitiesDealId] = useState<string | null>(null)
  const [moving, setMoving] = useState(false)
  const [pendingLostStageId, setPendingLostStageId] = useState<string | null>(null)
  const [clearing, setClearing] = useState(false)
  const [openingTemplates, setOpeningTemplates] = useState(false)
  /** Celular: mostra o detalhe da atividade no lugar da lista. */
  const [mobileShowDetail, setMobileShowDetail] = useState(false)
  const [showSelector, setShowSelector] = useState(false)
  const [confirmClear, setConfirmClear] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const [, startTransition] = useTransition()

  // New states for tabs
  const [contact, setContact] = useState<Contact | null>(null)
  const [contactOptions, setContactOptions] = useState<ContactOption[]>([])
  const [company, setCompany] = useState<Company | null>(null)
  const [companyOptions, setCompanyOptions] = useState<CompanyWithStats[]>([])
  const [otherDeals, setOtherDeals] = useState<DealRow2[]>([])
  const [customFields, setCustomFields] = useState<CustomFieldDefinition[]>([])
  const [fieldValues, setFieldValues] = useState<CustomFieldValue[]>([])
  const [history, setHistory] = useState<DealHistory[]>([])
  const [historyError, setHistoryError] = useState<string | null>(null)
  const [conversions, setConversions] = useState<LeadConversion[]>([])
  const [conversionsError, setConversionsError] = useState<string | null>(null)
  const [showFieldsManager, setShowFieldsManager] = useState<CustomFieldEntity | null>(null)
  const [ownerDialogOpen, setOwnerDialogOpen] = useState(false)
  const [selectedOwnerId, setSelectedOwnerId] = useState(deal.owner_id)
  const [savingOwner, setSavingOwner] = useState(false)

  const activitiesListRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)

  const currentStage = pipeline.stages.find((s) => s.id === deal.stage_id)
  const currentDealIdx = allDeals.findIndex((d) => d.id === deal.id)
  const ownerName = deal.owner_profile?.full_name ?? 'Usuário'
  const displayName = deal.lead?.name ?? deal.title
  const initials = displayName.split(' ').slice(0, 2).map((p: string) => p[0]).join('').toUpperCase()

  const actGroups = groupActivities(activities)
  const dealPipelineMatches = pipeline.id === deal.pipeline_id

  useEffect(() => {
    setDeal(initialDeal)
  }, [initialDeal])

  const loadData = useCallback(async (silent = false) => {
    const requestedDealId = deal.id
    if (!silent) setLoading(true)

    // Uma única server action carrega tudo que a aba ativa precisa. Antes eram
    // 3-4 actions por aba e o Next.js serializa server actions vindas do client
    // (rodavam em fila, um round-trip cada). Agora é um round-trip só — o
    // servidor paraleliza internamente. A action é tolerante a falha por peça,
    // então uma aba com erro não derruba as atividades.
    try {
      const data = await getDealSheetData({
        dealId: deal.id,
        leadId: deal.lead_id ?? null,
        companyId: deal.company_id ?? null,
        tab,
      })

      // Resposta de um negócio que não está mais na tela (o usuário clicou
      // em "próximo" antes de chegar): descarta.
      if (dealRef.current.id !== requestedDealId) return

      setActivities(data.activities)
      setActivitiesDealId(requestedDealId)
      const requested = pendingActivityIdRef.current
        ? data.activities.find((a: DealActivity) => a.id === pendingActivityIdRef.current) ?? null
        : null
      if (requested) {
        pendingActivityIdRef.current = null
        setSelected(requested)
        if (requested.completed_at) setShowDone(true)
        setScrollToActivityId(requested.id)
      } else if (data.activities.length > 0) {
        setSelected((prev) => {
          if (prev && data.activities.find((a: DealActivity) => a.id === prev.id)) return prev
          const { scheduled, pending } = groupActivities(data.activities)
          return scheduled[0] ?? pending[0] ?? data.activities[0]
        })
      }

      if (tab === 'contact') {
        setContact(data.contact)
        setCustomFields(data.customFields)
        setFieldValues(data.fieldValues)
        setContactOptions(data.contactOptions)
        setConversions(data.conversions)
        setConversionsError(data.conversionsError ?? null)
      } else if (tab === 'company') {
        setCompanyOptions(data.companyOptions)
        setCompany(data.company)
        setCustomFields(data.customFields)
        setFieldValues(data.fieldValues)
      } else if (tab === 'deal') {
        setCustomFields(data.customFields)
        setFieldValues(data.fieldValues)
        setOtherDeals(data.otherDeals)
      } else if (tab === 'notes' || tab === 'history') {
        setHistory(data.history)
        setHistoryError(data.historyError ?? null)
        if (tab === 'history') {
          setConversions(data.conversions)
          setConversionsError(data.conversionsError ?? null)
        }
      }
    } catch {
      if (dealRef.current.id === requestedDealId) {
        toast.error('Não foi possível carregar os dados do negócio. Feche e abra de novo.')
      }
    } finally {
      if (!silent && dealRef.current.id === requestedDealId) setLoading(false)
    }
  }, [deal.id, deal.lead_id, deal.company_id, tab])

  function switchDeal(nextDeal: DealRow) {
    dealRef.current = nextDeal
    setDeal(nextDeal)
    setSelected(null)
    setActivities([])
    setActivitiesDealId(null)
    setMobileShowDetail(false)
    setConfirmClear(false)
    setConfirmDelete(false)
    setContact(null)
    setContactOptions([])
    setCompany(null)
    setOtherDeals([])
    setCustomFields([])
    setFieldValues([])
    setHistory([])
    setConversions([])
    setConversionsError(null)
  }

  function handleNavigateDeal(direction: 'previous' | 'next') {
    const nextIndex = direction === 'previous' ? currentDealIdx - 1 : currentDealIdx + 1
    const nextDeal = allDeals[nextIndex]
    if (nextDeal) switchDeal(nextDeal)
  }

  function handleOpenRelatedDeal(dealId: string) {
    const related = allDeals.find((item) => item.id === dealId)
    if (!related) {
      toast.info('Este negócio não está na visualização atual do funil.')
      return
    }

    switchDeal(related)
  }

  function toLeadSummary(contactRecord: Contact): DealRow['lead'] {
    return {
      name: contactRecord.name,
      company: contactRecord.company,
      phone: contactRecord.phone,
      email: contactRecord.email,
    }
  }

  /** Aplica uma mudança no negócio aberto e avisa o quadro. */
  function applyDealPatch(patch: Partial<DealRow>) {
    const updated = { ...dealRef.current, ...patch }
    dealRef.current = updated
    setDeal(updated)
    onUpdate(updated)
  }

  /**
   * Patch de uma aba que salvou o negócio `dealId`. Se o usuário já trocou de
   * negócio (próximo/anterior) enquanto salvava, o patch vai só para o cartão
   * daquele negócio no quadro, nunca para o negócio aberto agora.
   */
  function applyDealPatchFor(dealId: string, patch: Partial<DealRow>) {
    if (dealRef.current.id === dealId) { applyDealPatch(patch); return }
    const original = allDeals.find((item) => item.id === dealId)
    if (original) onUpdate({ ...original, ...patch })
  }

  function handleContactUpdated(updatedContact: Contact) {
    setContact(updatedContact)
    applyDealPatch({ lead: toLeadSummary(updatedContact) })
  }

  async function handleLinkContact(contactId: string) {
    const contactRes = await getContact(contactId)
    if (!contactRes) {
      toast.error('Contato não encontrado.')
      throw new Error('Contato não encontrado.')
    }

    let nextContact = contactRes
    let nextCompanyId = contactRes.company_id ?? deal.company_id

    if (deal.company_id && !contactRes.company_id && company?.name) {
      const leadRes = await updateLead(contactId, {
        company_id: deal.company_id,
        company: company.name,
      })
      if (leadRes.error) {
        toast.error(leadRes.error)
        throw new Error(leadRes.error)
      }
      nextContact = { ...contactRes, company_id: deal.company_id, company: company.name }
      nextCompanyId = deal.company_id
    }

    const dealRes = await updateDeal(deal.id, {
      lead_id: contactId,
      company_id: nextCompanyId ?? null,
    })
    if (dealRes.error) {
      toast.error(dealRes.error)
      throw new Error(dealRes.error)
    }

    setContact(nextContact)
    setContactOptions((prev) => prev.filter((item) => item.id !== contactId))
    applyDealPatch({
      lead_id: contactId,
      company_id: nextCompanyId ?? null,
      lead: toLeadSummary(nextContact),
    })

    if (nextCompanyId && nextCompanyId !== company?.id) {
      setCompany(await getCompany(nextCompanyId))
    }

    toast.success('Contato vinculado ao negócio')
  }

  async function handleCreateContact(input: { name: string; email?: string; phone?: string; company?: string; instagram?: string; google_business?: string }) {
    const res = await createLead({
      name: input.name,
      email: input.email,
      phone: input.phone,
      company: input.company || company?.name || undefined,
      company_id: deal.company_id ?? null,
      status: 'new',
      instagram: input.instagram,
      google_business: input.google_business,
    })
    if (res.error || !res.id) {
      toast.error(res.error ?? 'Não foi possível criar o contato.')
      throw new Error(res.error ?? 'Não foi possível criar o contato.')
    }

    await handleLinkContact(res.id)
  }

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, tabKey: Tab) {
    const currentIndex = DETAIL_TABS.findIndex((item) => item.key === tabKey)
    const lastIndex = DETAIL_TABS.length - 1
    let nextIndex: number | null = null

    if (event.key === 'ArrowRight') nextIndex = currentIndex === lastIndex ? 0 : currentIndex + 1
    if (event.key === 'ArrowLeft') nextIndex = currentIndex === 0 ? lastIndex : currentIndex - 1
    if (event.key === 'Home') nextIndex = 0
    if (event.key === 'End') nextIndex = lastIndex

    if (nextIndex === null) return

    event.preventDefault()
    setTab(DETAIL_TABS[nextIndex].key)
    window.requestAnimationFrame(() => {
      document.getElementById(`deal-tab-${DETAIL_TABS[nextIndex].key}`)?.focus()
    })
  }

  useEffect(() => {
    loadData()
  }, [loadData])

  // Rola até a atividade pedida (calendário) depois que a lista aparece na tela.
  useEffect(() => {
    if (!scrollToActivityId) return
    const el = document.getElementById(`deal-activity-${scrollToActivityId}`)
    if (!el) return
    el.scrollIntoView({ block: 'center' })
    setScrollToActivityId(null)
  }, [scrollToActivityId, activities, showDone, loading])

  // Mantém o contador de atividades do cartão em dia. Só depois que as
  // atividades DESTE negócio chegaram: antes zerava o cartão ao abrir e podia
  // gravar no negócio B os números do negócio A.
  const activityTotal = activities.length
  const activityDone = activities.filter((a) => !!a.completed_at).length
  useEffect(() => {
    if (activitiesDealId !== dealRef.current.id) return
    const current = dealRef.current
    if (current.activities_total === activityTotal && current.activities_done === activityDone) return
    const updated = { ...current, activities_total: activityTotal, activities_done: activityDone }
    dealRef.current = updated
    setDeal(updated)
    onUpdate(updated)
  }, [activitiesDealId, activityTotal, activityDone, onUpdate])

  // Escape fecha a folha (quando nenhuma janela está aberta por cima dela).
  const overlayOpen = !!activeActivity || showSelector || !!showFieldsManager || ownerDialogOpen || !!pendingLostStageId
  useEffect(() => {
    if (overlayOpen) return
    function onKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      const target = event.target instanceof Element ? event.target : null
      // Esc num campo (editando nome, valor, nota...) só cancela o campo.
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return
      // Esc com um menu aberto (etiquetas, seletores) fecha só o menu.
      if (target?.closest('[data-popup-open]')) return
      if (target && !panelRef.current?.contains(target) && target.closest('[role="dialog"], [role="menu"], [role="listbox"]')) return
      onClose()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [overlayOpen, onClose])

  function handleMove(stageId: string) {
    if (!dealPipelineMatches || moving) return
    const targetStage = pipeline.stages.find((s) => s.id === stageId)
    if (!targetStage) return
    if (targetStage.status_kind === 'lost') {
      setPendingLostStageId(stageId)
      return
    }
    performMove(stageId)
  }

  function performMove(stageId: string, lostReason?: string | null) {
    const targetStage = pipeline.stages.find((s) => s.id === stageId)
    if (!targetStage) return
    const movingDealId = deal.id
    const isLost = targetStage.status_kind === 'lost'
    setMoving(true)
    startTransition(async () => {
      try {
        const res = await moveDeal(movingDealId, stageId, isLost ? { lostReason: lostReason ?? null } : undefined)
        if (res.error) { toast.error(res.error); return }
        setPendingLostStageId(null)
        if (dealRef.current.id === movingDealId) {
          const status = targetStage.status_kind === 'won' ? 'won' : isLost ? 'lost' : 'open'
          applyDealPatch(res.deal
            ? { ...res.deal }
            : { stage_id: stageId, status, stage_entered_at: new Date().toISOString(), lost_reason: isLost ? (lostReason ?? null) : null })
          // A etapa nova pode ter criado atividades automáticas.
          loadData(true)
        }
        toast.success(`Movido para "${targetStage.name}"`)
      } catch {
        toast.error('Não foi possível mover o negócio. Verifique a conexão e tente de novo.')
      } finally {
        setMoving(false)
      }
    })
  }

  function handleToggle(act: DealActivity) {
    // Otimista e desfazendo só esta atividade se o servidor recusar.
    const complete = !act.completed_at
    const completedAt = complete ? new Date().toISOString() : null
    const setCompleted = (value: string | null) => {
      setActivities((prev) => prev.map((a) => (a.id === act.id ? { ...a, completed_at: value } : a)))
      setSelected((prev) => (prev && prev.id === act.id ? { ...prev, completed_at: value } : prev))
    }
    setCompleted(completedAt)
    startTransition(async () => {
      try {
        const res = await toggleDealActivity(act.id, complete)
        if (res.error) {
          toast.error(res.error)
          setCompleted(act.completed_at)
        }
      } catch {
        toast.error('Não foi possível atualizar a atividade. Tente de novo.')
        setCompleted(act.completed_at)
      }
    })
  }

  /** Abre o modal com uma atividade NOVA: nada é gravado antes do Salvar. */
  function handleAddActivity() {
    setActiveActivity({ activity: null, tab: 'content' })
  }

  async function handleClearActivities() {
    if (clearing) return
    setClearing(true)
    try {
      const res = await clearDealActivities(deal.id)
      if (res.error) { toast.error(res.error); return }
      setActivities([])
      setSelected(null)
      setConfirmClear(false)
      toast.success('Todas as atividades foram removidas.')
    } catch {
      toast.error('Não foi possível limpar as atividades. Tente de novo.')
    } finally {
      setClearing(false)
    }
  }

  async function handleDeleteDeal() {
    if (isDeleting) return
    setIsDeleting(true)
    try {
      const res = await deleteDeal(deal.id)
      if (res.error) { toast.error(res.error); setConfirmDelete(false); return }
      toast.success('Negócio excluído.')
      onDelete(deal.id)
      onClose()
    } catch {
      toast.error('Não foi possível excluir o negócio. Tente de novo.')
    } finally {
      setIsDeleting(false)
    }
  }

  async function handleSaveOwner() {
    if (savingOwner) return
    setSavingOwner(true)
    try {
      const res = await reassignDealOwner(deal.id, selectedOwnerId)
      if (res.error) { toast.error(res.error); return }
      const newOwnerName = members.find((m) => m.id === selectedOwnerId)?.name ?? null
      applyDealPatch({ owner_id: selectedOwnerId, owner_profile: { full_name: newOwnerName } })
      if (res.warning) toast.warning(res.warning, { duration: 10000 })
      else toast.success(res.leadMoved ? 'Responsável atualizado. O contato foi junto.' : 'Responsável atualizado.')
      setOwnerDialogOpen(false)
    } catch {
      toast.error('Não foi possível trocar o responsável. Tente de novo.')
    } finally {
      setSavingOwner(false)
    }
  }

  async function handleOpenPlaybookSelector() {
    if (openingTemplates) return
    setOpeningTemplates(true)
    try {
      let pbRes = await getPlaybooks()
      // Workspace sem nenhum modelo: cria os modelos padrão uma vez, aqui
      // (antes isso rodava a cada visita ao funil).
      if (pbRes.length === 0) {
        const seeded = await seedPlaybooksIfEmpty()
        if (seeded.seeded) pbRes = await getPlaybooks()
      }
      setPlaybooks(pbRes)
      setShowSelector(true)
    } catch {
      toast.error('Não foi possível carregar os templates. Tente de novo.')
    } finally {
      setOpeningTemplates(false)
    }
  }

  const ownerItems = members.map((m) => ({ value: m.id, label: m.name }))
  const scriptVariables = {
    'NOME DO LEAD': deal.lead?.name,
    'NOME DA EMPRESA': company?.name ?? deal.lead?.company,
    'SEU NOME': currentUserName,
  }
  const pendingLostStage = pendingLostStageId ? pipeline.stages.find((s) => s.id === pendingLostStageId) : null

  return (
    <div className="fixed inset-0 z-50 flex overflow-hidden">
      {/* Background overlay is gone, the sheet itself takes the whole screen next to sidebar */}
      {/* We assume the sidebar is ~14rem or 256px wide. We will add a dark backdrop just for the sidebar area if we are truly full screen, or we just slide over the app area. Let's make it fixed over everything with a slight backdrop, but mostly solid background. */}
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={onClose} />

      {/* Celular: tela inteira. Telas maiores: quase toda a largura. */}
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={`Negócio: ${displayName}`}
        className="relative ml-auto flex h-full w-full flex-col bg-background shadow-2xl animate-in slide-in-from-right-full duration-300 sm:w-[calc(100vw-5rem)]"
      >

        {/* Header */}
        <div className="flex-shrink-0 border-b border-border/50 bg-card/60 px-4 pt-3.5 backdrop-blur-md sm:px-6">
          {/* Linha 1: breadcrumb (esq) + navegação/excluir/fechar (dir) */}
          <div className="mb-3 flex items-center justify-between gap-3">
            <p className="min-w-0 truncate text-[10.5px] font-semibold uppercase tracking-[0.12em] ui-muted-subtle">
              {pipeline.name}{currentStage && <> <span className="mx-0.5 text-muted-foreground">/</span> <span className="text-muted-foreground">{currentStage.name}</span></>}
            </p>
            <div className="flex flex-shrink-0 items-center gap-1.5">
              <button type="button" onClick={() => handleNavigateDeal('previous')} disabled={currentDealIdx <= 0} title="Negócio anterior" aria-label="Negócio anterior" className="flex h-8 w-8 items-center justify-center rounded-lg border border-border/30 bg-background ui-muted-readable shadow-sm transition-all hover:bg-ink/5 hover:text-foreground disabled:opacity-40"><ChevronLeft className="h-4 w-4" /></button>
              <button type="button" onClick={() => handleNavigateDeal('next')} disabled={currentDealIdx < 0 || currentDealIdx >= allDeals.length - 1} title="Próximo negócio" aria-label="Próximo negócio" className="flex h-8 w-8 items-center justify-center rounded-lg border border-border/30 bg-background ui-muted-readable shadow-sm transition-all hover:bg-ink/5 hover:text-foreground disabled:opacity-40"><ChevronRight className="h-4 w-4" /></button>
              <div className="mx-1 h-6 w-px bg-border/40" />
              {confirmDelete ? (
                <div className="flex items-center gap-1.5">
                  <span className="hidden text-[11px] text-muted-foreground sm:inline">Excluir negócio?</span>
                  <button
                    type="button"
                    onClick={handleDeleteDeal}
                    disabled={isDeleting}
                    className="rounded-md bg-red-500/15 px-2.5 py-1 text-[11px] font-bold text-red-400 hover:bg-red-500/25 disabled:opacity-50"
                  >
                    {isDeleting ? 'Excluindo...' : 'Confirmar exclusão'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    disabled={isDeleting}
                    className="rounded-md px-2 py-1 text-[11px] font-bold text-muted-foreground hover:text-foreground"
                  >
                    Cancelar
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  title="Excluir negócio"
                  aria-label="Excluir negócio"
                  className="flex h-8 w-8 items-center justify-center rounded-lg ui-muted-readable transition-colors hover:bg-red-500/10 hover:text-red-500"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
              <button type="button" onClick={onClose} aria-label="Fechar" title="Fechar (Esc)" className="flex h-8 w-8 items-center justify-center rounded-lg ui-muted-readable transition-colors hover:bg-red-500/10 hover:text-red-500"><X className="h-5 w-5" /></button>
            </div>
          </div>

          {/* Linha 2: identidade (esq) · valor como número-âncora + dono (dir) */}
          <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-primary to-primary/55 text-base font-black text-primary-foreground shadow-lg shadow-primary/25 ring-1 ring-ink/10">
                {initials}
              </div>
              <h1 className="truncate text-[19px] font-bold leading-none tracking-[-0.02em] text-foreground sm:text-[23px]">{displayName}</h1>
            </div>
            <div className="flex flex-shrink-0 items-center gap-3 pb-0.5">
              <span className="text-[17px] font-bold leading-none tracking-tight text-foreground tabular-nums">{deal.value != null ? fmt.currencyValue(deal.value) : 'Sem valor'}</span>
              <span className="h-3.5 w-px bg-border/50" />
              {isAdmin ? (
                <button
                  type="button"
                  onClick={() => { setSelectedOwnerId(deal.owner_id); setOwnerDialogOpen(true) }}
                  className="max-w-[200px] truncate text-[12px] font-medium ui-muted-readable underline decoration-dotted underline-offset-2 transition-colors hover:text-foreground"
                  title="Reatribuir responsável"
                >
                  {ownerName}
                </button>
              ) : (
                <span className="max-w-[200px] truncate text-[12px] font-medium ui-muted-readable">{ownerName}</span>
              )}
            </div>
          </div>

          {/* Linha 3: abas com underline rente à borda inferior do header */}
          <div className="mt-4 flex gap-5 overflow-x-auto scrollbar-none sm:gap-6" role="tablist" aria-label="Detalhes do negócio">
            {DETAIL_TABS.map((t) => (
              <button
                id={`deal-tab-${t.key}`}
                key={t.key}
                type="button"
                role="tab"
                aria-selected={tab === t.key}
                aria-controls={`deal-panel-${t.key}`}
                tabIndex={tab === t.key ? 0 : -1}
                onKeyDown={(event) => handleTabKeyDown(event, t.key as Tab)}
                onClick={() => setTab(t.key as Tab)}
                className={cn(
                  '-mb-px shrink-0 whitespace-nowrap border-b-2 pb-2.5 text-[13px] font-semibold transition-colors outline-none focus-visible:text-foreground',
                  tab === t.key
                    ? 'border-brand-light text-foreground'
                    : 'border-transparent ui-muted-readable hover:text-foreground'
                )}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {/* Content */}
        <div className="flex flex-1 overflow-hidden">
          {tab === 'messages' && deal.lead_id && (
            <div id="deal-panel-messages" role="tabpanel" aria-labelledby="deal-tab-messages" className="flex h-full w-full bg-background p-3 sm:p-6">
              <MessagesPanel leadId={deal.lead_id} workspaceId={deal.workspace_id} dealId={deal.id} />
            </div>
          )}
          {tab === 'messages' && !deal.lead_id && (
            <div id="deal-panel-messages" role="tabpanel" aria-labelledby="deal-tab-messages" className="flex h-full w-full items-center justify-center text-muted-foreground bg-background">
              Este negócio não possui um contato vinculado.
            </div>
          )}
          {tab === 'activities' && (
            <div id="deal-panel-activities" role="tabpanel" aria-labelledby="deal-tab-activities" className="flex h-full w-full flex-col">
              {/* Journey Map — compact stage progression */}
              <div className="flex-shrink-0 border-b border-border/30 bg-muted/5 px-4 py-3 md:px-8">
                {dealPipelineMatches ? (
                  <JourneyMap stages={pipeline.stages} currentStageId={deal.stage_id} stageEnteredAt={deal.stage_entered_at} disabled={moving} onMove={handleMove} />
                ) : (
                  <p className="text-[12px] text-muted-foreground">
                    Este negócio é de outro funil. Abra-o pelo funil dele para mudar de etapa.
                  </p>
                )}
              </div>

              {/* Layout: Activities List + Script Panel */}
              <div className="flex flex-1 overflow-hidden">

                {/* 1. Activities List */}
                <div className={cn(
                  'w-full flex-col border-r border-border/20 bg-background md:flex md:w-[400px] md:flex-shrink-0',
                  mobileShowDetail ? 'hidden' : 'flex',
                )}>
                  <div className="flex items-center justify-between border-b border-border/10 px-4 pt-4 pb-3 md:px-5">
                    <h3 className="text-[15px] font-bold tracking-tight text-foreground">Atividades</h3>
                    <div className="flex items-center gap-1.5">
                      {activities.length > 0 && (
                        confirmClear ? (
                          <div className="flex items-center gap-1.5">
                            <span className="text-[10.5px] text-muted-foreground">Limpar tudo?</span>
                            <button
                              type="button"
                              onClick={handleClearActivities}
                              disabled={clearing}
                              className="rounded-md bg-red-500/15 px-2 py-1 text-[10.5px] font-bold text-red-400 hover:bg-red-500/25 disabled:opacity-50"
                            >
                              {clearing ? 'Limpando...' : 'Confirmar'}
                            </button>
                            <button
                              type="button"
                              disabled={clearing}
                              onClick={() => setConfirmClear(false)}
                              className="rounded-md px-1.5 py-1 text-[10.5px] ui-muted-readable hover:text-foreground"
                            >
                              Cancelar
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmClear(true)}
                            title="Limpar todas as atividades"
                            aria-label="Limpar todas as atividades"
                            className="rounded-lg bg-muted/40 p-1.5 text-muted-foreground hover:bg-red-500/10 hover:text-red-400"
                          >
                            <Eraser className="h-4 w-4" />
                          </button>
                        )
                      )}
                      <button type="button" onClick={handleAddActivity} disabled={!!activeActivity} title="Nova atividade" aria-label="Nova atividade" className="rounded-lg bg-muted/40 p-1.5 text-muted-foreground hover:bg-muted/80 hover:text-foreground disabled:opacity-50">
                        <Plus className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {/* Compact progress — lives inside the column, not stealing column height */}
                  {activities.length > 0 && (() => {
                    const done = activities.filter(a => a.completed_at).length
                    const total = activities.length
                    const pct = Math.round((done / total) * 100)
                    return (
                      <div className="flex-shrink-0 border-b border-border/10 px-4 py-3 md:px-5">
                        <div className="mb-1.5 flex items-center justify-between">
                          <span className="text-[12px] font-medium ui-muted-readable">
                            <span className="font-bold text-foreground">{done}</span> de {total} concluídas
                          </span>
                          <span className={cn('text-[12px] font-black', pct === 100 ? 'text-green-500' : pct >= 50 ? 'text-brand-light' : 'ui-muted-subtle')}>{pct}%</span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-border/40">
                          <div
                            className={cn('h-full rounded-full transition-all duration-500', pct === 100 ? 'bg-green-500' : 'bg-primary')}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    )
                  })()}

                  <div ref={activitiesListRef} className="flex-1 overflow-y-auto scrollbar-none">
                    {loading ? (
                      <div className="flex items-center justify-center py-10"><div className="h-6 w-6 animate-spin rounded-full border-2 border-brand-light/30 border-t-primary" /></div>
                    ) : activities.length === 0 ? (
                      <div className="flex flex-col items-center justify-center gap-4 p-8 text-center">
                        <BookTemplate className="h-12 w-12 text-muted-foreground/20" />
                        <p className="text-[15px] font-medium ui-muted-readable">Nenhuma atividade cadastrada para este negócio.</p>
                        <button type="button" onClick={handleOpenPlaybookSelector} disabled={openingTemplates} className="w-full rounded-xl bg-primary px-4 py-3 text-sm font-bold text-primary-foreground shadow-md transition-all hover:bg-primary/90 disabled:opacity-60">
                          {openingTemplates ? 'Carregando...' : 'Escolher template'}
                        </button>
                        <button type="button" onClick={handleAddActivity} disabled={!!activeActivity} className="text-xs font-bold ui-muted-subtle hover:text-foreground disabled:opacity-50">
                          + Criar atividade manual
                        </button>
                      </div>
                    ) : (
                      <div className="pb-16">
                        {/* Botão de template compacto */}
                        <div className="px-4 py-3 border-b border-border/10">
                          <button type="button" onClick={handleOpenPlaybookSelector} disabled={openingTemplates} className="flex w-full disabled:opacity-60 items-center justify-center gap-2 rounded-lg border border-border/30 bg-muted/20 px-3 py-2 text-[12px] font-bold ui-muted-readable transition-all hover:border-brand-light/40 hover:bg-brand-light/5 hover:text-brand-light">
                            <BookTemplate className="h-3.5 w-3.5" /> {openingTemplates ? 'Carregando...' : 'Escolher template'}
                          </button>
                        </div>

                        {/* Cabeçalho da coluna Dias */}
                        <div className="flex items-center gap-3 border-b border-border/10 px-4 py-2">
                          <span className="w-5 flex-shrink-0 text-center text-[10px] font-black uppercase tracking-wider ui-muted-subtle">Dia</span>
                          <span className="text-[10px] font-black uppercase tracking-wider ui-muted-subtle">Próximas atividades</span>
                        </div>

                        {/* Lista flat: pendentes + agendadas ordenadas por dia */}
                        {sortForList([...actGroups.scheduled, ...actGroups.pending]).map((act) => (
                          <ActivityRow
                            key={act.id}
                            act={act}
                            fmt={fmt}
                            isSelected={selected?.id === act.id}
                            onToggle={handleToggle}
                            onSelect={(a) => { setSelected(a); setMobileShowDetail(true) }}
                            onSchedule={(act) => setActiveActivity({ activity: act, tab: 'schedule' })}
                          />
                        ))}

                        {/* Concluídas colapsáveis */}
                        {actGroups.done.length > 0 && (
                          <div className="border-t border-border/10 mt-2">
                            <button
                              type="button"
                              aria-expanded={showDone}
                              onClick={() => setShowDone((v) => !v)}
                              className="flex w-full items-center gap-2 px-4 py-2.5 text-[11px] font-bold uppercase tracking-wider ui-muted-subtle hover:text-foreground transition-colors"
                            >
                              {showDone ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                              Concluídas
                              <span className="ml-1 rounded-full bg-muted/60 px-1.5 py-0.5 text-[10px] font-black">{actGroups.done.length}</span>
                            </button>
                            {showDone && sortForList(actGroups.done).map((act) => (
                              <ActivityRow
                                key={act.id}
                                act={act}
                                fmt={fmt}
                                isSelected={selected?.id === act.id}
                                onToggle={handleToggle}
                                onSelect={(a) => { setSelected(a); setMobileShowDetail(true) }}
                                onSchedule={(act) => setActiveActivity({ activity: act, tab: 'schedule' })}
                              />
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* 2. Script Panel (Takes remaining space) */}
                <div className={cn(
                  'flex-1 flex-col overflow-y-auto bg-muted/5 scrollbar-none md:flex md:px-0',
                  mobileShowDetail ? 'flex' : 'hidden',
                )}>
                  {activities.length > 0 && (
                    <ScriptPanel
                      activity={selected}
                      variables={scriptVariables}
                      onEdit={() => selected && setActiveActivity({ activity: selected, tab: 'content' })}
                      onComplete={() => selected && handleToggle(selected)}
                      onBack={() => setMobileShowDetail(false)}
                    />
                  )}
                </div>

              </div>
            </div>
          )}

          {/* Other tabs remain simple */}
          {tab === 'contact' && (
            <div id="deal-panel-contact" role="tabpanel" aria-labelledby="deal-tab-contact" className="flex-1 overflow-hidden">
              <ContactTab
                key={deal.id}
                contact={contact}
                canManageFields={isAdmin}
                contactOptions={contactOptions}
                customFields={customFields}
                fieldValues={fieldValues}
                expectsContact={!!deal.lead_id}
                suggestedName={deal.lead?.name ?? deal.title}
                suggestedCompanyName={company?.name ?? deal.lead?.company ?? null}
                onRefresh={loadData}
                onManageFields={() => setShowFieldsManager('contact')}
                onCreateContact={handleCreateContact}
                onLinkContact={handleLinkContact}
                onContactUpdated={handleContactUpdated}
                conversions={conversions}
                conversionsError={conversionsError}
              />
            </div>
          )}

          {tab === 'company' && (
            <div id="deal-panel-company" role="tabpanel" aria-labelledby="deal-tab-company" className="flex-1 overflow-hidden">
              <CompanyTab
                key={deal.id}
                company={company}
                canManageFields={isAdmin}
                companies={companyOptions}
                customFields={customFields}
                fieldValues={fieldValues}
                expectsCompany={!!deal.company_id}
                onRefresh={loadData}
                onLinkCompany={async (id, companyName) => {
                  const res = await updateDeal(deal.id, { company_id: id })
                    .catch(() => ({ error: 'Não foi possível vincular a empresa. Tente de novo.' }))
                  if (res.error) {
                    toast.error(res.error)
                    throw new Error(res.error)
                  }

                  const selectedCompany = companyOptions.find((item) => item.id === id)
                  const syncedCompanyName = companyName ?? selectedCompany?.name
                  // A troca vale só para este negócio. O contato recebe a empresa só se
                  // ainda não tinha uma; antes a troca levava o contato e todos os
                  // outros negócios dele, sem aviso.
                  const leadHasCompany = Boolean(deal.lead?.company?.trim())
                  const syncLead = Boolean(deal.lead_id && syncedCompanyName && !leadHasCompany)
                  if (syncLead && deal.lead_id && syncedCompanyName) {
                    const leadRes = await updateLead(deal.lead_id, {
                      company_id: id,
                      company: syncedCompanyName,
                    })
                    if (leadRes.error) {
                      toast.error(leadRes.error)
                      throw new Error(leadRes.error)
                    }
                  }

                  applyDealPatch({
                    company_id: id,
                    company_name: id ? (selectedCompany?.name ?? companyName ?? null) : null,
                    lead: deal.lead && syncedCompanyName && syncLead
                      ? { ...deal.lead, company: syncedCompanyName }
                      : deal.lead,
                  })
                  loadData()
                }}
                onManageFields={() => setShowFieldsManager('company')}
              />
            </div>
          )}

          {tab === 'deal' && (
            <div id="deal-panel-deal" role="tabpanel" aria-labelledby="deal-tab-deal" className="flex-1 overflow-hidden">
              <DealInfoTab
                key={deal.id}
                deal={deal}
                canManageFields={isAdmin}
                otherDeals={otherDeals}
                customFields={customFields}
                fieldValues={fieldValues}
                onRefresh={loadData}
                onDealPatch={(patch) => applyDealPatchFor(deal.id, patch)}
                onOpenDeal={handleOpenRelatedDeal}
                onManageFields={() => setShowFieldsManager('deal')}
              />
            </div>
          )}

          {tab === 'notes' && (
            <div id="deal-panel-notes" role="tabpanel" aria-labelledby="deal-tab-notes" className="flex-1 overflow-hidden">
              <NotesTab
                key={deal.id}
                dealId={deal.id}
                history={history}
                currentUserId={currentUserId}
                isAdmin={isAdmin}
                onRefresh={loadData}
              />
            </div>
          )}

          {tab === 'history' && (
            <div id="deal-panel-history" role="tabpanel" aria-labelledby="deal-tab-history" className="flex-1 overflow-hidden">
              <HistoryTab
                history={history}
                loading={loading}
                error={historyError}
                conversions={conversions}
                conversionsError={conversionsError}
              />
            </div>
          )}
        </div>
      </div>

      <Dialog open={ownerDialogOpen} onOpenChange={setOwnerDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reatribuir responsável</DialogTitle>
            <DialogDescription>
              Escolha quem vai assumir este negócio. Só administradores podem trocar o responsável.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-2">
            <Label>Responsável</Label>
            <Select
              items={ownerItems}
              value={selectedOwnerId}
              onValueChange={(value) => { if (value) setSelectedOwnerId(value) }}
            >
              <SelectTrigger className="w-full" aria-label="Responsável">
                <SelectValue placeholder="Escolha o responsável" />
              </SelectTrigger>
              <SelectContent>
                {ownerItems.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOwnerDialogOpen(false)} disabled={savingOwner}>
              Cancelar
            </Button>
            <Button type="button" onClick={handleSaveOwner} disabled={savingOwner || selectedOwnerId === deal.owner_id}>
              {savingOwner ? 'Salvando...' : 'Salvar'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Unified Activity Modal */}
      {activeActivity && (
        <ActivityUnifiedModal
          activity={activeActivity.activity}
          draft={{ dealId: deal.id, assignedTo: deal.owner_id ?? null }}
          members={members}
          initialTab={activeActivity.tab}
          onClose={() => setActiveActivity(null)}
          onSaved={(updated) => {
            if (updated.deal_id !== dealRef.current.id) { setActiveActivity(null); return }
            setActivities((prev) => prev.some((a) => a.id === updated.id)
              ? prev.map((a) => a.id === updated.id ? updated : a)
              : [...prev, updated])
            setSelected((prev) => (prev?.id === updated.id || !activeActivity.activity ? updated : prev))
            setActiveActivity(null)
            loadData(true)
          }}
          onDeleted={(id) => {
            setActivities((prev) => prev.filter((a) => a.id !== id))
            setSelected((prev) => prev?.id === id ? null : prev)
            setActiveActivity(null)
            loadData(true)
          }}
        />
      )}

      {showSelector && (
        <PlaybookSelectorModal
          dealId={deal.id}
          hasExistingActivities={activities.length > 0}
          playbooks={playbooks}
          onClose={() => setShowSelector(false)}
          onApplied={() => {
            setShowSelector(false)
            loadData()
          }}
          onTemplatesChanged={() => {
            loadData(true)
          }}
        />
      )}

      <LostReasonDialog
        open={!!pendingLostStageId}
        dealTitle={displayName}
        stageName={pendingLostStage?.name ?? 'Perdido'}
        pending={moving}
        onCancel={() => setPendingLostStageId(null)}
        onConfirm={(reason) => { if (pendingLostStageId) performMove(pendingLostStageId, reason) }}
      />

      {showFieldsManager && isAdmin && (
        <CustomFieldsManagerModal 
          entityType={showFieldsManager}
          onClose={() => setShowFieldsManager(null)}
          onUpdated={loadData}
        />
      )}
    </div>
  )
}
