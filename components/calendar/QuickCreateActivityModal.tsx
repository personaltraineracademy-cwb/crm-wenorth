'use client'

import { useState, useTransition, useEffect, useMemo, useRef } from 'react'
import Link from 'next/link'
import { X, Calendar, Clock, User, Flag, Save, Building2, Bell, Search } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils/cn'
import { createDealActivity } from '@/lib/actions/playbook'
import { getDealsForSelect, type DealForSelect } from '@/lib/actions/deals'
import { useFormatters } from '@/components/providers/workspace-locale-provider'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { capitalizeFirst } from '@/components/calendar/calendar-dates'
import { fromDateTimeLocalValue, toDateTimeLocalValue } from '@/lib/utils/locale'

const ACTIVITY_TYPES = [
  { value: 'call',      label: 'Ligação' },
  { value: 'email',     label: 'E-mail' },
  { value: 'whatsapp',  label: 'WhatsApp' },
  { value: 'meeting',   label: 'Reunião' },
  { value: 'task',      label: 'Tarefa' },
  { value: 'proposal',  label: 'Proposta' },
] as const

type ActivityTypeValue = typeof ACTIVITY_TYPES[number]['value']

const PRIORITY_ITEMS = [
  { value: 'low',    label: 'Baixa' },
  { value: 'normal', label: 'Normal' },
  { value: 'high',   label: 'Alta' },
  { value: 'urgent', label: 'Urgente' },
]

const REMINDER_OPTIONS = [
  { value: null,  label: 'Sem lembrete' },
  { value: 15,   label: '15 min antes' },
  { value: 60,   label: '1 hora antes' },
  { value: 1440, label: '1 dia antes' },
] as const

type ReminderOffset = typeof REMINDER_OPTIONS[number]['value']

/** Valor do select de responsável que significa "sem responsável". */
const NO_ASSIGNEE = 'none'

const SEARCH_DEBOUNCE_MS = 300

/** Limite de getDealsForSelect (lib/actions/deals.ts). */
const DEALS_SELECT_LIMIT = 200

const fieldLabel = 'flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground'

interface QuickCreateActivityModalProps {
  /** Dia sugerido ('AAAA-MM-DD', no fuso do workspace). A hora começa em 09:00. */
  initialDay?: string
  members: { id: string; name: string }[]
  currentUserId: string
  onClose: () => void
  onCreated: () => void
}

export function QuickCreateActivityModal({
  initialDay,
  members,
  currentUserId,
  onClose,
  onCreated,
}: QuickCreateActivityModalProps) {
  const fmt = useFormatters()
  const timezone = fmt.timezone

  const [title, setTitle] = useState('')
  const [activityType, setActivityType] = useState<ActivityTypeValue>('call')
  // Valor do <input type="datetime-local"> = data e hora "de parede" no fuso do workspace.
  const [startAt, setStartAt] = useState(() => {
    if (initialDay) return `${initialDay}T09:00`
    const nextHour = new Date(Math.ceil(Date.now() / 3_600_000) * 3_600_000)
    return toDateTimeLocalValue(nextHour, timezone)
  })
  const [assignedTo, setAssignedTo] = useState<string>(currentUserId)
  const [priority, setPriority] = useState<string>('normal')
  const [reminderOffset, setReminderOffset] = useState<ReminderOffset>(60)
  const [isPending, startTransition] = useTransition()

  // Negócios (busca no servidor)
  const [dealSearch, setDealSearch] = useState('')
  const [selectedDeal, setSelectedDeal] = useState<DealForSelect | null>(null)
  const [deals, setDeals] = useState<DealForSelect[]>([])
  const [dealsHasMore, setDealsHasMore] = useState(false)
  const [dealsLoading, setDealsLoading] = useState(true)
  const [dealsError, setDealsError] = useState<string | null>(null)
  const dealsRequestRef = useRef(0)

  useEffect(() => {
    const requestId = ++dealsRequestRef.current
    setDealsLoading(true)
    const timer = setTimeout(async () => {
      let list: DealForSelect[] | null
      try {
        list = await getDealsForSelect(dealSearch)
      } catch {
        list = null
      }
      if (requestId !== dealsRequestRef.current) return
      if (list === null) {
        setDealsError('Não foi possível carregar os negócios. Verifique a conexão.')
        setDeals([])
        setDealsHasMore(false)
      } else {
        setDealsError(null)
        setDeals(list)
        // getDealsForSelect devolve no máximo DEALS_SELECT_LIMIT; lista cheia = pode haver mais.
        setDealsHasMore(list.length >= DEALS_SELECT_LIMIT)
      }
      setDealsLoading(false)
    }, dealSearch ? SEARCH_DEBOUNCE_MS : 0)
    return () => clearTimeout(timer)
  }, [dealSearch])

  const dealLabel = (d: DealForSelect) => `${d.title}${d.lead_name ? ` — ${d.lead_name}` : ''}`

  // O negócio escolhido continua na lista mesmo se a busca mudar.
  const dealItems = useMemo(() => {
    const list = selectedDeal && !deals.some((d) => d.id === selectedDeal.id) ? [selectedDeal, ...deals] : deals
    return list.map((d) => ({ value: d.id, label: dealLabel(d), deal: d }))
  }, [deals, selectedDeal])

  const assigneeItems = useMemo(() => {
    const list = [{ value: NO_ASSIGNEE, label: 'Nenhum' }, ...members.map((m) => ({ value: m.id, label: m.name }))]
    if (!members.some((m) => m.id === currentUserId)) list.splice(1, 0, { value: currentUserId, label: 'Eu' })
    return list
  }, [members, currentUserId])

  const noDealsAtAll = !dealsLoading && !dealsError && !dealSearch.trim() && deals.length === 0 && !selectedDeal

  const startIso = fromDateTimeLocalValue(startAt, timezone)
  const startPreview = startIso
    ? `${capitalizeFirst(fmt.dateLong(startIso))} às ${fmt.time(startIso)}`
    : null

  function handleSave() {
    const cleanTitle = title.trim()
    if (!cleanTitle) { toast.error('Informe o título da atividade.'); return }
    if (!selectedDeal) { toast.error('Selecione um negócio.'); return }
    if (!startIso) { toast.error('Informe a data e a hora.'); return }

    const reminderIso =
      reminderOffset !== null ? new Date(new Date(startIso).getTime() - reminderOffset * 60_000).toISOString() : null

    startTransition(async () => {
      try {
        const res = await createDealActivity({
          deal_id: selectedDeal.id,
          title: cleanTitle,
          activity_type: activityType,
          scheduled_start_at: startIso,
          due_date: startIso,
          // null explícito = "Nenhum" (sem responsável).
          assigned_to: assignedTo === NO_ASSIGNEE ? null : assignedTo,
          priority,
          // null explícito quando "Sem lembrete" → respeita o opt-out.
          reminder_at: reminderIso,
          day_offset: 0,
          is_custom: true,
        })
        if (res.error) { toast.error(res.error); return }
        toast.success('Atividade criada.')
        onCreated()
      } catch {
        toast.error('Não foi possível criar a atividade. Tente de novo.')
      }
    })
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !isPending) onClose() }}>
      <DialogContent showCloseButton={false} className="max-h-[calc(100dvh-2rem)] gap-0 overflow-y-auto p-0 sm:max-w-md">
        {/* Cabeçalho */}
        <div className="flex items-center justify-between border-b border-border/30 px-5 py-4">
          <div className="flex items-center gap-2">
            <Calendar className="h-4 w-4 text-brand-light" aria-hidden="true" />
            <DialogTitle className="text-sm font-bold leading-normal tracking-normal text-foreground">Nova atividade</DialogTitle>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isPending}
            aria-label="Fechar"
            className="rounded-lg p-1 text-muted-foreground hover:bg-white/5 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-light/50"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <DialogDescription className="sr-only">Agende uma atividade ligada a um negócio aberto.</DialogDescription>

        {noDealsAtAll ? (
          <div className="space-y-3 px-5 py-8 text-center">
            <Building2 className="mx-auto h-8 w-8 text-muted-foreground" aria-hidden="true" />
            <p className="text-sm font-semibold text-foreground">Nenhum negócio aberto</p>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Toda atividade fica ligada a um negócio. Crie um negócio no Funil (ou peça a um administrador
              para incluir você em um) e depois volte aqui para agendar.
            </p>
            <Link
              href="/pipeline"
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-white hover:bg-primary/90"
            >
              Ir para o Funil
            </Link>
          </div>
        ) : (
          <div className="space-y-4 p-5">
            {/* Título */}
            <div className="space-y-1.5">
              <label htmlFor="qca-title" className={fieldLabel}>Título</label>
              <input
                id="qca-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ex.: Ligar para o cliente"
                maxLength={200}
                autoFocus
                className="h-9 w-full rounded-lg border border-border/40 bg-card/60 px-3 text-sm text-foreground placeholder:text-muted-foreground focus:border-brand-light/50 focus:outline-none focus:ring-1 focus:ring-brand-light/30"
              />
            </div>

            {/* Tipo */}
            <div className="space-y-1.5">
              <span className={fieldLabel} id="qca-type">Tipo</span>
              <div className="flex flex-wrap gap-1.5" role="group" aria-labelledby="qca-type">
                {ACTIVITY_TYPES.map((t) => (
                  <button
                    key={t.value}
                    type="button"
                    onClick={() => setActivityType(t.value)}
                    aria-pressed={activityType === t.value}
                    className={cn(
                      'rounded-lg border px-3 py-1.5 text-[11px] font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-light/50',
                      activityType === t.value
                        ? 'border-brand-light/40 bg-brand-light/15 text-brand-light'
                        : 'border-border/30 text-muted-foreground hover:border-border/60 hover:text-foreground'
                    )}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Negócio */}
            <div className="space-y-1.5">
              <label htmlFor="qca-deal-search" className={fieldLabel}>
                <Building2 className="h-3 w-3" aria-hidden="true" /> Negócio
              </label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                <input
                  id="qca-deal-search"
                  type="search"
                  value={dealSearch}
                  onChange={(e) => setDealSearch(e.target.value)}
                  placeholder="Buscar negócio pelo título"
                  className="h-9 w-full rounded-lg border border-border/40 bg-card/60 pl-8 pr-3 text-sm text-foreground placeholder:text-muted-foreground focus:border-brand-light/50 focus:outline-none focus:ring-1 focus:ring-brand-light/30"
                />
              </div>
              <Select
                items={dealItems.map(({ value, label }) => ({ value, label }))}
                value={selectedDeal?.id ?? null}
                onValueChange={(value) => setSelectedDeal(dealItems.find((d) => d.value === value)?.deal ?? null)}
                disabled={dealsLoading && dealItems.length === 0}
              >
                <SelectTrigger size="sm" aria-label="Negócio" className="w-full">
                  <SelectValue placeholder={dealsLoading ? 'Carregando…' : 'Selecionar negócio…'} />
                </SelectTrigger>
                <SelectContent>
                  {dealItems.map((d) => (
                    <SelectItem key={d.value} value={d.value}>{d.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {dealsError ? (
                <p className="text-[11px] text-red-400" role="alert">{dealsError}</p>
              ) : !dealsLoading && dealSearch.trim() && deals.length === 0 ? (
                <p className="text-[11px] text-muted-foreground">Nenhum negócio aberto com esse título.</p>
              ) : dealsHasMore ? (
                <p className="text-[11px] text-muted-foreground">Mostrando os {DEALS_SELECT_LIMIT} mais recentes. Digite para buscar os outros.</p>
              ) : null}
            </div>

            {/* Data e hora */}
            <div className="space-y-1.5">
              <label htmlFor="qca-start" className={fieldLabel}>
                <Clock className="h-3 w-3" aria-hidden="true" /> Data e hora
              </label>
              <input
                id="qca-start"
                type="datetime-local"
                lang="pt-BR"
                value={startAt}
                onChange={(e) => setStartAt(e.target.value)}
                aria-describedby="qca-start-preview"
                className="h-9 w-full rounded-lg border border-border/40 bg-card/60 px-3 text-sm text-foreground [color-scheme:dark] focus:border-brand-light/50 focus:outline-none focus:ring-1 focus:ring-brand-light/30"
              />
              <p id="qca-start-preview" className={cn('text-[11px]', startPreview ? 'text-muted-foreground' : 'text-red-400')}>
                {startPreview ?? 'Informe a data e a hora.'}
              </p>
            </div>

            {/* Lembrete */}
            <div className="space-y-1.5">
              <span className={fieldLabel} id="qca-reminder">
                <Bell className="h-3 w-3" aria-hidden="true" /> Lembrete
              </span>
              <div className="flex flex-wrap gap-1.5" role="group" aria-labelledby="qca-reminder">
                {REMINDER_OPTIONS.map((opt) => (
                  <button
                    key={String(opt.value)}
                    type="button"
                    onClick={() => setReminderOffset(opt.value)}
                    aria-pressed={reminderOffset === opt.value}
                    className={cn(
                      'rounded-lg border px-3 py-1.5 text-[11px] font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-light/50',
                      reminderOffset === opt.value
                        ? 'border-brand-light/40 bg-brand-light/15 text-brand-light'
                        : 'border-border/30 text-muted-foreground hover:border-border/60 hover:text-foreground'
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Responsável + prioridade */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <span className={fieldLabel}>
                  <User className="h-3 w-3" aria-hidden="true" /> Responsável
                </span>
                <Select items={assigneeItems} value={assignedTo} onValueChange={(value) => { if (value) setAssignedTo(value) }}>
                  <SelectTrigger size="sm" aria-label="Responsável" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {assigneeItems.map((m) => (
                      <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <span className={fieldLabel}>
                  <Flag className="h-3 w-3" aria-hidden="true" /> Prioridade
                </span>
                <Select items={PRIORITY_ITEMS} value={priority} onValueChange={(value) => { if (value) setPriority(value) }}>
                  <SelectTrigger size="sm" aria-label="Prioridade" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PRIORITY_ITEMS.map((o) => (
                      <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>
        )}

        {/* Rodapé */}
        <div className="flex items-center justify-end gap-2 border-t border-border/30 px-5 py-4">
          <button
            type="button"
            onClick={onClose}
            disabled={isPending}
            className="rounded-lg border border-border/40 px-4 py-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-white/5 hover:text-foreground disabled:opacity-50"
          >
            Cancelar
          </button>
          {!noDealsAtAll && (
            <button
              type="button"
              onClick={handleSave}
              disabled={isPending || !title.trim() || !selectedDeal || !startIso}
              className="flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-white transition-all hover:bg-primary/90 disabled:opacity-50"
            >
              <Save className="h-3 w-3" aria-hidden="true" />
              {isPending ? 'Criando…' : 'Criar atividade'}
            </button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
