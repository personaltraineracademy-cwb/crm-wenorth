'use client'

import { useMemo, useState } from 'react'
import { Phone, Mail, Video, FileText, Plus, Briefcase, CheckCircle2, Clock } from 'lucide-react'
import { cn } from '@/lib/utils'
import { buttonVariants } from '@/components/ui/button'
import { useFormatters } from '@/components/providers/workspace-locale-provider'
import { ActivityForm } from './ActivityForm'
import { getInitials } from './LeadCard'
import type { ActivityRow, LeadDealActivity } from '@/lib/actions/activities'

interface ActivityTimelineProps {
  activities: ActivityRow[]
  dealActivities?: LeadDealActivity[]
  leadId: string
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

export function ActivityTimeline({ activities, dealActivities = [], leadId }: ActivityTimelineProps) {
  const [showForm, setShowForm] = useState(false)
  const fmt = useFormatters()

  // Atividades do lead + atividades dos negócios dele, da mais nova para a mais antiga.
  const items = useMemo<TimelineItem[]>(() => {
    const list: TimelineItem[] = [
      ...activities.map((activity) => ({ kind: 'lead' as const, key: `l-${activity.id}`, at: activity.occurred_at, activity })),
      ...dealActivities.map((activity) => ({ kind: 'deal' as const, key: `d-${activity.id}`, at: activity.at, activity })),
    ]
    return list.sort((a, b) => {
      const diff = new Date(b.at).getTime() - new Date(a.at).getTime()
      return diff !== 0 ? diff : a.key < b.key ? 1 : -1
    })
  }, [activities, dealActivities])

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
                <LeadActivityItem key={item.key} activity={item.activity} when={fmt.dateTime(item.at)} />
              ) : (
                <DealActivityItem key={item.key} activity={item.activity} when={fmt.dateTime(item.at)} />
              )
            )}
          </ul>
        )}
      </div>
    </div>
  )
}

function LeadActivityItem({ activity, when }: { activity: ActivityRow; when: string }) {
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
      </div>
    </li>
  )
}

function DealActivityItem({ activity, when }: { activity: LeadDealActivity; when: string }) {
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
          <span>Somente leitura: edite pelo negócio.</span>
        </div>
      </div>
    </li>
  )
}
