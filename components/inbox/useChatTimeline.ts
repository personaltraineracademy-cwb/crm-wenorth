import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { createClient } from '@/lib/supabase/client'
import { getMessages, markConversationAsRead, type Message } from '@/lib/actions/inbox'
import { getDealActivities } from '@/lib/actions/playbook'
import { getDealHistory } from '@/lib/actions/history'
import type { DealActivity, DealHistory } from '@/types/supabase'

export type TimelineItemType = 'message' | 'activity' | 'note' | 'system'

export interface TimelineItem {
  id: string
  type: TimelineItemType
  timestamp: string
  data: Message | DealActivity | DealHistory
}

interface UseChatTimelineProps {
  workspaceId: string
  conversationId?: string | null
  dealId?: string | null
  /** Chamado depois que o servidor marcou a conversa como lida (para atualizar contadores). */
  onMarkedRead?: () => void
}

const REFRESH_MS = 5000

function messageTime(m: Message) {
  return m.provider_timestamp || m.created_at
}

function compareMessages(a: Message, b: Message) {
  const diff = new Date(messageTime(a)).getTime() - new Date(messageTime(b)).getTime()
  return diff !== 0 ? diff : a.id.localeCompare(b.id)
}

function sameMessage(a: Message, b: Message) {
  return (
    a.status === b.status &&
    a.content === b.content &&
    a.media_url === b.media_url &&
    a.provider_timestamp === b.provider_timestamp
  )
}

/** Junta mensagens novas às já carregadas, sem duplicar e sem recriar a lista quando nada mudou. */
function mergeMessages(prev: Message[], incoming: Message[]): Message[] {
  if (incoming.length === 0) return prev
  const byId = new Map(prev.map((m) => [m.id, m]))
  let changed = false
  for (const message of incoming) {
    const current = byId.get(message.id)
    if (!current || !sameMessage(current, message)) {
      byId.set(message.id, message)
      changed = true
    }
  }
  if (!changed) return prev
  return Array.from(byId.values()).sort(compareMessages)
}

function latestInbound(messages: Message[], current: string | null): string | null {
  let latest = current
  for (const m of messages) {
    if (m.direction !== 'inbound') continue
    const at = messageTime(m)
    if (!latest || new Date(at).getTime() > new Date(latest).getTime()) latest = at
  }
  return latest
}

function sameIds<T extends { id: string; completed_at?: string | null }>(a: T[], b: T[]) {
  return a.length === b.length && a.every((item, i) => item.id === b[i]?.id && item.completed_at === b[i]?.completed_at)
}

function isPageVisible() {
  return typeof document !== 'undefined' && document.visibilityState === 'visible'
}

export function useChatTimeline({ workspaceId, conversationId, dealId, onMarkedRead }: UseChatTimelineProps) {
  const [messages, setMessages] = useState<Message[]>([])
  const [activities, setActivities] = useState<DealActivity[]>([])
  const [history, setHistory] = useState<DealHistory[]>([])
  const [loading, setLoading] = useState(true)
  const [hasMore, setHasMore] = useState(false)
  const [loadingOlder, setLoadingOlder] = useState(false)
  const [lastInboundAt, setLastInboundAt] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  // Respostas atrasadas de outra conversa são descartadas.
  const conversationRef = useRef(conversationId)
  const messagesRef = useRef<Message[]>([])
  // Chegou mensagem com a aba oculta: marcar como lida quando o usuário voltar.
  const pendingReadRef = useRef(false)

  useEffect(() => {
    messagesRef.current = messages
  }, [messages])

  const onMarkedReadRef = useRef(onMarkedRead)
  useEffect(() => {
    onMarkedReadRef.current = onMarkedRead
  }, [onMarkedRead])

  const markRead = useCallback((id: string) => {
    markConversationAsRead(id)
      .then((res) => {
        if (!res.error) onMarkedReadRef.current?.()
      })
      .catch(() => {})
  }, [])

  const loadDeal = useCallback(async () => {
    if (!dealId) {
      setActivities([])
      setHistory([])
      return
    }
    try {
      const [acts, hist] = await Promise.all([getDealActivities(dealId), getDealHistory(dealId)])
      const nextActs = (acts || []) as DealActivity[]
      const nextHist = (hist || []) as DealHistory[]
      setActivities((prev) => (sameIds(prev, nextActs) ? prev : nextActs))
      setHistory((prev) => (sameIds(prev, nextHist) ? prev : nextHist))
    } catch {
      console.warn('[Inbox] Falha ao carregar tarefas e notas do negócio')
    }
  }, [dealId])

  /** Busca a página mais recente e junta ao que já está na tela. */
  const loadLatest = useCallback(async () => {
    const requested = conversationId
    if (!requested) return
    const res = await getMessages(requested)
    if (conversationRef.current !== requested) return
    if (res.error) {
      setError(res.error)
      return
    }
    setError(null)
    setMessages((prev) => mergeMessages(prev, res.data))
    setLastInboundAt((prev) => latestInbound(res.data, res.lastInboundAt ?? prev))
  }, [conversationId])

  // Abrir a conversa: carrega do zero e marca como lida (só se a aba estiver visível).
  useEffect(() => {
    conversationRef.current = conversationId
    setMessages([])
    setHasMore(false)
    setLastInboundAt(null)
    setError(null)
    pendingReadRef.current = false

    if (!workspaceId || !conversationId) {
      setLoading(false)
      return
    }

    let cancelled = false
    setLoading(true)
    if (isPageVisible()) markRead(conversationId)
    else pendingReadRef.current = true

    getMessages(conversationId)
      .then((res) => {
        if (cancelled || conversationRef.current !== conversationId) return
        if (res.error) {
          setError(res.error)
          return
        }
        setMessages(res.data)
        setHasMore(Boolean(res.hasMore))
        setLastInboundAt(latestInbound(res.data, res.lastInboundAt ?? null))
      })
      .catch(() => {
        if (!cancelled) setError('Não foi possível carregar as mensagens.')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [workspaceId, conversationId, markRead])

  useEffect(() => {
    void loadDeal()
  }, [loadDeal])

  /** Carrega a página anterior (mensagens mais antigas). */
  const loadOlder = useCallback(async () => {
    const requested = conversationId
    const oldest = messagesRef.current[0]
    if (!requested || !oldest || loadingOlder) return
    setLoadingOlder(true)
    try {
      const res = await getMessages(requested, { before: { at: messageTime(oldest), id: oldest.id } })
      if (conversationRef.current !== requested) return
      if (res.error) {
        setError(res.error)
        return
      }
      setMessages((prev) => mergeMessages(prev, res.data))
      setHasMore(Boolean(res.hasMore))
    } finally {
      setLoadingOlder(false)
    }
  }, [conversationId, loadingOlder])

  const reloadTimeline = useCallback(async () => {
    await Promise.all([loadLatest(), loadDeal()])
  }, [loadLatest, loadDeal])

  // Tempo real
  useEffect(() => {
    if (!workspaceId || (!conversationId && !dealId)) return
    const supabase = createClient()
    const channel = supabase.channel(`timeline-${conversationId ?? 'none'}-${dealId ?? 'none'}`)

    if (conversationId) {
      channel.on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'messages', filter: `conversation_id=eq.${conversationId}` },
        (payload) => {
          if (conversationRef.current !== conversationId) return
          if (payload.eventType === 'DELETE') {
            const deleted = payload.old as Partial<Message>
            if (deleted.id) setMessages((prev) => prev.filter((m) => m.id !== deleted.id))
            return
          }
          const incoming = payload.new as Message
          if (!incoming?.id) return
          setMessages((prev) => mergeMessages(prev, [incoming]))
          if (incoming.direction === 'inbound') {
            setLastInboundAt((prev) => latestInbound([incoming], prev))
            if (isPageVisible()) markRead(conversationId)
            else pendingReadRef.current = true
          }
        }
      )
    }

    if (dealId) {
      const reloadDeal = () => void loadDeal()
      channel.on('postgres_changes', { event: '*', schema: 'public', table: 'deal_activities', filter: `deal_id=eq.${dealId}` }, reloadDeal)
      channel.on('postgres_changes', { event: '*', schema: 'public', table: 'deal_history', filter: `deal_id=eq.${dealId}` }, reloadDeal)
    }

    channel.subscribe((status) => {
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') void reloadTimeline()
    })

    return () => {
      supabase.removeChannel(channel)
    }
  }, [workspaceId, conversationId, dealId, loadDeal, reloadTimeline, markRead])

  // Reserva para quando o tempo real falha: atualiza só a página mais recente, com a aba visível.
  useEffect(() => {
    if (!workspaceId || !conversationId) return
    let stopped = false

    // Uma atualização por vez: com rede ou servidor lentos, o intervalo não pode
    // empilhar chamadas (as ações do servidor rodam em fila e travariam o resto,
    // como "Carregar mensagens anteriores" e o envio).
    let inFlight = false
    const refreshIfVisible = () => {
      if (stopped || inFlight || !isPageVisible()) return
      if (pendingReadRef.current) {
        pendingReadRef.current = false
        markRead(conversationId)
      }
      inFlight = true
      loadLatest()
        .catch(() => {})
        .finally(() => {
          inFlight = false
        })
    }

    const interval = window.setInterval(refreshIfVisible, REFRESH_MS)
    window.addEventListener('focus', refreshIfVisible)
    document.addEventListener('visibilitychange', refreshIfVisible)
    return () => {
      stopped = true
      window.clearInterval(interval)
      window.removeEventListener('focus', refreshIfVisible)
      document.removeEventListener('visibilitychange', refreshIfVisible)
    }
  }, [workspaceId, conversationId, loadLatest, markRead])

  const items = useMemo(() => {
    const timeline: TimelineItem[] = [
      ...messages.map((m) => ({ id: m.id, type: 'message' as const, timestamp: messageTime(m), data: m })),
      ...activities.map((a) => ({ id: a.id, type: 'activity' as const, timestamp: a.created_at, data: a })),
      ...history.map((h) => ({
        id: h.id,
        type: (h.event_type === 'note_added' ? 'note' : 'system') as TimelineItemType,
        timestamp: h.created_at,
        data: h,
      })),
    ]
    // Com mensagens antigas ainda não carregadas, notas e tarefas anteriores à
    // mensagem mais antiga ficam de fora até o usuário carregar mais.
    const oldest = hasMore && messages[0] ? new Date(messageTime(messages[0])).getTime() : null
    return timeline
      .filter((item) => item.type === 'message' || oldest === null || new Date(item.timestamp).getTime() >= oldest)
      .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime())
  }, [messages, activities, history, hasMore])

  const lastMessage = messages.length > 0 ? messages[messages.length - 1] : null

  return {
    items,
    loading,
    error,
    hasMore,
    loadingOlder,
    loadOlder,
    lastInboundAt,
    lastMessageId: lastMessage?.id ?? null,
    lastMessageDirection: lastMessage?.direction ?? null,
    reloadTimeline,
  }
}
