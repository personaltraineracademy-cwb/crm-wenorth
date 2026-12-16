'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useDraggable } from '@dnd-kit/core'
import { CSS } from '@dnd-kit/utilities'
import { Phone, Mail, MessageCircle, Star, Plus, Loader2, Flame } from 'lucide-react'
import { toast } from 'sonner'
import { startLeadConversation } from '@/lib/actions/inbox'
import { cn } from '@/lib/utils/cn'
import { STAGE_COLORS } from '@/lib/utils/constants'
import { tagStyle } from './tag-style'
import { useFormatters } from '@/components/providers/workspace-locale-provider'
import { DEAL_STATUS_LABELS } from './deal-labels'
import type { DealRow } from '@/lib/actions/deals'

interface DealCardProps {
  deal: DealRow
  index?: number
  isOverlay?: boolean
  stageColor?: string
  onClick?: () => void
  /** Botão "Criar tarefa": abre o negócio já com uma atividade nova. */
  onCreateTask?: () => void
}

function getInitials(name: string) {
  return name.split(' ').slice(0, 2).map((p) => p[0]).join('').toUpperCase()
}


function daysSince(iso: string | null | undefined): number | null {
  if (!iso) return null
  return Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000))
}


export function DealCard({ deal, index = 0, isOverlay = false, stageColor = 'slate', onClick, onCreateTask }: DealCardProps) {
  const router = useRouter()
  const fmt = useFormatters()
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: deal.id })
  const [openingChat, setOpeningChat] = useState(false)

  const handleOpenChat = async (e: React.MouseEvent) => {
    e.stopPropagation()
    if (openingChat || !deal.lead_id) return
    setOpeningChat(true)
    try {
      const res = await startLeadConversation(deal.lead_id, deal.id)
      if (res.error) { toast.error(res.error); return }
      router.push(`/inbox?leadId=${deal.lead_id}`)
    } catch {
      toast.error('Não foi possível abrir a conversa. Tente de novo.')
    } finally {
      setOpeningChat(false)
    }
  }

  const cfg = STAGE_COLORS[stageColor] || STAGE_COLORS['slate']
  const rgb = cfg.colorClasses.shadow
  const ownerName = deal.owner_profile?.full_name ?? 'U'
  const displayName = deal.lead?.name ?? deal.title
  // Título do negócio quando diz algo além do nome do contato: cartões do mesmo
  // contato ficavam idênticos. Empresa do próprio negócio, senão a do contato.
  const norm = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
  const dealTitle = deal.lead?.name && deal.title && !norm(deal.title).includes(norm(deal.lead.name)) ? deal.title : null
  const company = deal.company_name ?? deal.lead?.company
  const subtitle = [dealTitle, company].filter(Boolean).join(' · ')

  const statusLabel = DEAL_STATUS_LABELS[deal.status] ?? DEAL_STATUS_LABELS.open
  const statusRgb =
    deal.status === 'won' ? '34,197,94' :
    deal.status === 'lost' ? '244,63,94' :
    rgb

  // Negócio fechado (ganho/perdido) não "esfria" nem tem atividade atrasada:
  // esses sinais só valem para negócio aberto. "Há 0d" (entrou hoje) não diz nada.
  const isOpen = deal.status === 'open'
  const tempDays = isOpen ? daysSince(deal.stage_entered_at) : null
  const since = tempDays != null && tempDays > 0 ? ` há ${tempDays}d` : ''
  const tempBadge = !isOpen ? null :
    deal.temperature === 'hot' ? { label: 'Quente', cls: 'text-orange-400' } :
    deal.temperature === 'warm' ? { label: `Morno${since}`, cls: 'text-amber-400' } :
    deal.temperature === 'cold' ? { label: since ? `Esfriando${since}` : 'Frio', cls: 'text-sky-400' } :
    null

  const hasActivities = deal.activities_total > 0
  const overdueActivity = isOpen && deal.has_overdue_activity

  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Translate.toString(transform),
        animationDelay: isOverlay ? '0ms' : `${index * 55}ms`,
      }}
      onClick={onClick}
      aria-label={`Abrir negócio ${displayName}`}
      className={cn(
        'deal-card-in group relative select-none rounded-xl',
        'ring-1 ring-ink/8 bg-card',
        'transition-all duration-200 ease-out',
        !isDragging && 'cursor-grab hover:-translate-y-[2px] hover:ring-ink/15',
        isDragging && !isOverlay && 'opacity-20 scale-[0.98]',
        isOverlay && 'cursor-grabbing rotate-[1.5deg] scale-[1.02] ring-2',
        isOverlay && cfg.colorClasses.border.replace('border-', 'ring-'),
      )}
      {...listeners}
      {...attributes}
      onKeyDown={(event) => {
        // Enter abre o negócio; Espaço (e setas) continuam movendo pelo teclado.
        if (event.key === 'Enter' && !isDragging && event.target === event.currentTarget) {
          event.preventDefault()
          onClick?.()
          return
        }
        listeners?.onKeyDown?.(event)
      }}
    >
      {/* Left accent bar */}
      <div
        aria-hidden
        className="absolute inset-y-0 left-0 w-[3px] rounded-l-xl"
        style={{ background: `linear-gradient(to bottom, rgba(${rgb},1), rgba(${rgb},0.2))` }}
      />

      <div className="pl-4 pr-3 pt-3 pb-0">
        {/* Tags */}
        {deal.tags.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-1">
            {deal.tags.slice(0, 3).map((tag) => {
              const look = tagStyle(tag.color)
              return (
                <span
                  key={tag.id}
                  className={cn('inline-block rounded-full px-1.5 py-px text-[10px] font-semibold', look.className)}
                  style={look.style}
                >
                  {tag.name}
                </span>
              )
            })}
            {deal.tags.length > 3 && (
              <span className="inline-block rounded-full bg-ink/8 px-1.5 py-px text-[10px] font-semibold text-muted-foreground">
                +{deal.tags.length - 3}
              </span>
            )}
          </div>
        )}

        {/* Status + temperature row */}
        <div className="flex items-center justify-between gap-2 mb-2">
          {/* A cor da etapa vem como "R G B" (com espaços): rgba(R G B,0.9) era cor
              inválida, o quadradinho sumia e sobrava um recuo vazio antes do texto. */}
          <span
            className={cn(
              'flex items-center gap-1.5 text-[11px] font-semibold',
              deal.status === 'won' ? 'text-green-400' : deal.status === 'lost' ? 'text-rose-400' : 'text-muted-foreground'
            )}
          >
            <span className="w-2 h-2 rounded-sm flex-shrink-0" style={{ background: `rgb(${statusRgb.replace(/,/g, ' ')} / 0.9)` }} />
            {statusLabel}
          </span>
          {tempBadge && (
            <span className={cn('flex items-center gap-0.5 text-[10px] font-medium flex-shrink-0', tempBadge.cls)}>
              <Flame className="h-3 w-3" />
              {tempBadge.label}
            </span>
          )}
        </div>

        {/* Name */}
        <p className="truncate text-[13.5px] font-semibold leading-snug text-foreground">
          {displayName}
        </p>
        {subtitle && (
          <p className="mt-0.5 truncate text-[11.5px] text-muted-foreground" title={subtitle}>{subtitle}</p>
        )}

        {/* Value */}
        <p className="mt-1.5 text-[14px] font-bold tracking-tight" style={{ color: `rgba(${rgb},0.9)` }}>
          {deal.value != null ? fmt.currencyValue(deal.value) : 'Sem valor'}
        </p>

        {/* Meta row: stars + quick actions + avatar */}
        <div className="mt-2 flex items-center gap-1">
          {/* Activity star */}
          <span
            className={cn(
              'flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-bold mr-0.5',
              hasActivities
                ? overdueActivity
                  ? 'bg-red-500/15 text-red-400'
                  : deal.activities_done === deal.activities_total && hasActivities
                    ? 'bg-green-500/15 text-green-400'
                    : 'bg-amber-500/15 text-amber-400'
                : 'bg-ink/5 text-muted-foreground'
            )}
            title={hasActivities ? `${deal.activities_done}/${deal.activities_total} atividades concluídas${overdueActivity ? ' · há atividade atrasada' : ''}` : 'Sem atividades'}
            aria-label={hasActivities ? `${deal.activities_done} de ${deal.activities_total} atividades concluídas${overdueActivity ? ', há atividade atrasada' : ''}` : 'Sem atividades'}
          >
            <Star className="h-2.5 w-2.5" />
            {deal.activities_total}
          </span>

          {/* Quick actions */}
          {deal.lead?.phone && (
            <a
              href={`tel:${deal.lead.phone.replace(/[^\d+]/g, '')}`}
              onClick={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
              className="flex h-6 w-6 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-ink/8 hover:text-foreground"
              title={`Ligar para ${deal.lead.phone}`}
              aria-label={`Ligar para ${deal.lead.phone}`}
            >
              <Phone className="h-3 w-3" />
            </a>
          )}
          {deal.lead_id && (
            <button
              type="button"
              onClick={handleOpenChat}
              onPointerDown={(e) => e.stopPropagation()}
              disabled={openingChat}
              className="flex h-6 w-6 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-green-500/15 hover:text-green-400 disabled:opacity-60"
              title="Abrir conversa na Caixa de Entrada"
              aria-label="Abrir conversa na Caixa de Entrada"
            >
              {openingChat ? <Loader2 className="h-3 w-3 animate-spin" /> : <MessageCircle className="h-3 w-3" />}
            </button>
          )}
          {deal.lead?.email && (
            <a
              href={`mailto:${deal.lead.email}`}
              onClick={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
              className="flex h-6 w-6 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-blue-500/15 hover:text-blue-400"
              title={`E-mail para ${deal.lead.email}`}
              aria-label={`Enviar e-mail para ${deal.lead.email}`}
            >
              <Mail className="h-3 w-3" />
            </a>
          )}

          {/* Owner avatar — pushed right */}
          <div
            className="ml-auto flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-primary text-[9px] font-bold text-primary-foreground ring-1 ring-ink/10"
            title={`Responsável: ${ownerName}`}
            aria-label={`Responsável: ${ownerName}`}
          >
            {getInitials(ownerName)}
          </div>
        </div>
      </div>

      {/* Criar tarefa button */}
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); (onCreateTask ?? onClick)?.() }}
        onPointerDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
        className="mt-2.5 flex w-full items-center justify-center gap-1 rounded-b-xl border-t border-ink/[0.06] py-2 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-ink/[0.03] hover:text-foreground"
      >
        <Plus className="h-3 w-3" />
        Criar tarefa
      </button>
    </div>
  )
}
