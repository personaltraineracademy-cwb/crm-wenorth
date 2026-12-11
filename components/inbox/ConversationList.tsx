'use client'

import { Loader2, Search } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils/cn'
import { ConversationItem } from './ConversationItem'
import type { Conversation } from '@/lib/actions/inbox'

interface ConversationListProps {
  conversations: Conversation[]
  activeConversationId: string | null
  onSelect: (id: string) => void
  searchQuery: string
  onSearchChange: (val: string) => void
  /** Largura controlada (px). Sem valor, usa o token de densidade --conv-w. */
  width?: number
  /** Ocupa a tela toda (celular). */
  fullWidth?: boolean
  /** Total de mensagens não lidas vindo do servidor (todas as conversas, não só as carregadas). */
  unreadTotal?: number
  hasMore?: boolean
  /** Busca no servidor em andamento. */
  searching?: boolean
  loadingMore?: boolean
  onLoadMore?: () => void
}

export function ConversationList({
  conversations,
  activeConversationId,
  onSelect,
  searchQuery,
  onSearchChange,
  width,
  fullWidth,
  unreadTotal: serverUnreadTotal,
  hasMore,
  searching,
  loadingMore,
  onLoadMore,
}: ConversationListProps) {
  const loadedUnread = conversations.reduce((n, c) => n + (c.unread_count ?? 0), 0)
  const unreadTotal = searchQuery ? loadedUnread : Math.max(serverUnreadTotal ?? 0, loadedUnread)
  const count = conversations.length

  return (
    <div
      className={cn('flex flex-col h-full bg-[#050606] flex-shrink-0 min-w-0', fullWidth && 'w-full')}
      style={fullWidth ? undefined : { width: width ? `${width}px` : 'var(--conv-w)' }}
    >
      {/* Cabeçalho */}
      <div className="px-4 sm:px-5 pt-5 pb-4 border-b border-white/5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-[18px] font-bold text-gray-100 tracking-tight">Caixa de entrada</h2>
          {unreadTotal > 0 && (
            <span
              className="bg-canary text-white text-[11px] font-bold min-w-[22px] h-[22px] px-1.5 rounded-full flex items-center justify-center"
              aria-label={`${unreadTotal} mensagens não lidas`}
            >
              {unreadTotal > 99 ? '99+' : unreadTotal}
            </span>
          )}
        </div>

        {/* Busca */}
        <div className="relative">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <Input
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Buscar conversas..."
            aria-label="Buscar conversas"
            className="pl-10 h-10 bg-white/[0.04] border-white/8 hover:border-white/12 focus-visible:ring-1 focus-visible:ring-brand-light/30 focus-visible:border-brand-light/30 rounded-xl text-[13.5px] placeholder:text-gray-400"
          />
        </div>

        <p className="text-[12px] text-gray-400 font-medium">
          {searching && count === 0
            ? 'Buscando...'
            : count === 0
              ? searchQuery
                ? 'Nenhuma conversa encontrada'
                : 'Nenhuma conversa'
              : searchQuery
                ? `${count} ${count === 1 ? 'conversa encontrada' : 'conversas encontradas'}`
                : `${count}${hasMore ? '+' : ''} ${count === 1 ? 'conversa' : 'conversas'}`}
        </p>
      </div>

      {/* Lista */}
      <div className="flex-1 overflow-y-auto scrollbar-thin scrollbar-thumb-white/10 scrollbar-track-transparent">
        {count === 0 ? (
          <div className="p-10 text-center text-gray-400 text-sm leading-relaxed">
            {searchQuery
              ? searching
                ? 'Buscando...'
                : 'Nenhuma conversa encontrada.'
              : 'As conversas do WhatsApp e do Instagram aparecem aqui.'}
          </div>
        ) : (
          conversations.map((conv) => (
            <ConversationItem
              key={conv.id}
              conversation={conv}
              isActive={conv.id === activeConversationId}
              onClick={() => onSelect(conv.id)}
            />
          ))
        )}

        {hasMore && onLoadMore && (
          <div className="p-4 flex justify-center">
            <Button variant="ghost" size="sm" onClick={onLoadMore} disabled={loadingMore} className="text-gray-400 hover:text-white">
              {loadingMore && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Carregar mais conversas
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}
