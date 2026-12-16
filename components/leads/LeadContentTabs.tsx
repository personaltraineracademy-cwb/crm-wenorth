'use client'

import { useState } from 'react'
import { MessagesPanel } from '@/components/inbox/MessagesPanel'
import { ActivityTimeline } from './ActivityTimeline'
import type { ActivityRow, LeadDealActivity } from '@/lib/actions/activities'

interface LeadContentTabsProps {
  leadId: string
  workspaceId: string
  activities: ActivityRow[]
  dealActivities?: LeadDealActivity[]
  members?: { id: string; name: string }[]
}

const TABS = [
  { key: 'timeline', label: 'Linha do tempo' },
  { key: 'messages', label: 'Mensagens (Inbox)' },
] as const

export function LeadContentTabs({ leadId, workspaceId, activities, dealActivities = [], members = [] }: LeadContentTabsProps) {
  const [tab, setTab] = useState<'timeline' | 'messages'>('timeline')

  return (
    <div className="flex h-full min-w-0 flex-col gap-5">
      <div className="flex items-center gap-2 border-b border-border/40 pb-1" role="tablist">
        {TABS.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={tab === item.key}
            onClick={() => setTab(item.key)}
            className={`rounded-lg px-4 py-2 text-[13px] font-bold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              tab === item.key
                ? 'bg-foreground text-background shadow-md'
                : 'text-muted-foreground hover:bg-ink/5 hover:text-foreground'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="min-w-0 flex-1">
        {tab === 'timeline' ? (
          <ActivityTimeline activities={activities} dealActivities={dealActivities} leadId={leadId} members={members} />
        ) : (
          <MessagesPanel leadId={leadId} workspaceId={workspaceId} />
        )}
      </div>
    </div>
  )
}
