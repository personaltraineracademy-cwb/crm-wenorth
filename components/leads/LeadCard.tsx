'use client'

import Link from 'next/link'
import { MoreHorizontal, Pencil, Trash2, MessageSquare } from 'lucide-react'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { buttonVariants } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { TableCell, TableRow } from '@/components/ui/table'
import { useFormatters } from '@/components/providers/workspace-locale-provider'
import { cn } from '@/lib/utils'
import { LeadStatusBadge } from './LeadStatusBadge'
import type { LeadRow } from '@/lib/actions/leads'

interface LeadCardProps {
  lead: LeadRow
  onEdit: (lead: LeadRow) => void
  onDelete: (lead: LeadRow) => void
}

export function getInitials(name: string) {
  const initials = name
    .replace(/[^A-Za-z0-9À-ÖØ-öø-ÿ\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] ?? '')
    .join('')
    .toUpperCase()
  return initials || '?'
}

export function LeadCard({ lead, onEdit, onDelete }: LeadCardProps) {
  const fmt = useFormatters()
  // Data no fuso do workspace: servidor e navegador desenham o mesmo texto.
  const createdAt = fmt.date(lead.created_at)
  const ownerName = lead.owner_profile?.full_name?.trim() || 'Sem nome'
  const companyName = lead.company_record?.name ?? lead.company ?? '—'

  return (
    <TableRow
      className="group h-16 transition-colors duration-150 hover:bg-[rgb(var(--pf-brand-light)/0.025)]"
      style={{ borderBottom: '1px solid rgb(var(--pf-line)/0.06)' }}
    >
      {/* Nome / e-mail */}
      <TableCell className="max-w-0 px-4">
        <Link
          href={`/leads/${lead.id}`}
          className="group/link flex min-w-0 items-center gap-3 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Avatar className="h-8 w-8 flex-shrink-0">
            <AvatarFallback
              className="text-[11px] font-semibold"
              style={{ background: '#0e5a3c', color: '#ffffff' }}
            >
              {getInitials(lead.name)}
            </AvatarFallback>
          </Avatar>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-[rgb(var(--pf-heading))] transition-colors group-hover/link:text-brand-light" title={lead.name}>
              {lead.name}
            </p>
            <p className="truncate text-xs text-slate" title={lead.email ?? undefined}>{lead.email ?? '—'}</p>
          </div>
        </Link>
      </TableCell>

      {/* Empresa */}
      <TableCell className="max-w-0 px-4">
        <p className="truncate text-sm font-medium text-geyser" title={companyName}>
          {companyName}
        </p>
        {lead.job_title && <p className="truncate text-xs text-slate" title={lead.job_title}>{lead.job_title}</p>}
      </TableCell>

      {/* Status */}
      <TableCell className="px-4">
        <LeadStatusBadge status={lead.status} className="max-w-full" />
      </TableCell>

      {/* Telefone */}
      <TableCell className="hidden max-w-0 px-4 lg:table-cell">
        <p className="truncate whitespace-nowrap text-sm text-slate" title={lead.phone ?? undefined}>{lead.phone ?? '—'}</p>
      </TableCell>

      {/* Responsável */}
      <TableCell className="hidden max-w-0 px-4 md:table-cell">
        <div className="flex min-w-0 items-center gap-2">
          <Avatar className="h-6 w-6 flex-shrink-0">
            <AvatarFallback className="text-[10px] font-semibold" style={{ background: 'rgb(var(--pf-line)/0.10)', color: 'rgb(var(--pf-geyser))' }}>
              {getInitials(ownerName)}
            </AvatarFallback>
          </Avatar>
          <span className="truncate text-sm text-slate" title={ownerName}>{ownerName}</span>
        </div>
      </TableCell>

      {/* Criado em */}
      <TableCell className="hidden px-4 xl:table-cell">
        <p className="whitespace-nowrap text-sm text-slate">{createdAt}</p>
      </TableCell>

      {/* Ações */}
      <TableCell className="px-4 text-right">
        <div className="flex items-center justify-end gap-1.5">
          <Link
            href={`/inbox?leadId=${lead.id}`}
            className={cn(
              buttonVariants({ variant: 'ghost', size: 'icon-sm' }),
              'text-slate opacity-100 transition-all duration-150 hover:text-brand-light focus-visible:opacity-100 sm:opacity-0 sm:group-hover:opacity-100',
              'h-9 w-9 rounded-[10px] bg-ink/[0.04]',
            )}
            title="Abrir conversa no Inbox"
          >
            <MessageSquare className="h-4 w-4" />
            <span className="sr-only">Abrir conversa de {lead.name} no Inbox</span>
          </Link>
          <DropdownMenu>
            <DropdownMenuTrigger
              className={cn(
                buttonVariants({ variant: 'ghost', size: 'icon-sm' }),
                'text-slate opacity-100 transition-all duration-150 hover:text-brand-light focus-visible:opacity-100 sm:opacity-0 sm:group-hover:opacity-100 aria-expanded:opacity-100',
                'h-9 w-9 rounded-[10px]',
              )}
              style={{ background: 'rgb(var(--pf-line)/0.04)' }}
            >
              <MoreHorizontal className="h-4 w-4" />
              <span className="sr-only">Ações do lead {lead.name}</span>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-40">
              <DropdownMenuItem onClick={() => onEdit(lead)}>
                <Pencil className="mr-2 h-3.5 w-3.5" />
                Editar
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                className="text-danger focus:text-danger"
                onClick={() => onDelete(lead)}
              >
                <Trash2 className="mr-2 h-3.5 w-3.5" />
                Excluir
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </TableCell>
    </TableRow>
  )
}
