'use client'

import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import { ChevronLeft, ChevronRight, Plus, Users } from 'lucide-react'
import { Button, buttonVariants } from '@/components/ui/button'
import {
  Table,
  TableBody,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { cn } from '@/lib/utils'
import { LeadCard } from './LeadCard'
import type { LeadRow } from '@/lib/actions/leads'

interface LeadListProps {
  leads: LeadRow[]
  total: number
  page: number
  pageSize: number
  filtersActive: boolean
  onCreate: () => void
  onEdit: (lead: LeadRow) => void
  onDelete: (lead: LeadRow) => void
}

const HEAD_CLASS = 'h-11 px-4 text-[11px] font-semibold uppercase tracking-[0.06em] text-slate'
const HEAD_STYLE = { background: 'rgb(var(--pf-line)/0.025)' }

export function LeadList({ leads, total, page, pageSize, filtersActive, onCreate, onEdit, onDelete }: LeadListProps) {
  const pathname = usePathname()
  const searchParams = useSearchParams()

  if (leads.length === 0) {
    return (
      <div
        className="flex h-64 flex-col items-center justify-center gap-4 rounded-[20px] border border-dashed px-4 text-center"
        style={{ borderColor: 'rgb(var(--pf-line)/0.12)', background: 'rgb(var(--pf-surface))' }}
      >
        <div
          className="flex h-14 w-14 items-center justify-center rounded-2xl"
          style={{ background: 'rgb(var(--pf-line)/0.06)' }}
        >
          <Users className="h-6 w-6 text-slate" />
        </div>
        <div>
          <p className="text-[15px] font-semibold text-[rgb(var(--pf-heading))]">
            {filtersActive ? 'Nenhum lead encontrado com esses filtros' : 'Nenhum lead cadastrado ainda'}
          </p>
          <p className="mt-1 text-sm text-slate">
            {filtersActive ? 'Ajuste ou limpe os filtros para ver mais leads.' : 'Cadastre o primeiro lead para começar.'}
          </p>
        </div>
        {!filtersActive && (
          <Button size="sm" onClick={onCreate} className="gap-1.5">
            <Plus className="h-3.5 w-3.5" />
            Novo lead
          </Button>
        )}
      </div>
    )
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const firstIndex = (page - 1) * pageSize + 1
  const lastIndex = firstIndex + leads.length - 1

  function pageHref(target: number) {
    const params = new URLSearchParams(searchParams.toString())
    if (target <= 1) params.delete('page')
    else params.set('page', String(target))
    const qs = params.toString()
    return qs ? `${pathname}?${qs}` : pathname
  }

  return (
    <div
      className="overflow-hidden rounded-[20px]"
      style={{
        background: 'rgb(var(--pf-surface))',
        border: '1px solid rgb(var(--pf-line)/0.09)',
      }}
    >
      {/* A tabela rola na horizontal em telas estreitas; colunas secundárias somem antes. */}
      <Table className="min-w-[560px] table-fixed">
          <TableHeader>
            <TableRow
              className="hover:bg-transparent"
              style={{ borderBottom: '1px solid rgb(var(--pf-line)/0.07)' }}
            >
              <TableHead className={cn(HEAD_CLASS, 'w-[40%] md:w-[28%]')} style={HEAD_STYLE}>Nome</TableHead>
              <TableHead className={cn(HEAD_CLASS, 'w-[24%] md:w-[20%]')} style={HEAD_STYLE}>Empresa</TableHead>
              <TableHead className={cn(HEAD_CLASS, 'w-[150px]')} style={HEAD_STYLE}>Status</TableHead>
              <TableHead className={cn(HEAD_CLASS, 'hidden w-[150px] lg:table-cell')} style={HEAD_STYLE}>Telefone</TableHead>
              <TableHead className={cn(HEAD_CLASS, 'hidden w-[160px] md:table-cell')} style={HEAD_STYLE}>Responsável</TableHead>
              <TableHead className={cn(HEAD_CLASS, 'hidden w-[120px] xl:table-cell')} style={HEAD_STYLE}>Criado em</TableHead>
              <TableHead className="h-11 w-[96px] px-4" style={HEAD_STYLE}>
                <span className="sr-only">Ações</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {leads.map((lead) => (
              <LeadCard key={lead.id} lead={lead} onEdit={onEdit} onDelete={onDelete} />
            ))}
          </TableBody>
      </Table>

      <div
        className="flex flex-wrap items-center justify-between gap-3 px-5 py-3"
        style={{ borderTop: '1px solid rgb(var(--pf-line)/0.07)' }}
      >
        <p className="text-[12px] text-slate">
          {total <= pageSize
            ? `${total} ${total === 1 ? 'lead' : 'leads'}`
            : `${firstIndex}–${lastIndex} de ${total} leads`}
        </p>
        {totalPages > 1 && (
          <nav className="flex items-center gap-2" aria-label="Páginas da lista de leads">
            {page > 1 ? (
              <Link href={pageHref(page - 1)} scroll={false} className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'gap-1')}>
                <ChevronLeft className="h-3.5 w-3.5" />
                Anterior
              </Link>
            ) : (
              <Button variant="outline" size="sm" disabled className="gap-1">
                <ChevronLeft className="h-3.5 w-3.5" />
                Anterior
              </Button>
            )}
            <span className="text-[12px] text-slate">
              Página {page} de {totalPages}
            </span>
            {page < totalPages ? (
              <Link href={pageHref(page + 1)} scroll={false} className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'gap-1')}>
                Próxima
                <ChevronRight className="h-3.5 w-3.5" />
              </Link>
            ) : (
              <Button variant="outline" size="sm" disabled className="gap-1">
                Próxima
                <ChevronRight className="h-3.5 w-3.5" />
              </Button>
            )}
          </nav>
        )}
      </div>
    </div>
  )
}
