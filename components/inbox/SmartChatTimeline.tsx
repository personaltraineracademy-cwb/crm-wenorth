'use client'

import React, { useState, useRef, useEffect, useLayoutEffect } from 'react'
import {
  ArrowLeft,
  ContactRound,
  FileText,
  Image as ImageIcon,
  Loader2,
  Paperclip,
  Send,
  StickyNote,
  CheckSquare,
  MessageSquare,
  Clock,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { MessageBubble } from './MessageBubble'
import { TemplatePicker } from './TemplatePicker'
import { useChatTimeline, type TimelineItem } from './useChatTimeline'
import type { Conversation, Message } from '@/lib/actions/inbox'
import type { DealActivity, DealHistory } from '@/types/supabase'
import { cn } from '@/lib/utils/cn'
import { isSessionWindowOpen as isWindowOpen } from '@/lib/channels/send'
import { useFormatters } from '@/components/providers/workspace-locale-provider'

interface SmartChatTimelineProps {
  workspaceId: string
  conversation: Conversation | null
  leadId?: string | null
  dealId?: string | null
  onSendMessage?: (content: string) => Promise<void>
  onSendAttachment?: (file: File, caption: string) => Promise<void>
  onCreateNote?: (content: string) => Promise<void>
  onCreateTask?: (title: string) => Promise<void>
  /** Celular: volta para a lista de conversas. */
  onBack?: () => void
  /** Telas menores: abre o painel do CRM (lead e negócio). */
  onShowCrm?: () => void
  /** O servidor marcou a conversa como lida. */
  onMarkedRead?: () => void
}

type InputMode = 'message' | 'note' | 'task'
const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024

export function SmartChatTimeline({ 
  workspaceId, 
  conversation, 
  leadId: _leadId, 
  dealId,
  onSendMessage,
  onSendAttachment,
  onCreateNote,
  onCreateTask,
  onBack,
  onShowCrm,
  onMarkedRead,
}: SmartChatTimelineProps) {
  const fmt = useFormatters()
  const {
    items,
    loading,
    error: timelineError,
    hasMore,
    loadingOlder,
    loadOlder,
    lastInboundAt,
    lastMessageId,
    lastMessageDirection,
    reloadTimeline,
  } = useChatTimeline({
    workspaceId,
    conversationId: conversation?.id,
    dealId,
    onMarkedRead,
  })

  const [content, setContent] = useState('')
  const [sending, setSending] = useState(false)
  const [attachment, setAttachment] = useState<File | null>(null)
  const [attachmentError, setAttachmentError] = useState<string | null>(null)
  const [attachmentPreviewUrl, setAttachmentPreviewUrl] = useState<string | null>(null)
  const [inputMode, setInputMode] = useState<InputMode>('message')
  const [templateOpen, setTemplateOpen] = useState(false)
  const hasDealContext = Boolean(dealId)

  // Janela de 24h (regra da Meta para o WhatsApp oficial): texto livre só é entregue
  // se o cliente escreveu nas últimas 24h. A última mensagem recebida vem do servidor
  // (vale mesmo quando ela não está entre as mensagens carregadas). O servidor confere de novo no envio.
  const isWhatsappCloud = conversation?.provider === 'whatsapp_cloud'
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(timer)
  }, [])
  const isSessionWindowOpen = isWindowOpen(lastInboundAt, now)
  const showTemplateBanner = isWhatsappCloud && !loading && !isSessionWindowOpen && Boolean(conversation)
  const blockFreeformMessage = showTemplateBanner && inputMode === 'message'
  
  const scrollRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const nearBottomRef = useRef(true)
  const lastSeenMessageRef = useRef<string | null>(null)
  const olderAnchorRef = useRef<{ height: number; top: number } | null>(null)

  const scrollToBottom = (smooth: boolean) => {
    const el = scrollRef.current
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' })
  }

  const handleScroll = () => {
    const el = scrollRef.current
    if (!el) return
    nearBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120
  }

  // Ao trocar de conversa, a próxima carga rola para o fim.
  useEffect(() => {
    lastSeenMessageRef.current = null
    nearBottomRef.current = true
  }, [conversation?.id])

  // Rascunho por conversa: o texto digitado (ou devolvido por um envio que falhou)
  // nunca passa para a conversa seguinte, onde poderia ser enviado ao contato errado.
  const draftsRef = useRef(new Map<string, string>())
  const contentRef = useRef(content)
  const currentConversationIdRef = useRef(conversation?.id ?? null)
  useEffect(() => {
    contentRef.current = content
  }, [content])
  useEffect(() => {
    const nextId = conversation?.id ?? null
    const previousId = currentConversationIdRef.current
    if (previousId === nextId) return
    if (previousId) draftsRef.current.set(previousId, contentRef.current)
    currentConversationIdRef.current = nextId
    const draft = nextId ? draftsRef.current.get(nextId) ?? '' : ''
    contentRef.current = draft
    setContent(draft)
    setAttachment(null)
    setAttachmentError(null)
    setInputMode('message')
    setTemplateOpen(false)
    requestAnimationFrame(() => {
      if (!textareaRef.current) return
      textareaRef.current.style.height = 'auto'
      if (draft) textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 120)}px`
    })
  }, [conversation?.id])

  // Rola só quando chega mensagem NOVA no fim e o usuário já está perto do fim
  // (ou foi ele quem enviou). Atualizações e mensagens antigas não mexem na rolagem.
  useLayoutEffect(() => {
    if (loading) return
    const anchor = olderAnchorRef.current
    const el = scrollRef.current
    if (anchor && el) {
      el.scrollTop = el.scrollHeight - anchor.height + anchor.top
      olderAnchorRef.current = null
      return
    }
    if (!lastMessageId || lastMessageId === lastSeenMessageRef.current) return
    const first = lastSeenMessageRef.current === null
    lastSeenMessageRef.current = lastMessageId
    if (first) scrollToBottom(false)
    else if (nearBottomRef.current || lastMessageDirection === 'outbound') scrollToBottom(true)
  }, [loading, lastMessageId, lastMessageDirection, items])

  const handleLoadOlder = async () => {
    const el = scrollRef.current
    olderAnchorRef.current = el ? { height: el.scrollHeight, top: el.scrollTop } : null
    await loadOlder()
  }

  useEffect(() => {
    if (!hasDealContext && inputMode !== 'message') {
      setInputMode('message')
    }

    if (inputMode !== 'message') {
      setAttachment(null)
      setAttachmentError(null)
    }
  }, [hasDealContext, inputMode])

  useEffect(() => {
    if (!attachment || !attachment.type.startsWith('image/')) {
      setAttachmentPreviewUrl(null)
      return
    }

    const objectUrl = URL.createObjectURL(attachment)
    setAttachmentPreviewUrl(objectUrl)

    return () => {
      URL.revokeObjectURL(objectUrl)
    }
  }, [attachment])

  const adjustTextareaHeight = () => {
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto'
      textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 120)}px`
    }
  }

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''

    if (!file) return

    if (file.size > MAX_ATTACHMENT_BYTES) {
      setAttachment(null)
      setAttachmentError('Envie arquivos de até 25 MB.')
      return
    }

    setAttachment(file)
    setAttachmentError(null)
  }

  const clearAttachment = () => {
    setAttachment(null)
    setAttachmentError(null)
  }

  const handleSend = async () => {
    if (sending) return
    if (blockFreeformMessage) {
      setTemplateOpen(true)
      return
    }
    if (inputMode === 'message' && !content.trim() && !attachment) return
    if (inputMode !== 'message' && !content.trim()) return
    if ((inputMode === 'note' || inputMode === 'task') && !hasDealContext) return
    
    const text = content.trim()
    const currentAttachment = inputMode === 'message' ? attachment : null
    const sendingConversationId = conversation?.id ?? null
    setContent('')
    setAttachment(null)
    if (textareaRef.current) textareaRef.current.style.height = 'auto'
    
    setSending(true)
    try {
      if (inputMode === 'message' && onSendMessage) {
        if (currentAttachment && onSendAttachment) {
          await onSendAttachment(currentAttachment, text)
        } else if (text) {
          await onSendMessage(text)
        }
      } else if (inputMode === 'note' && onCreateNote) {
        await onCreateNote(text)
        await reloadTimeline()
      } else if (inputMode === 'task' && onCreateTask) {
        await onCreateTask(text)
        await reloadTimeline()
      }
      if (inputMode === 'message') {
        nearBottomRef.current = true
        await reloadTimeline()
      }
    } catch {
      // O erro já foi mostrado por quem enviou. O texto volta para a caixa da MESMA
      // conversa para reenviar; se o usuário já trocou de conversa, vira o rascunho dela.
      if (currentConversationIdRef.current === sendingConversationId) {
        setContent(text)
        setAttachment(currentAttachment)
        requestAnimationFrame(adjustTextareaHeight)
      } else if (sendingConversationId) {
        draftsRef.current.set(sendingConversationId, text)
      }
    } finally {
      setSending(false)
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      void handleSend()
    }
  }

  // Helper to render timeline items
  const renderItem = (item: TimelineItem) => {
    if (item.type === 'message') {
      const msg = item.data as Message
      return <MessageBubble key={item.id} message={msg} provider={conversation?.provider} />
    }
    
    if (item.type === 'note') {
      const hist = item.data as DealHistory
      return (
        <div key={item.id} className="my-4 flex w-full justify-center px-4">
          <div className="w-full max-w-lg rounded-xl border border-amber-500/20 bg-amber-500/5 p-4 shadow-sm">
            <div className="mb-2 flex items-center gap-2 text-amber-500">
              <StickyNote className="h-4 w-4" />
              <span className="text-[11px] font-bold uppercase tracking-wider">Nota interna</span>
              <span className="ml-auto text-[10px] text-amber-500/60">
                {fmt.dateShort(hist.created_at)} {fmt.time(hist.created_at)}
              </span>
            </div>
            <p className="text-[13px] leading-relaxed text-amber-700 dark:text-amber-200/80">{hist.details}</p>
          </div>
        </div>
      )
    }

    if (item.type === 'activity') {
      const act = item.data as DealActivity
      const isDone = !!act.completed_at
      return (
        <div key={item.id} className="my-4 flex w-full justify-center px-4">
          <div className={cn(
            "w-full max-w-lg rounded-xl border p-4 shadow-sm",
            isDone ? "border-green-500/20 bg-green-500/5" : "border-blue-500/20 bg-blue-500/5"
          )}>
            <div className={cn("mb-2 flex items-center gap-2", isDone ? "text-green-500" : "text-blue-500")}>
              <CheckSquare className="h-4 w-4" />
              <span className="text-[11px] font-bold uppercase tracking-wider">
                {isDone ? 'Tarefa concluída' : 'Tarefa criada'}
              </span>
              <span className={cn("ml-auto text-[10px]", isDone ? "text-green-500/60" : "text-blue-500/60")}>
                {fmt.dateShort(act.created_at)} {fmt.time(act.created_at)}
              </span>
            </div>
            <p className={cn("text-[13px] font-medium", isDone ? "text-green-700 dark:text-green-200/80 line-through" : "text-blue-700 dark:text-blue-200/80")}>
              {act.title}
            </p>
          </div>
        </div>
      )
    }

    if (item.type === 'system') {
      const hist = item.data as DealHistory
      return (
        <div key={item.id} className="my-3 flex justify-center px-4">
          <div className="rounded-full border border-ink/5 bg-ink/[0.02] px-3 py-1 text-[11px] font-medium text-slate">
            {hist.details}
          </div>
        </div>
      )
    }
  }

  return (
    <div className="flex flex-col flex-1 min-w-0 h-full bg-[rgb(var(--pf-bunker))]">
      {/* Cabeçalho */}
      {conversation ? (
        <div className="flex-shrink-0 h-[70px] sm:h-[78px] border-b border-ink/5 flex items-center justify-between gap-2 px-3 sm:px-6 bg-[rgb(var(--pf-bunker))]">
          <div className="flex min-w-0 items-center gap-2.5 sm:gap-3.5">
            {onBack && (
              <Button
                variant="ghost"
                size="icon"
                onClick={onBack}
                aria-label="Voltar para as conversas"
                className="h-9 w-9 shrink-0 rounded-full text-geyser hover:text-heading md:hidden"
              >
                <ArrowLeft className="h-5 w-5" />
              </Button>
            )}
            <div className="w-10 h-10 sm:w-12 sm:h-12 shrink-0 rounded-full bg-surface-strong flex items-center justify-center overflow-hidden ring-1 ring-ink/10">
              {conversation.contact_avatar_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={conversation.contact_avatar_url} alt="" className="w-full h-full object-cover" />
              ) : (
                <span className="text-geyser font-bold text-lg">
                  {(conversation.contact_name || conversation.provider_thread_id).charAt(0).toUpperCase()}
                </span>
              )}
            </div>
            <div className="min-w-0">
              <h2 className="truncate font-bold text-heading text-[15px] sm:text-[16px] leading-snug">
                {conversation.contact_name || conversation.provider_thread_id}
              </h2>
              <p className="text-[12.5px] text-slate font-semibold flex items-center gap-1.5 mt-0.5">
                <span className="w-2 h-2 rounded-full bg-emerald-500" />
                {conversation.provider.includes('whatsapp') ? 'WhatsApp' : 'Instagram'}
              </p>
            </div>
          </div>
          {onShowCrm && (
            <Button
              variant="ghost"
              size="icon"
              onClick={onShowCrm}
              aria-label="Ver lead e negócio"
              title="Ver lead e negócio"
              className="shrink-0 text-slate hover:text-heading rounded-full lg:hidden"
            >
              <ContactRound className="w-5 h-5" />
            </Button>
          )}
        </div>
      ) : (
        <div className="flex-shrink-0 h-[78px] border-b border-ink/5 flex items-center justify-between px-6 bg-[rgb(var(--pf-bunker))]">
          <h2 className="font-bold text-heading text-[16px]">Linha do tempo</h2>
        </div>
      )}

      {/* Linha do tempo */}
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto px-3 py-4 sm:px-6 sm:py-6 scrollbar-thin scrollbar-thumb-white/10 scrollbar-track-transparent"
      >
        {loading ? (
          <div className="h-full flex items-center justify-center text-slate text-sm">
             <Loader2 className="h-6 w-6 animate-spin text-brand-light" />
          </div>
        ) : timelineError && items.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center gap-3 text-center text-sm text-slate">
            <p>{timelineError}</p>
            <Button variant="ghost" size="sm" onClick={() => void reloadTimeline()}>Tentar de novo</Button>
          </div>
        ) : items.length === 0 ? (
          <div className="h-full flex items-center justify-center text-slate text-sm">
            Nenhuma mensagem ou histórico ainda.
          </div>
        ) : (
          <div className="space-y-1">
            {hasMore && (
              <div className="mb-3 flex justify-center">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => void handleLoadOlder()}
                  disabled={loadingOlder}
                  className="text-xs text-slate hover:text-heading"
                >
                  {loadingOlder && <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />}
                  Carregar mensagens anteriores
                </Button>
              </div>
            )}
            {items.map(renderItem)}
          </div>
        )}
      </div>

      {/* Área de escrita */}
      <div className="flex-shrink-0 p-3 sm:p-4 border-t border-ink/5 bg-[rgb(var(--pf-bunker))]">
        {showTemplateBanner && inputMode === 'message' && (
          <div className="mb-3 flex flex-col gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 sm:flex-row sm:items-center">
            <Clock className="h-4 w-4 shrink-0 text-amber-400" />
            <p className="flex-1 text-[12px] leading-snug text-amber-700 dark:text-amber-200">
              Fora da janela de 24h. O cliente precisa responder para liberar texto livre — ou
              envie um modelo aprovado para reabrir a conversa.
            </p>
            {conversation && (
              <Button
                size="sm"
                onClick={() => setTemplateOpen(true)}
                className="dark-hues h-8 shrink-0 bg-amber-500 font-bold text-amber-950 hover:bg-amber-400"
              >
                <FileText className="mr-1.5 h-3.5 w-3.5" /> Enviar modelo
              </Button>
            )}
          </div>
        )}

        {conversation && (
          <TemplatePicker
            conversationId={conversation.id}
            open={templateOpen}
            onOpenChange={setTemplateOpen}
            onSent={() => void reloadTimeline()}
          />
        )}

        <div className="mb-2 flex items-center gap-1 px-1">
          <button
            type="button"
            onClick={() => setInputMode('message')}
            className={cn("flex items-center gap-1.5 rounded-t-lg px-3 py-1.5 text-xs font-bold transition-colors", inputMode === 'message' ? "bg-[rgb(var(--pf-bg-soft))] text-heading" : "text-slate hover:text-geyser")}
          >
            <MessageSquare className="h-3.5 w-3.5" /> Mensagem
          </button>
          <button
            type="button"
            onClick={() => hasDealContext && setInputMode('note')}
            disabled={!hasDealContext}
            title={!hasDealContext ? 'Vincule a conversa a um negócio para criar notas internas.' : undefined}
            className={cn(
              "flex items-center gap-1.5 rounded-t-lg px-3 py-1.5 text-xs font-bold transition-colors",
              inputMode === 'note' ? "bg-amber-500/10 text-amber-500" : "text-slate hover:text-geyser",
              !hasDealContext && "cursor-not-allowed opacity-40 hover:text-slate"
            )}
          >
            <StickyNote className="h-3.5 w-3.5" /> Nota
          </button>
          <button
            type="button"
            onClick={() => hasDealContext && setInputMode('task')}
            disabled={!hasDealContext}
            title={!hasDealContext ? 'Vincule a conversa a um negócio para criar tarefas.' : undefined}
            className={cn(
              "flex items-center gap-1.5 rounded-t-lg px-3 py-1.5 text-xs font-bold transition-colors",
              inputMode === 'task' ? "bg-blue-500/10 text-blue-500" : "text-slate hover:text-geyser",
              !hasDealContext && "cursor-not-allowed opacity-40 hover:text-slate"
            )}
          >
            <CheckSquare className="h-3.5 w-3.5" /> Tarefa
          </button>
        </div>

        {!hasDealContext && (
          <p className="mb-2 px-1 text-[11px] text-slate">
            Vincule esta conversa a um negócio para liberar notas internas e tarefas.
          </p>
        )}

        {inputMode === 'message' && attachment && (
          <div className="mb-2 flex items-center gap-3 rounded-2xl border border-ink/10 bg-ink/[0.03] p-3">
            {attachmentPreviewUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={attachmentPreviewUrl}
                alt={attachment.name}
                className="h-14 w-14 rounded-xl object-cover"
              />
            ) : (
              <div className="flex h-14 w-14 items-center justify-center rounded-xl bg-ink/10 text-geyser">
                {attachment.type.startsWith('image/') ? (
                  <ImageIcon className="h-6 w-6" />
                ) : (
                  <FileText className="h-6 w-6" />
                )}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-geyser">{attachment.name}</p>
              <p className="text-xs text-slate">{(attachment.size / 1024 / 1024).toFixed(2)} MB</p>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={clearAttachment}
              className="h-8 w-8 shrink-0 rounded-full text-slate hover:text-heading"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        )}

        {attachmentError && (
          <p className="mb-2 px-1 text-[11px] font-medium text-red-700 dark:text-red-300">{attachmentError}</p>
        )}

        <div className={cn("flex items-end gap-2 border rounded-2xl p-2.5 shadow-sm transition-all focus-within:ring-1", 
          inputMode === 'message' ? "bg-[rgb(var(--pf-bg-soft))] border-ink/10 focus-within:border-ink/20 focus-within:ring-ink/10" : 
          inputMode === 'note' ? "bg-amber-500/5 border-amber-500/20 focus-within:border-amber-500/40 focus-within:ring-amber-500/20" :
          "bg-blue-500/5 border-blue-500/20 focus-within:border-blue-500/40 focus-within:ring-blue-500/20"
        )}>
          {inputMode === 'message' && (
            <div className="flex items-center gap-1 pb-0.5 px-1">
              <input
                ref={fileInputRef}
                type="file"
                className="hidden"
                accept="image/*,audio/*,video/mp4,video/3gpp,.mp4,.3gp,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv"
                onChange={handleFileChange}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => fileInputRef.current?.click()}
                disabled={blockFreeformMessage}
                aria-label="Anexar arquivo"
                title={blockFreeformMessage ? 'Fora da janela de 24h: use um modelo aprovado.' : undefined}
                className="h-9 w-9 text-slate hover:text-geyser shrink-0 rounded-full"
              >
                <Paperclip className="w-[18px] h-[18px]" />
              </Button>
            </div>
          )}
          
          <textarea
            ref={textareaRef}
            value={content}
            onChange={(e) => {
              setContent(e.target.value)
              adjustTextareaHeight()
            }}
            onKeyDown={handleKeyDown}
            placeholder={
              blockFreeformMessage ? "Use um modelo aprovado para reabrir a conversa..." :
              inputMode === 'message' ? "Escreva sua mensagem..." :
              inputMode === 'note' ? "Adicione uma nota interna ao histórico..." :
              "Qual o título da nova tarefa?"
            }
            disabled={blockFreeformMessage}
            aria-label={inputMode === 'message' ? 'Mensagem' : inputMode === 'note' ? 'Nota interna' : 'Título da tarefa'}
            className={cn("flex-1 min-w-0 bg-transparent border-0 focus:ring-0 resize-none text-[15px] placeholder-opacity-50 py-2.5 px-2 overflow-y-auto",
              inputMode === 'message' ? "text-geyser placeholder-gray-400" :
              inputMode === 'note' ? "text-amber-700 dark:text-amber-200 placeholder-amber-500/50" :
              "text-blue-700 dark:text-blue-200 placeholder-blue-500/50",
              blockFreeformMessage && "cursor-not-allowed opacity-70"
            )}
            rows={1}
            style={{ minHeight: '44px' }}
          />
          
          <Button 
            onClick={() => void handleSend()}
            aria-label={inputMode === 'message' ? 'Enviar mensagem' : inputMode === 'note' ? 'Salvar nota' : 'Criar tarefa'}
            disabled={blockFreeformMessage || (inputMode === 'message' ? !content.trim() && !attachment : !content.trim()) || sending}
            size="icon" 
            className={cn("h-11 w-11 shrink-0 rounded-xl font-medium transition-all",
              inputMode === 'message' ? "bg-canary text-white hover:bg-canary/90 disabled:opacity-50" :
              inputMode === 'note' ? "bg-amber-500 text-white hover:bg-amber-600 disabled:opacity-50" :
              "bg-blue-500 text-white hover:bg-blue-600 disabled:opacity-50"
            )}
          >
            {sending ? <Loader2 className="w-5 h-5 animate-spin" /> : <Send className="w-5 h-5 ml-1" />}
          </Button>
        </div>
      </div>
    </div>
  )
}
