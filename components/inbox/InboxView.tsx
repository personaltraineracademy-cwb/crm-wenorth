'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2, MessageSquare, X } from 'lucide-react'
import { ConversationList } from './ConversationList'
import { SmartChatTimeline } from './SmartChatTimeline'
import { LeadLinker } from './LeadLinker'
import { ResizableDivider } from './ResizableDivider'
import { createClient } from '@/lib/supabase/client'
import type { Conversation } from '@/lib/actions/inbox'
import {
  getConversations,
  getUnreadConversationsCount,
  markConversationAsRead,
  sendMessage,
  startLeadConversation,
} from '@/lib/actions/inbox'
import { addHistoryNote } from '@/lib/actions/history'
import { createDealActivity } from '@/lib/actions/playbook'
import { Button } from '@/components/ui/button'
import { toast } from 'sonner'
import { cn } from '@/lib/utils/cn'

interface InboxViewProps {
  initialConversations: Conversation[]
  workspaceId: string
  initialLeadId?: string
  /** Há mais conversas além da primeira página. */
  initialHasMore?: boolean
  /** Total de mensagens não lidas (servidor). */
  initialUnreadTotal?: number
  /** Deep-link: conversa mais recente do lead (já filtrada pelo que o usuário pode ver). */
  initialActiveId?: string | null
  /** Há WhatsApp conectado para iniciar conversa com o lead do deep-link. */
  canStartWhatsApp?: boolean
  /** O lead do deep-link não existe ou o usuário não tem acesso a ele. */
  initialLeadMissing?: boolean
}

// Larguras dos painéis redimensionáveis (px). Persistidas em localStorage.
const LIST_MIN = 260
const LIST_MAX = 520
const LIST_DEFAULT = 330
const CRM_MIN = 280
const CRM_MAX = 560
const CRM_DEFAULT = 340
const KEY_LIST = 'pf_inbox_list_w'
const KEY_CRM = 'pf_inbox_crm_w'
const REFRESH_MS = 10_000

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

function compareConversations(a: Conversation, b: Conversation) {
  const diff = new Date(b.last_message_at).getTime() - new Date(a.last_message_at).getTime()
  return diff !== 0 ? diff : b.id.localeCompare(a.id)
}

/** Junta conversas novas às carregadas (sem perder as páginas já abertas). */
function mergeConversations(prev: Conversation[], incoming: Conversation[]) {
  const byId = new Map(prev.map((c) => [c.id, c]))
  for (const conversation of incoming) byId.set(conversation.id, conversation)
  return Array.from(byId.values()).sort(compareConversations)
}

/** Texto sem acento e em minúsculas, para a busca achar "José" digitando "jose". */
function foldText(value: string) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}

function readStoredWidth(key: string): number {
  try {
    return Number(localStorage.getItem(key)) || 0
  } catch {
    return 0
  }
}

function storeWidth(key: string, value: number) {
  try {
    localStorage.setItem(key, String(value))
  } catch {
    // Sem armazenamento local: a largura só não é lembrada.
  }
}

function useMediaQuery(query: string) {
  const [matches, setMatches] = useState(false)
  useEffect(() => {
    const media = window.matchMedia(query)
    const update = () => setMatches(media.matches)
    update()
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [query])
  return matches
}

function isPageVisible() {
  return document.visibilityState === 'visible'
}

/** Próxima hora cheia: um instante real (sem montar data em UTC), ajustável depois na tarefa. */
function nextFullHourIso() {
  const date = new Date()
  date.setMinutes(0, 0, 0)
  date.setHours(date.getHours() + 1)
  return date.toISOString()
}

export function InboxView({
  initialConversations,
  workspaceId,
  initialLeadId,
  initialHasMore = false,
  initialUnreadTotal,
  initialActiveId = null,
  canStartWhatsApp = false,
  initialLeadMissing = false,
}: InboxViewProps) {
  const [conversations, setConversations] = useState<Conversation[]>(() =>
    [...initialConversations].sort(compareConversations)
  )
  const [hasMore, setHasMore] = useState(initialHasMore)
  const [loadingMore, setLoadingMore] = useState(false)
  const [unreadTotal, setUnreadTotal] = useState<number | undefined>(initialUnreadTotal)
  // Abrir a caixa NÃO abre conversa nenhuma (só abrir uma conversa marca como lida).
  // Deep-link (?leadId=...): abre a conversa do lead, se houver.
  const [activeId, setActiveId] = useState<string | null>(initialActiveId)
  // Deep-link para lead sem conversa: mostra o estado "sem conversa" no lugar do chat.
  const [pendingLeadId, setPendingLeadId] = useState<string | null>(
    initialLeadId && !initialActiveId ? initialLeadId : null
  )
  const [startingConversation, setStartingConversation] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState<Conversation[]>([])
  const [searching, setSearching] = useState(false)
  const [openedFromSearch, setOpenedFromSearch] = useState<Conversation | null>(null)
  const [crmOpen, setCrmOpen] = useState(false)
  const isMobile = useMediaQuery('(max-width: 767px)')
  const isCompact = useMediaQuery('(max-width: 1023px)')

  const [listWidth, setListWidth] = useState(LIST_DEFAULT)
  const [crmWidth, setCrmWidth] = useState(CRM_DEFAULT)
  const activeIdRef = useRef(activeId)
  const listWidthRef = useRef(listWidth)
  const crmWidthRef = useRef(crmWidth)
  const dragStart = useRef(0)

  const searchResultsRef = useRef<Conversation[]>([])

  useEffect(() => {
    activeIdRef.current = activeId
  }, [activeId])

  useEffect(() => {
    searchResultsRef.current = searchResults
  }, [searchResults])

  // O contador do menu lateral vem do layout (servidor): quando o total muda aqui,
  // pede um redesenho para ele acompanhar (sem isso ficava parado até trocar de tela).
  const router = useRouter()
  const renderedUnreadRef = useRef(initialUnreadTotal)
  useEffect(() => {
    if (unreadTotal === undefined || unreadTotal === renderedUnreadRef.current) return
    renderedUnreadRef.current = unreadTotal
    router.refresh()
  }, [unreadTotal, router])

  useEffect(() => {
    if (!initialLeadMissing) return
    // Adiado: o Toaster do layout só passa a ouvir depois dos efeitos desta página.
    const timer = window.setTimeout(() => {
      toast.error('Lead não encontrado ou você não tem acesso a ele.', { id: 'inbox-lead-missing' })
    }, 0)
    return () => window.clearTimeout(timer)
  }, [initialLeadMissing])


  // Carrega larguras salvas após montar (evita diferença na hidratação).
  useEffect(() => {
    const storedList = readStoredWidth(KEY_LIST)
    const storedCrm = readStoredWidth(KEY_CRM)
    if (storedList) {
      const c = clamp(storedList, LIST_MIN, LIST_MAX)
      listWidthRef.current = c
      setListWidth(c)
    }
    if (storedCrm) {
      const c = clamp(storedCrm, CRM_MIN, CRM_MAX)
      crmWidthRef.current = c
      setCrmWidth(c)
    }
  }, [])

  function applyListWidth(w: number) {
    const c = clamp(w, LIST_MIN, LIST_MAX)
    listWidthRef.current = c
    setListWidth(c)
  }
  function applyCrmWidth(w: number) {
    const c = clamp(w, CRM_MIN, CRM_MAX)
    crmWidthRef.current = c
    setCrmWidth(c)
  }

  const query = foldText(searchQuery.trim())
  // Busca: as carregadas (resposta imediata) + o que o servidor achou em todas as conversas.
  const searchPool = query ? mergeConversations(conversations, searchResults) : conversations
  const filteredConversations = query
    ? searchPool.filter((c) =>
        [c.contact_name, c.contact_handle, c.provider_thread_id].some((v) => v && foldText(v).includes(query))
      )
    : conversations
  // A conversa aberta continua aberta mesmo que a busca a esconda da lista.
  const activeConversation =
    conversations.find((c) => c.id === activeId) ??
    searchResults.find((c) => c.id === activeId) ??
    (openedFromSearch?.id === activeId ? openedFromSearch : null)

  useEffect(() => {
    const term = searchQuery.trim()
    if (!term) {
      setSearchResults([])
      setSearching(false)
      return
    }
    let cancelled = false
    setSearching(true)
    const timer = window.setTimeout(async () => {
      try {
        const { data, error } = await getConversations({ search: term, limit: 100 })
        if (cancelled) return
        if (error) toast.error(error)
        setSearchResults(error ? [] : data)
      } finally {
        if (!cancelled) setSearching(false)
      }
    }, 300)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [searchQuery])

  const selectConversation = useCallback((id: string) => {
    setActiveId(id)
    setPendingLeadId(null)
    setCrmOpen(false)
    // Mostra como lida na hora; o servidor marca quando a conversa carrega.
    setConversations((prev) => prev.map((c) => (c.id === id && c.unread_count > 0 ? { ...c, unread_count: 0 } : c)))
    // Conversa achada só pela busca (ainda não carregada na lista): continua aberta ao limpar a busca.
    const found = searchResultsRef.current.find((c) => c.id === id)
    setOpenedFromSearch(found ? { ...found, unread_count: 0 } : null)
    setSearchResults((prev) => prev.map((c) => (c.id === id && c.unread_count > 0 ? { ...c, unread_count: 0 } : c)))
  }, [])

  const refreshUnreadTotal = useCallback(async () => {
    try {
      setUnreadTotal(await getUnreadConversationsCount())
    } catch {
      // Mantém o último total.
    }
  }, [])

  /** Atualiza a primeira página e junta ao que já está carregado. */
  const refreshConversations = useCallback(async () => {
    const { data, error } = await getConversations()
    if (error) {
      console.warn('[Inbox] Falha ao atualizar as conversas')
      return
    }
    const activeConversationId = activeIdRef.current
    const active = activeConversationId ? data.find((c) => c.id === activeConversationId) : null
    if (active && active.unread_count > 0 && isPageVisible()) {
      markConversationAsRead(active.id).catch(() => {})
    }
    setConversations((prev) =>
      mergeConversations(
        prev,
        data.map((c) => (c.id === activeConversationId && isPageVisible() ? { ...c, unread_count: 0 } : c))
      )
    )
    void refreshUnreadTotal()
  }, [refreshUnreadTotal])

  const loadMoreConversations = useCallback(async () => {
    const oldest = conversations[conversations.length - 1]
    if (!oldest || loadingMore) return
    setLoadingMore(true)
    try {
      const { data, error, hasMore: more } = await getConversations({
        before: { at: oldest.last_message_at, id: oldest.id },
      })
      if (error) {
        toast.error(error)
        return
      }
      setConversations((prev) => mergeConversations(prev, data))
      setHasMore(Boolean(more))
    } finally {
      setLoadingMore(false)
    }
  }, [conversations, loadingMore])

  // Tempo real da lista de conversas
  useEffect(() => {
    const supabase = createClient()

    const channel = supabase
      .channel('inbox-realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'conversations', filter: `workspace_id=eq.${workspaceId}` },
        (payload) => {
          if (payload.eventType === 'DELETE') {
            const deleted = payload.old as Partial<Conversation>
            if (!deleted.id) return
            setConversations((prev) => prev.filter((c) => c.id !== deleted.id))
            if (activeIdRef.current === deleted.id) setActiveId(null)
            return
          }

          const updated = payload.new as Conversation | null
          if (!updated?.id) return
          const isActive = activeIdRef.current === updated.id
          const visible = isPageVisible()
          const next = isActive && visible && updated.unread_count > 0 ? { ...updated, unread_count: 0 } : updated

          setConversations((prev) => mergeConversations(prev, [next]))
          if (isActive && visible && updated.unread_count > 0) {
            markConversationAsRead(updated.id).catch(() => {})
          }
          void refreshUnreadTotal()
        }
      )
      .subscribe((status) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') void refreshConversations()
      })

    return () => {
      supabase.removeChannel(channel)
    }
  }, [workspaceId, refreshConversations, refreshUnreadTotal])

  // Reserva para quando o tempo real falha.
  useEffect(() => {
    let stopped = false
    // Uma atualização por vez (ver useChatTimeline): o intervalo não empilha chamadas.
    let inFlight = false
    const refreshIfVisible = () => {
      if (stopped || inFlight || !isPageVisible()) return
      inFlight = true
      refreshConversations()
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
  }, [refreshConversations])

  // Os envios lançam erro para a linha do tempo devolver o texto à caixa (sem mensagem fantasma).
  const handleSendMessage = async (content: string) => {
    if (!activeId) return
    const result = await sendMessage(activeId, content)
    if (result.error) {
      toast.error(result.error)
      throw new Error(result.error)
    }
    if (result.warning) toast.warning(result.warning)
  }

  const handleSendAttachment = async (file: File, caption: string) => {
    if (!activeId) return

    const formData = new FormData()
    formData.append('file', file)
    if (caption) formData.append('caption', caption)

    let response: Response
    try {
      response = await fetch(`/api/conversations/${activeId}/media`, { body: formData, method: 'POST' })
    } catch {
      const message = 'Sem conexão. Confira a internet e tente de novo.'
      toast.error(message)
      throw new Error(message)
    }

    const detail = (await response.json().catch(() => null)) as { error?: string; warning?: string } | null
    if (!response.ok) {
      const message =
        response.status === 401
          ? 'Sua sessão expirou. Entre novamente.'
          : detail?.error ?? 'Não foi possível enviar o anexo. Tente de novo.'
      toast.error(message)
      throw new Error(message)
    }
    if (detail?.warning) toast.warning(detail.warning)
  }

  const handleCreateNote = async (content: string) => {
    const dealId = activeConversation?.deal_id
    if (!dealId) {
      toast.error('Vincule a conversa a um negócio para criar notas.')
      return
    }
    const res = await addHistoryNote(dealId, content)
    if (res.error) {
      toast.error(res.error)
      throw new Error(res.error)
    }
    toast.success('Nota interna adicionada')
  }

  const handleCreateTask = async (title: string) => {
    const dealId = activeConversation?.deal_id
    if (!dealId) {
      toast.error('Vincule a conversa a um negócio para criar tarefas.')
      return
    }
    const dueAt = nextFullHourIso()
    const res = await createDealActivity({
      deal_id: dealId,
      title,
      activity_type: 'task',
      day_offset: 0,
      due_date: dueAt,
      scheduled_start_at: dueAt,
      is_custom: true,
      priority: 'normal',
    })
    if (res.error) {
      toast.error(res.error)
      throw new Error(res.error)
    }
    toast.success('Tarefa criada para a próxima hora cheia')
  }

  const handleStartLeadConversation = async () => {
    if (!pendingLeadId || startingConversation) return
    setStartingConversation(true)
    try {
      const res = await startLeadConversation(pendingLeadId)
      if (res.error || !res.conversationId) {
        toast.error(res.error ?? 'Não foi possível iniciar a conversa.')
        return
      }
      const { data } = await getConversations()
      setConversations((prev) => mergeConversations(prev, data))
      setActiveId(res.conversationId)
      setPendingLeadId(null)
      toast.success('Conversa iniciada. Fora da janela de 24h, envie um modelo aprovado.')
    } finally {
      setStartingConversation(false)
    }
  }

  const showPendingLead = Boolean(pendingLeadId) && !activeConversation
  const showList = !isMobile || (!activeConversation && !showPendingLead)
  const showCrmInline = Boolean(activeConversation) && !isCompact

  const leadLinker = activeConversation ? (
    <LeadLinker
      conversation={activeConversation}
      onLinked={(leadId, dealId) => {
        setConversations((prev) =>
          prev.map((c) =>
            c.id === activeConversation.id ? { ...c, lead_id: leadId, deal_id: dealId ?? c.deal_id } : c
          )
        )
      }}
    />
  ) : null

  return (
    <div className="relative flex h-full w-full min-w-0 bg-[rgb(var(--pf-bunker))] text-geyser">
      {showList && (
        <>
          <ConversationList
            conversations={filteredConversations}
            activeConversationId={activeId}
            onSelect={selectConversation}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            width={listWidth}
            fullWidth={isMobile}
            unreadTotal={unreadTotal}
            hasMore={searchQuery.trim() ? false : hasMore}
            searching={searching}
            loadingMore={loadingMore}
            onLoadMore={() => void loadMoreConversations()}
          />
          {!isMobile && (
            <ResizableDivider
              ariaLabel="Redimensionar lista de conversas"
              onResizeStart={() => {
                dragStart.current = listWidthRef.current
              }}
              onResize={(dx) => applyListWidth(dragStart.current + dx)}
              onResizeEnd={() => storeWidth(KEY_LIST, listWidthRef.current)}
            />
          )}
        </>
      )}

      {activeConversation ? (
        <div className="flex-1 flex min-w-0 overflow-hidden">
          <SmartChatTimeline
            workspaceId={workspaceId}
            conversation={activeConversation}
            leadId={activeConversation.lead_id}
            dealId={activeConversation.deal_id}
            onSendMessage={handleSendMessage}
            onSendAttachment={handleSendAttachment}
            onCreateNote={handleCreateNote}
            onCreateTask={handleCreateTask}
            onBack={isMobile ? () => setActiveId(null) : undefined}
            onShowCrm={isCompact ? () => setCrmOpen(true) : undefined}
            onMarkedRead={refreshUnreadTotal}
          />

          {showCrmInline && (
            <>
              <ResizableDivider
                ariaLabel="Redimensionar painel do CRM"
                onResizeStart={() => {
                  dragStart.current = crmWidthRef.current
                }}
                onResize={(dx) => applyCrmWidth(dragStart.current - dx)}
                onResizeEnd={() => storeWidth(KEY_CRM, crmWidthRef.current)}
              />
              <div className="flex-shrink-0" style={{ width: `${crmWidth}px` }}>
                {leadLinker}
              </div>
            </>
          )}
        </div>
      ) : showPendingLead ? (
        <div className="flex-1 flex items-center justify-center p-6 text-slate bg-[rgb(var(--pf-bunker))]">
          <div className="text-center max-w-sm">
            <div className="w-16 h-16 bg-ink/[0.02] border border-ink/5 rounded-full flex items-center justify-center mx-auto mb-5">
              <MessageSquare className="h-7 w-7 text-slate" />
            </div>
            <h3 className="text-lg font-medium text-geyser mb-2">Este lead ainda não tem conversa</h3>
            <p className="text-sm leading-relaxed">
              {canStartWhatsApp
                ? 'Inicie uma conversa pelo WhatsApp com o telefone do cadastro do lead.'
                : 'Nenhum WhatsApp está conectado. Um administrador pode conectar em Configurações → Canais.'}
            </p>
            <div className="mt-5 flex flex-col items-center gap-2">
              {canStartWhatsApp && (
                <Button onClick={() => void handleStartLeadConversation()} disabled={startingConversation}>
                  {startingConversation ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <MessageSquare className="mr-2 h-4 w-4" />}
                  Iniciar conversa no WhatsApp
                </Button>
              )}
              <Button variant="ghost" size="sm" onClick={() => setPendingLeadId(null)} className="text-slate">
                Ver todas as conversas
              </Button>
            </div>
          </div>
        </div>
      ) : (
        !isMobile && (
          <div className="flex-1 flex items-center justify-center p-6 text-slate bg-[rgb(var(--pf-bunker))]">
            <div className="text-center max-w-sm">
              <div className="w-20 h-20 bg-ink/[0.02] border border-ink/5 rounded-full flex items-center justify-center mx-auto mb-6">
                <svg className="w-10 h-10 text-slate" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
                </svg>
              </div>
              <h3 className="text-lg font-medium text-geyser mb-2">Sua caixa de entrada</h3>
              <p className="text-sm leading-relaxed">
                Selecione uma conversa ao lado para ver as mensagens e responder aos seus clientes.
              </p>
            </div>
          </div>
        )
      )}

      {/* Telas menores: painel do CRM por cima do chat. */}
      {activeConversation && isCompact && crmOpen && (
        <div className="absolute inset-0 z-30 flex justify-end bg-black/60" onClick={() => setCrmOpen(false)}>
          <div
            role="dialog"
            aria-label="Lead e negócio da conversa"
            className={cn('relative h-full w-full max-w-[420px] bg-[rgb(var(--pf-bunker))] shadow-2xl')}
            onClick={(e) => e.stopPropagation()}
          >
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setCrmOpen(false)}
              aria-label="Fechar painel"
              className="absolute right-2 top-2 z-10 h-9 w-9 rounded-full text-geyser hover:text-heading"
            >
              <X className="h-5 w-5" />
            </Button>
            {leadLinker}
          </div>
        </div>
      )}
    </div>
  )
}
