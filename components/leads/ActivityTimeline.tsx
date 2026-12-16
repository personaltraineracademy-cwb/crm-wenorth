'use client'

import { useEffect, useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Phone, Mail, Video, FileText, Plus, Briefcase, CheckCircle2, Clock, Pencil, Trash2, RotateCcw } from 'lucide-react'
import { cn } from '@/lib/utils'
import { buttonVariants } from '@/components/ui/button'
import { useFormatters } from '@/components/providers/workspace-locale-provider'
import { ActivityForm } from './ActivityForm'
import { ActivityUnifiedModal } from '@/components/pipeline/ActivityUnifiedModal'
import { getInitials } from './LeadCard'
import { deleteActivity } from '@/lib/actions/activities'
import type { ActivityRow, LeadDealActivity } from '@/lib/actions/activities'
import { deleteDealActivity, toggleDealActivity } from '@/lib/actions/playbook'
import type { DealActivity } from '@/types/supabase'

interface ActivityTimelineProps {
  activities: ActivityRow[]
  dealActivities?: LeadDealActivity[]
  leadId: string
  /** Membros do workspace, para escolher o responsável ao editar atividade de negócio. */
  members?: { id: string; name: string }[]
}

type DbActivityType = 'call' | 'email' | 'meeting' | 'note'

const ACTIVITY_CONFIG: Record<
  DbActivityType,
  { label: string; icon: React.ElementType; iconClass: string; dotClass: string }
> = {
  call: {
    label: 'Ligação',
    icon: Phone,
    iconClass: 'text-blue-600 dark:text-blue-400',
    dotClass: 'bg-blue-100 dark:bg-blue-900/60',
  },
  email: {
    label: 'E-mail',
    icon: Mail,
    iconClass: 'text-violet-600 dark:text-violet-400',
    dotClass: 'bg-violet-100 dark:bg-violet-900/60',
  },
  meeting: {
    label: 'Reunião',
    icon: Video,
    iconClass: 'text-emerald-600 dark:text-emerald-400',
    dotClass: 'bg-emerald-100 dark:bg-emerald-900/60',
  },
  note: {
    label: 'Nota',
    icon: FileText,
    iconClass: 'text-amber-600 dark:text-amber-400',
    dotClass: 'bg-amber-100 dark:bg-amber-900/60',
  },
}

const FALLBACK_CONFIG = {
  label: 'Atividade',
  icon: FileText,
  iconClass: 'text-muted-foreground',
  dotClass: 'bg-muted',
}

const DEAL_ACTIVITY_LABELS: Record<string, string> = {
  call: 'Ligação',
  email: 'E-mail',
  whatsapp: 'WhatsApp',
  instagram: 'Instagram',
  meeting: 'Reunião',
  task: 'Tarefa',
  social: 'Rede social',
  proposal: 'Proposta',
  closure: 'Fechamento',
}

type TimelineItem =
  | { kind: 'lead'; key: string; at: string; activity: ActivityRow }
  | { kind: 'deal'; key: string; at: string; activity: LeadDealActivity }

/** Mesma regra do servidor para o instante mostrado de uma atividade de negócio. */
function dealActivityAt(row: DealActivity): string {
  return row.completed_at ?? row.scheduled_start_at ?? row.due_date ?? row.created_at
}

const ACTION_BUTTON =
  'inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50'

export function ActivityTimeline({ activities, dealActivities = [], leadId, members = [] }: ActivityTimelineProps) {
  const router = useRouter()
  const [showForm, setShowForm] = useState(false)
  const fmt = useFormatters()
  const [isPending, startTransition] = useTransition()

  // Cópias locais: a lista muda na hora e o servidor confirma depois (router.refresh).
  const [leadList, setLeadList] = useState(activities)
  const [dealList, setDealList] = useState(dealActivities)
  useEffect(() => setLeadList(activities), [activities])
  useEffect(() => setDealList(dealActivities), [dealActivities])

  const [editingLeadId, setEditingLeadId] = useState<string | null>(null)
  const [editingDeal, setEditingDeal] = useState<LeadDealActivity | null>(null)
  const [confirmKey, setConfirmKey] = useState<string | null>(null)

  // Atividades do lead + atividades dos negócios dele, da mais nova para a mais antiga.
  const items = useMemo<TimelineItem[]>(() => {
    const list: TimelineItem[] = [
      ...leadList.map((activity) => ({ kind: 'lead' as const, key: `l-${activity.id}`, at: activity.occurred_at, activity })),
      ...dealList.map((activity) => ({ kind: 'deal' as const, key: `d-${activity.id}`, at: activity.at, activity })),
    ]
    return list.sort((a, b) => {
      const diff = new Date(b.at).getTime() - new Date(a.at).getTime()
      return diff !== 0 ? diff : a.key < b.key ? 1 : -1
    })
  }, [leadList, dealList])

  function handleLeadSaved(
    id: string,
    saved?: { type: ActivityRow['type']; title: string; description: string | null; occurred_at: string }
  ) {
    if (saved) {
      setLeadList((prev) =>
        prev.map((a) => (a.id === id ? { ...a, ...saved, occurred_at: new Date(saved.occurred_at).toISOString() } : a))
      )
    }
    setEditingLeadId(null)
    router.refresh()
  }

  function handleDeleteLead(id: string) {
    startTransition(async () => {
      try {
        const res = await deleteActivity(leadId, id)
        if (res.error) {
          toast.error(res.error)
          return
        }
        toast.success('Atividade excluída.')
        setLeadList((prev) => prev.filter((a) => a.id !== id))
        setConfirmKey(null)
        router.refresh()
      } catch {
        toast.error('Não foi possível excluir a atividade. Tente de novo.')
      }
    })
  }

  function patchDeal(id: string, patch: Partial<DealActivity>) {
    setDealList((prev) =>
      prev.map((d) => {
        if (d.id !== id) return d
        const row = { ...d.row, ...patch }
        return {
          ...d,
          row,
          title: row.title,
          activity_type: row.activity_type,
          notes: row.notes,
          completed_at: row.completed_at,
          at: dealActivityAt(row),
          assignee_name: row.assigned_to ? members.find((m) => m.id === row.assigned_to)?.name ?? d.assignee_name : null,
        }
      })
    )
  }

  function handleToggleDeal(activity: LeadDealActivity) {
    const complete = !activity.completed_at
    const previous = activity.row.completed_at
    patchDeal(activity.id, { completed_at: complete ? new Date().toISOString() : null })
    startTransition(async () => {
      try {
        const res = await toggleDealActivity(activity.id, complete)
        if (res.error) {
          toast.error(res.error)
          patchDeal(activity.id, { completed_at: previous })
          return
        }
        toast.success(complete ? 'Atividade concluída.' : 'Atividade reaberta.')
        router.refresh()
      } catch {
        toast.error('Não foi possível atualizar a atividade. Tente de novo.')
        patchDeal(activity.id, { completed_at: previous })
      }
    })
  }

  function handleDeleteDeal(id: string) {
    startTransition(async () => {
      try {
        const res = await deleteDealActivity(id)
        if (res.error) {
          toast.error(res.error)
          return
        }
        toast.success('Atividade excluída.')
        setDealList((prev) => prev.filter((d) => d.id !== id))
        setConfirmKey(null)
        router.refresh()
      } catch {
        toast.error('Não foi possível excluir a atividade. Tente de novo.')
      }
    })
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="overflow-hidden rounded-2xl border border-border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-4 sm:px-6">
          <h2 className="text-sm font-semibold text-foreground">
            Atividades
            <span className="ml-1.5 font-normal text-muted-foreground">({items.length})</span>
          </h2>
          <button
            type="button"
            onClick={() => setShowForm((v) => !v)}
            className={cn(
              buttonVariants({ variant: showForm ? 'outline' : 'default', size: 'sm' }),
              'gap-1.5',
            )}
          >
            <Plus className="h-3.5 w-3.5" />
            {showForm ? 'Cancelar' : 'Registrar atividade'}
          </button>
        </div>

        {showForm && (
          <div className="border-b border-border p-4 sm:p-5">
            <ActivityForm leadId={leadId} onSuccess={() => setShowForm(false)} />
          </div>
        )}

        {items.length === 0 ? (
          <div className="flex h-40 flex-col items-center justify-center gap-2 px-4 text-center">
            <FileText className="h-7 w-7 text-muted-foreground" />
            <p className="text-sm text-muted-foreground">Nenhuma atividade registrada</p>
            <p className="text-xs text-muted-foreground">
              Clique em &quot;Registrar atividade&quot; para começar. As atividades dos negócios deste lead também aparecem aqui.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {items.map((item) =>
              item.kind === 'lead' ? (
                editingLeadId === item.activity.id ? (
                  <li key={item.key} className="px-4 py-5 sm:px-6">
                    <ActivityForm
                      leadId={leadId}
                      activity={item.activity}
                      onSuccess={(saved) => handleLeadSaved(item.activity.id, saved)}
                      onCancel={() => setEditingLeadId(null)}
                    />
                  </li>
                ) : (
                  <LeadActivityItem
                    key={item.key}
                    activity={item.activity}
                    when={fmt.dateTime(item.at)}
                    confirming={confirmKey === item.key}
                    busy={isPending}
                    onEdit={() => setEditingLeadId(item.activity.id)}
                    onAskDelete={() => setConfirmKey(item.key)}
                    onCancelDelete={() => setConfirmKey(null)}
                    onDelete={() => handleDeleteLead(item.activity.id)}
                  />
                )
              ) : (
                <DealActivityItem
                  key={item.key}
                  activity={item.activity}
                  when={fmt.dateTime(item.at)}
                  confirming={confirmKey === item.key}
                  busy={isPending}
                  onToggle={() => handleToggleDeal(item.activity)}
                  onEdit={() => setEditingDeal(item.activity)}
                  onAskDelete={() => setConfirmKey(item.key)}
                  onCancelDelete={() => setConfirmKey(null)}
                  onDelete={() => handleDeleteDeal(item.activity.id)}
                />
              )
            )}
          </ul>
        )}
      </div>

      {editingDeal && (
        <ActivityUnifiedModal
          activity={editingDeal.row}
          members={members}
          onClose={() => setEditingDeal(null)}
          onSaved={(updated) => {
            patchDeal(updated.id, updated)
            setEditingDeal(null)
            router.refresh()
          }}
          onDeleted={(id) => {
            setDealList((prev) => prev.filter((d) => d.id !== id))
            setEditingDeal(null)
            router.refresh()
          }}
        />
      )}
    </div>
  )
}

interface ItemActionProps {
  confirming: boolean
  busy: boolean
  onEdit: () => void
  onAskDelete: () => void
  onCancelDelete: () => void
  onDelete: () => void
}

function ItemActions({
  confirming,
  busy,
  onEdit,
  onAskDelete,
  onCancelDelete,
  onDelete,
  children,
}: ItemActionProps & { children?: React.ReactNode }) {
  if (confirming) {
    return (
      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        <span className="text-xs text-muted-foreground">Excluir esta atividade?</span>
        <button
          type="button"
          onClick={onDelete}
          disabled={busy}
          className="rounded-md bg-destructive/10 px-2.5 py-1 text-xs font-semibold text-destructive hover:bg-destructive/20 disabled:opacity-50"
        >
          {busy ? 'Excluindo…' : 'Confirmar exclusão'}
        </button>
        <button type="button" onClick={onCancelDelete} disabled={busy} className={ACTION_BUTTON}>
          Cancelar
        </button>
      </div>
    )
  }
  return (
    <div className="mt-2 -ml-2 flex flex-wrap items-center gap-1">
      {children}
      <button type="button" onClick={onEdit} disabled={busy} className={ACTION_BUTTON}>
        <Pencil className="h-3 w-3" />
        Editar
      </button>
      <button type="button" onClick={onAskDelete} disabled={busy} className={cn(ACTION_BUTTON, 'hover:text-destructive')}>
        <Trash2 className="h-3 w-3" />
        Excluir
      </button>
    </div>
  )
}

function LeadActivityItem({
  activity,
  when,
  ...actions
}: { activity: ActivityRow; when: string } & ItemActionProps) {
  const config = ACTIVITY_CONFIG[activity.type as DbActivityType] ?? FALLBACK_CONFIG
  const Icon = config.icon
  const authorName = activity.author_profile?.full_name?.trim() || 'Sem nome'

  return (
    <li className="flex gap-4 px-4 py-5 sm:px-6">
      <div className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-xl', config.dotClass)}>
        <Icon className={cn('h-4 w-4', config.iconClass)} />
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            {config.label}
          </p>
          <time dateTime={activity.occurred_at} className="shrink-0 text-xs text-muted-foreground">{when}</time>
        </div>
        <p className="mt-1.5 break-words text-sm font-semibold text-foreground">{activity.title}</p>
        {activity.description && (
          <p className="mt-1 whitespace-pre-line break-words text-sm leading-relaxed text-muted-foreground">
            {activity.description}
          </p>
        )}
        <div className="mt-2.5 flex items-center gap-1.5">
          <span className="flex h-4 w-4 items-center justify-center rounded-full bg-muted text-[9px] font-semibold text-muted-foreground">
            {getInitials(authorName)}
          </span>
          <span className="text-xs text-muted-foreground">{authorName}</span>
        </div>
        <ItemActions {...actions} />
      </div>
    </li>
  )
}

function DealActivityItem({
  activity,
  when,
  onToggle,
  ...actions
}: { activity: LeadDealActivity; when: string; onToggle: () => void } & ItemActionProps) {
  const done = Boolean(activity.completed_at)
  const typeLabel = DEAL_ACTIVITY_LABELS[activity.activity_type] ?? 'Atividade'

  return (
    <li className="flex gap-4 px-4 py-5 sm:px-6">
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-muted">
        <Briefcase className="h-4 w-4 text-muted-foreground" />
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            {typeLabel} · negócio
          </p>
          <time dateTime={activity.at} className="shrink-0 text-xs text-muted-foreground">{when}</time>
        </div>
        <p className="mt-1.5 break-words text-sm font-semibold text-foreground">{activity.title}</p>
        <p className="mt-0.5 truncate text-xs text-muted-foreground" title={activity.deal_title}>
          Negócio: {activity.deal_title}
        </p>
        {activity.notes && (
          <p className="mt-1 whitespace-pre-line break-words text-sm leading-relaxed text-muted-foreground">
            {activity.notes}
          </p>
        )}
        <div className="mt-2.5 flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
          <span className={cn('inline-flex items-center gap-1', done && 'text-brand-light')}>
            {done ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Clock className="h-3.5 w-3.5" />}
            {done ? 'Concluída' : 'Pendente'}
          </span>
          {activity.assignee_name && <span>Responsável: {activity.assignee_name}</span>}
        </div>
        <ItemActions {...actions}>
          <button type="button" onClick={onToggle} disabled={actions.busy} className={ACTION_BUTTON}>
            {done ? <RotateCcw className="h-3 w-3" /> : <CheckCircle2 className="h-3 w-3" />}
            {done ? 'Reabrir' : 'Concluir'}
          </button>
        </ItemActions>
      </div>
    </li>
  )
}
