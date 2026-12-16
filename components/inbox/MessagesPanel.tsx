'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { SmartChatTimeline } from './SmartChatTimeline'
import { createClient } from '@/lib/supabase/client'
import type { Conversation } from '@/lib/actions/inbox'
import { getConversationsByLead, sendMessage, startLeadConversation } from '@/lib/actions/inbox'
import { addHistoryNote } from '@/lib/actions/history'
import { createDealActivity } from '@/lib/actions/playbook'
import { Button } from '@/components/ui/button'
import { MessageSquare, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'

interface MessagesPanelProps {
  leadId: string
  workspaceId: string
  dealId?: string
}

export function MessagesPanel({ leadId, workspaceId, dealId }: MessagesPanelProps) {
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [starting, setStarting] = useState(false)

  const activeConversation = conversations.find(c => c.id === activeId)
  // O negócio vem da página (ficha do negócio) ou da própria conversa (página do lead).
  const contextDealId = dealId ?? activeConversation?.deal_id ?? undefined
  const activeIdRef = useRef(activeId)

  useEffect(() => {
    activeIdRef.current = activeId
  }, [activeId])

  const loadConversations = useCallback(async () => {
    setLoading(true)
    const { data, error } = await getConversationsByLead(leadId)
    if (error) toast.error(error)
    setConversations(data)
    // Aqui o usuário já abriu a aba de mensagens do lead: abre a conversa mais recente.
    if (data.length > 0 && !activeIdRef.current) setActiveId(data[0].id)
    setLoading(false)
  }, [leadId])

  useEffect(() => {
    loadConversations()
  }, [loadConversations])

  // Realtime subscriptions for conversations list
  useEffect(() => {
    if (!workspaceId) return
    const supabase = createClient()
    
    const channel = supabase.channel(`messages-panel-conv-${leadId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'conversations', filter: `lead_id=eq.${leadId}` },
        (payload) => {
          const incoming = payload.new as Conversation
          if ((payload.eventType === 'UPDATE' || payload.eventType === 'INSERT') && incoming?.id) {
            const updatedConv =
              activeIdRef.current === incoming.id && incoming.unread_count > 0 ? { ...incoming, unread_count: 0 } : incoming
            setConversations(prev => {
              const exists = prev.find(c => c.id === updatedConv.id)

              if (exists) {
                return prev.map(c => c.id === updatedConv.id ? updatedConv : c).sort((a, b) => new Date(b.last_message_at).getTime() - new Date(a.last_message_at).getTime())
              }
              
              if (prev.length === 0) {
                setActiveId(updatedConv.id)
              }
              return [updatedConv, ...prev].sort((a, b) => new Date(b.last_message_at).getTime() - new Date(a.last_message_at).getTime())
            })
          }
        }
      )
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [workspaceId, leadId])

  const handleStartConversation = async () => {
    setStarting(true)
    try {
      const res = await startLeadConversation(leadId, dealId)
      if (res.error) {
        toast.error(res.error)
        return
      }
      const { data } = await getConversationsByLead(leadId)
      setConversations(data)
      if (res.conversationId) setActiveId(res.conversationId)
      // A janela de 24h e os modelos só existem no WhatsApp oficial.
      const started = data.find((conversation) => conversation.id === res.conversationId)
      toast.success(
        started?.provider === 'whatsapp_cloud'
          ? 'Conversa iniciada. Envie a primeira mensagem (fora da janela de 24h, use um modelo aprovado).'
          : 'Conversa iniciada. Envie a primeira mensagem.'
      )
    } finally {
      setStarting(false)
    }
  }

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
    if (!contextDealId) {
      toast.error('Vincule a conversa a um negócio para criar notas.')
      return
    }
    const res = await addHistoryNote(contextDealId, content)
    if (res.error) {
      toast.error(res.error)
      throw new Error(res.error)
    }
    toast.success('Nota interna adicionada')
  }

  const handleCreateTask = async (title: string) => {
    if (!contextDealId) {
      toast.error('Vincule a conversa a um negócio para criar tarefas.')
      return
    }
    // Próxima hora cheia (instante real; antes era "hoje 09:00 UTC" e nascia atrasada).
    const due = new Date()
    due.setMinutes(0, 0, 0)
    due.setHours(due.getHours() + 1)
    const execIso = due.toISOString()
    const res = await createDealActivity({
      deal_id: contextDealId,
      title,
      activity_type: 'task',
      day_offset: 0,
      due_date: execIso,
      scheduled_start_at: execIso,
      is_custom: true,
      priority: 'normal',
    })
    if (res.error) {
      toast.error(res.error)
      throw new Error(res.error)
    }
    toast.success('Tarefa criada para a próxima hora cheia')
  }

  if (loading && conversations.length === 0) {
    return (
      <div className="flex h-full min-h-[400px] w-full items-center justify-center rounded-2xl border border-border/30 bg-card/30">
        <RefreshCw className="h-6 w-6 animate-spin text-muted-foreground/30" />
      </div>
    )
  }

  if (conversations.length === 0) {
    return (
      <div className="flex h-full min-h-[400px] w-full flex-col items-center justify-center gap-4 rounded-2xl border border-dashed border-border/30 bg-card/30 text-center">
        <div className="flex h-16 w-16 items-center justify-center rounded-full bg-muted/20 text-muted-foreground/60 shadow-inner">
          <MessageSquare className="h-8 w-8" />
        </div>
        <div>
          <h3 className="text-[15px] font-bold tracking-tight text-foreground">Nenhuma conversa vinculada</h3>
          <p className="mt-1 text-sm text-muted-foreground/70 max-w-sm">Este lead ainda não conversou pelo WhatsApp ou Instagram conectados à caixa de entrada.</p>
        </div>
        <Button
          onClick={handleStartConversation}
          disabled={starting}
          className="h-10 rounded-lg font-bold shadow-sm"
        >
          {starting ? (
            <RefreshCw className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <MessageSquare className="mr-2 h-4 w-4" />
          )}
          Iniciar conversa no WhatsApp
        </Button>
      </div>
    )
  }

  return (
    <div className="flex h-full min-h-[600px] w-full flex-col rounded-2xl border border-border/40 overflow-hidden shadow-sm bg-background">
      {conversations.length > 1 && (
        <div className="flex items-center gap-2 border-b border-border/40 bg-muted/10 px-4 py-3 overflow-x-auto scrollbar-none">
          {conversations.map(conv => (
            <Button
              key={conv.id}
              variant={activeId === conv.id ? 'default' : 'outline'}
              size="sm"
              onClick={() => setActiveId(conv.id)}
              className="whitespace-nowrap h-9 text-xs font-bold rounded-lg shadow-sm"
            >
              <MessageSquare className="mr-2 h-3.5 w-3.5 opacity-70" />
              {conv.provider === 'instagram' ? 'Instagram' : 'WhatsApp'}
              {conv.unread_count > 0 && (
                <span className="ml-2 rounded-full bg-red-500 px-1.5 py-0.5 text-[10px] text-white">
                  {conv.unread_count}
                </span>
              )}
            </Button>
          ))}
        </div>
      )}
      
      {activeConversation ? (
        <div className="flex-1 flex overflow-hidden">
          <SmartChatTimeline
            workspaceId={workspaceId}
            conversation={activeConversation}
            leadId={leadId}
            dealId={contextDealId}
            onSendMessage={handleSendMessage}
            onSendAttachment={handleSendAttachment}
            onCreateNote={handleCreateNote}
            onCreateTask={handleCreateTask}
          />
        </div>
      ) : (
        <div className="flex-1 flex items-center justify-center text-muted-foreground font-medium text-sm">
          Selecione uma conversa acima
        </div>
      )}
    </div>
  )
}
