'use client'

import { useState, useRef, useEffect, useCallback } from 'react'
import Link from 'next/link'
import {
  Bell, CheckCheck, Clock, Building2, User, Calendar,
  AlertCircle, Star, UserPlus, ChevronRight, Loader2, WifiOff,
} from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import type { InboxNotification } from '@/lib/actions/inbox'
import { markNotificationRead, markAllNotificationsRead } from '@/lib/actions/inbox'
import { useFormatters } from '@/components/providers/workspace-locale-provider'

const POLL_INTERVAL_MS = 60_000

const EVENT_ICONS: Record<string, React.ElementType> = {
  lead_assigned: User,
  deal_stage_changed: Building2,
  deal_due_soon: Clock,
  activity_reminder: Calendar,
  member_invited: UserPlus,
  member_joined: Star,
  plan_lead_limit: AlertCircle,
  channel_disconnected: WifiOff,
  webhook_disabled: WifiOff,
}

const EVENT_COLORS: Record<string, string> = {
  lead_assigned: 'text-blue-400 bg-blue-500/10',
  deal_stage_changed: 'text-violet-400 bg-violet-500/10',
  deal_due_soon: 'text-amber-400 bg-amber-500/10',
  activity_reminder: 'text-green-400 bg-green-500/10',
  member_invited: 'text-cyan-400 bg-cyan-500/10',
  member_joined: 'text-brand-light bg-brand-light/10',
  plan_lead_limit: 'text-amber-400 bg-amber-500/10',
  channel_disconnected: 'text-red-400 bg-red-500/10',
  webhook_disabled: 'text-red-400 bg-red-500/10',
}

function notificationHref(n: InboxNotification): string {
  // O quadro abre o funil certo do negócio a partir do ?deal= (área do funil).
  if (n.related_deal_id) return `/pipeline?deal=${n.related_deal_id}`
  if (n.related_lead_id) return `/leads/${n.related_lead_id}`
  if (n.event_type === 'plan_lead_limit') return '/settings/billing'
  if (n.event_type === 'channel_disconnected') return '/settings/channels'
  if (n.event_type === 'webhook_disabled') return '/settings/developers'
  return '/dashboard'
}

function badgeText(count: number): string {
  // Mesmo teto do selo da Caixa de entrada no menu.
  return count > 99 ? '99+' : String(count)
}

interface NotificationBellProps {
  initialNotifications: InboxNotification[]
  initialUnreadCount: number
  /** 'sidebar': botão de linha inteira + painel abre para cima */
  variant?: 'header' | 'sidebar'
  /** sidebar rail (colapsada): só ícone */
  collapsed?: boolean
}

export function NotificationBell({ initialNotifications, initialUnreadCount, variant = 'header', collapsed = false }: NotificationBellProps) {
  const fmt = useFormatters()
  const [open, setOpen] = useState(false)
  const [notifications, setNotifications] = useState(initialNotifications)
  // Total de não lidas vem sempre do servidor (a lista mostra só as mais recentes).
  const [unreadCount, setUnreadCount] = useState(initialUnreadCount)
  const [markingAll, setMarkingAll] = useState(false)
  const panelRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)

  // Trocar de workspace (ou router.refresh) traz uma lista nova do servidor.
  useEffect(() => {
    setNotifications(initialNotifications)
    setUnreadCount(initialUnreadCount)
  }, [initialNotifications, initialUnreadCount])

  const fetchNotifications = useCallback(async () => {
    try {
      const res = await fetch('/api/notifications/unread', { cache: 'no-store' })
      if (!res.ok) return
      const json = await res.json() as { data?: InboxNotification[]; unreadCount?: number }
      if (Array.isArray(json.data)) setNotifications(json.data)
      if (typeof json.unreadCount === 'number') setUnreadCount(json.unreadCount)
    } catch {
      // Sem rede: o número fica como está até a próxima atualização.
    }
  }, [])

  useEffect(() => {
    const id = setInterval(() => {
      if (!open) fetchNotifications()
    }, POLL_INTERVAL_MS)
    return () => clearInterval(id)
  }, [open, fetchNotifications])

  useEffect(() => {
    if (open) fetchNotifications()
  }, [open, fetchNotifications])

  useEffect(() => {
    if (!open) return
    function handleClickOutside(e: MouseEvent) {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) setOpen(false)
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setOpen(false)
        buttonRef.current?.focus()
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    document.addEventListener('keydown', handleKey)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('keydown', handleKey)
    }
  }, [open])

  async function handleRead(id: string) {
    const readAt = new Date().toISOString()
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read_at: readAt } : n)))
    setUnreadCount((c) => Math.max(0, c - 1))
    const result = (await markNotificationRead(id).catch(() => null)) ?? { error: 'falha' }
    if (result.error) {
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read_at: null } : n)))
      setUnreadCount((c) => c + 1)
      toast.error('Não foi possível marcar a notificação como lida.')
    }
  }

  async function handleMarkAllRead() {
    const previousList = notifications
    const previousCount = unreadCount
    const readAt = new Date().toISOString()
    setMarkingAll(true)
    setNotifications((prev) => prev.map((n) => ({ ...n, read_at: n.read_at ?? readAt })))
    setUnreadCount(0)
    const result = (await markAllNotificationsRead().catch(() => null)) ?? { error: 'falha' }
    setMarkingAll(false)
    if (result.error) {
      setNotifications(previousList)
      setUnreadCount(previousCount)
      toast.error('Não foi possível marcar as notificações como lidas.')
    }
  }

  const hasUnread = unreadCount > 0
  const isSidebar = variant === 'sidebar'
  const buttonLabel = hasUnread
    ? `Notificações: ${unreadCount} não lida${unreadCount !== 1 ? 's' : ''}`
    : 'Notificações'
  const focusRing = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-light/60'

  return (
    <div className={cn('relative', isSidebar && !collapsed && 'w-full')} ref={panelRef}>
      {!isSidebar && (
        <button
          ref={buttonRef}
          type="button"
          onClick={() => setOpen((v) => !v)}
          className={cn(
            'relative flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl text-slate transition-all duration-200 hover:text-geyser',
            focusRing,
            open && 'text-geyser'
          )}
          style={{
            background: open ? 'rgb(var(--pf-line)/0.08)' : 'rgb(var(--pf-surface))',
            border: `1px solid ${open ? 'rgb(var(--pf-line)/0.18)' : 'rgb(var(--pf-line)/0.10)'}`,
          }}
          aria-label={buttonLabel}
          aria-expanded={open}
          aria-haspopup="dialog"
        >
          <Bell className="h-[18px] w-[18px]" />
          {hasUnread && (
            <span
              className={cn(
                'absolute flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-0.5 text-[9px] font-bold text-white',
                // "99+" é largo: no canto do botão para não cobrir o sino.
                unreadCount > 9 ? '-right-1.5 -top-1.5 px-1' : 'right-1.5 top-1.5'
              )}
              style={{ boxShadow: '0 0 0 2px rgb(var(--pf-bunker))' }}
              aria-hidden
            >
              {badgeText(unreadCount)}
            </span>
          )}
        </button>
      )}

      {isSidebar && !collapsed && (
        <button
          ref={buttonRef}
          type="button"
          onClick={() => setOpen((v) => !v)}
          className={cn(
            'relative flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-slate transition-all duration-200 hover:bg-surface hover:text-geyser',
            focusRing,
            open && 'bg-surface text-geyser'
          )}
          aria-label={buttonLabel}
          aria-expanded={open}
          aria-haspopup="dialog"
        >
          <Bell className="h-[18px] w-[18px] flex-shrink-0" />
          <span className="flex-1 text-[13px] font-medium">Notificações</span>
          {hasUnread && (
            <span className="flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-primary px-1.5 text-[10px] font-bold text-white" aria-hidden>
              {badgeText(unreadCount)}
            </span>
          )}
        </button>
      )}

      {isSidebar && collapsed && (
        <button
          ref={buttonRef}
          type="button"
          onClick={() => setOpen((v) => !v)}
          title="Notificações"
          className={cn(
            'relative flex h-10 w-full items-center justify-center rounded-xl text-slate transition-all duration-200 hover:bg-surface hover:text-geyser',
            focusRing,
            open && 'bg-surface text-geyser'
          )}
          aria-label={buttonLabel}
          aria-expanded={open}
          aria-haspopup="dialog"
        >
          <Bell className="h-[18px] w-[18px]" />
          {hasUnread && (
            <span
              className="absolute right-1.5 top-1.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-primary px-0.5 text-[8px] font-bold text-white"
              style={{ boxShadow: '0 0 0 2px rgb(var(--pf-bunker))' }}
              aria-hidden
            >
              {badgeText(unreadCount)}
            </span>
          )}
        </button>
      )}

      {open && (
        <div
          role="dialog"
          aria-label="Notificações"
          className={cn(
            'absolute z-50 flex w-[min(360px,calc(100vw-24px))] flex-col rounded-2xl shadow-2xl',
            isSidebar ? 'bottom-full left-0 mb-2' : 'right-0 top-[calc(100%+8px)]'
          )}
          style={{
            background: 'rgb(var(--pf-bg-soft))',
            border: '1px solid rgb(var(--pf-line)/0.10)',
            maxHeight: 'min(520px, calc(100vh - 96px))',
          }}
        >
          <div
            className="flex items-center justify-between gap-2 px-4 py-3"
            style={{ borderBottom: '1px solid rgb(var(--pf-line)/0.08)' }}
          >
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold text-foreground">Notificações</span>
              {hasUnread && (
                <span className="whitespace-nowrap rounded-full bg-brand-light/15 px-1.5 py-0.5 text-[10px] font-bold text-brand-light">
                  {unreadCount} nova{unreadCount !== 1 ? 's' : ''}
                </span>
              )}
            </div>
            {hasUnread && (
              <button
                type="button"
                onClick={handleMarkAllRead}
                disabled={markingAll}
                className={cn(
                  'flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-ink/5 hover:text-foreground disabled:opacity-60',
                  focusRing
                )}
              >
                {markingAll ? <Loader2 className="h-3 w-3 animate-spin" /> : <CheckCheck className="h-3 w-3" />}
                Marcar todas como lidas
              </button>
            )}
          </div>

          <div className="flex-1 overflow-y-auto scrollbar-none">
            {notifications.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-4 py-12 text-center">
                <Bell className="mb-3 h-8 w-8 text-muted-foreground/40" aria-hidden />
                <p className="text-sm text-muted-foreground">Nenhuma notificação por aqui.</p>
              </div>
            ) : (
              <ul>
                {notifications.map((n) => {
                  const Icon = EVENT_ICONS[n.event_type] ?? AlertCircle
                  const color = EVENT_COLORS[n.event_type] ?? 'text-muted-foreground bg-muted/20'
                  const isUnread = !n.read_at

                  return (
                    <li key={n.id} style={{ borderBottom: '1px solid rgb(var(--pf-line)/0.05)' }}>
                      <Link
                        href={notificationHref(n)}
                        onClick={() => {
                          if (isUnread) void handleRead(n.id)
                          setOpen(false)
                        }}
                        className={cn(
                          'flex items-start gap-3 px-4 py-3 transition-colors hover:bg-ink/[0.04] focus-visible:bg-ink/[0.06] focus-visible:outline-none',
                          isUnread && 'bg-ink/[0.025]'
                        )}
                      >
                        <span className={cn('mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs', color)}>
                          <Icon className="h-3.5 w-3.5" aria-hidden />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-2">
                            <p className={cn(
                              'text-[12.5px] leading-snug',
                              isUnread ? 'font-semibold text-foreground' : 'font-medium text-muted-foreground'
                            )}>
                              {n.title}
                              {isUnread && <span className="sr-only"> (não lida)</span>}
                            </p>
                            <time dateTime={n.created_at} className="shrink-0 text-[10px] text-muted-foreground">
                              {fmt.relative(n.created_at)}
                            </time>
                          </div>
                          {n.body && (
                            <p className="mt-0.5 line-clamp-2 text-[11px] leading-relaxed text-muted-foreground">
                              {n.body}
                            </p>
                          )}
                        </div>
                        {isUnread && (
                          <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-canary" aria-hidden />
                        )}
                      </Link>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>

          <div
            className="flex items-center justify-center px-4 py-2.5"
            style={{ borderTop: '1px solid rgb(var(--pf-line)/0.08)' }}
          >
            <Link
              href="/settings/notifications"
              onClick={() => setOpen(false)}
              className={cn('flex items-center gap-1 rounded text-[11px] text-muted-foreground transition-colors hover:text-foreground', focusRing)}
            >
              Preferências de notificação
              <ChevronRight className="h-3 w-3" />
            </Link>
          </div>
        </div>
      )}
    </div>
  )
}
