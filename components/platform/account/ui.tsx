import type { ReactNode } from 'react'
import { Badge } from '@/components/ui/badge'
import { PANEL_DIVIDER } from '@/components/dashboard/dashboard-ui'
import { PLAN_LABEL, type Plan } from '@/lib/platform/plan-rules'
import type { Formatters } from '@/lib/utils/locale'
import { cn } from '@/lib/utils/cn'

/** Peças pequenas da ficha da conta. */

export interface PanelContext {
  format: Formatters
  now: Date
}

export function PlanBadge({ plan }: { plan: string }) {
  const known: Plan = plan === 'pro' ? 'pro' : 'free'
  return <Badge variant={known === 'pro' ? 'default' : 'secondary'}>{PLAN_LABEL[known]}</Badge>
}

/** "há 3 dias", com a data completa ao passar o mouse e para leitor de tela. */
export function When({ value, ctx, empty = '—' }: { value: string | null; ctx: PanelContext; empty?: string }) {
  if (!value) return <>{empty}</>
  const full = ctx.format.dateTime(value)
  return (
    <time dateTime={value} title={full} className="whitespace-nowrap">
      {ctx.format.relative(value, ctx.now)}
      <span className="sr-only"> ({full})</span>
    </time>
  )
}

/** Linha "rótulo: valor" dos cartões laterais. */
export function Row({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-2 text-sm', className)}>
      <dt className="shrink-0 text-slate">{label}</dt>
      <dd className="ml-auto min-w-0 max-w-full text-right tabular-nums text-geyser [overflow-wrap:anywhere]">{children}</dd>
    </div>
  )
}

/** Número com rótulo embaixo, para os resumos dentro dos cartões. */
export function Figure({ label, value, hint }: { label: string; value: string; hint?: string | null }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-slate">{label}</dt>
      <dd className="mt-1 text-lg font-bold tabular-nums leading-6 tracking-[-0.02em] text-heading [overflow-wrap:anywhere]">{value}</dd>
      {hint && <dd className="mt-0.5 text-xs text-slate">{hint}</dd>}
    </div>
  )
}

/** Nome e e-mail compridos quebram a linha em vez de sumir com "…". */
export function Person({ name, email }: { name: string | null; email: string | null }) {
  return (
    <div className="min-w-0 [overflow-wrap:anywhere]">
      <p className="text-sm font-medium text-heading">{name ?? email ?? 'Sem nome'}</p>
      {name && email && <p className="text-xs text-slate">{email}</p>}
    </div>
  )
}

/** Lista com linha fina entre os itens. */
export function DividedList({ children, className }: { children: ReactNode; className?: string }) {
  return <ul className={cn('[&>li+li]:border-t [&>li+li]:border-line/[0.07]', className)}>{children}</ul>
}

export function PanelFooter({ children }: { children: ReactNode }) {
  return (
    <div className="px-5 py-3 text-xs text-slate" style={{ borderTop: PANEL_DIVIDER }}>
      {children}
    </div>
  )
}
