import type { ReactNode } from 'react'
import { cn } from '@/lib/utils/cn'

/** Peças visuais compartilhadas pelas seções do painel (mesmo visual dos cartões do painel Comercial). */

export const PANEL_STYLE = { background: 'rgb(var(--pf-surface))', border: '1px solid rgb(var(--pf-line)/0.09)' } as const
export const PANEL_DIVIDER = '1px solid rgb(var(--pf-line)/0.07)'

export function SectionTitle({ title }: { title: string }) {
  return <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate">{title}</h3>
}

export function Panel({
  title,
  subtitle,
  children,
  className,
  aside,
}: {
  title: string
  subtitle?: string
  children: ReactNode
  className?: string
  aside?: ReactNode
}) {
  return (
    <section aria-label={title} className={cn('overflow-hidden rounded-[20px]', className)} style={PANEL_STYLE}>
      <div className="flex flex-wrap items-start justify-between gap-3 px-5 py-4" style={{ borderBottom: PANEL_DIVIDER }}>
        <div className="min-w-0">
          <p className="text-[14px] font-semibold text-[rgb(var(--pf-heading))]">{title}</p>
          {subtitle && <p className="mt-0.5 text-xs text-slate">{subtitle}</p>}
        </div>
        {aside}
      </div>
      {children}
    </section>
  )
}

export function EmptyState({ children = 'Sem dados no período.' }: { children?: ReactNode }) {
  return <p className="px-5 py-8 text-center text-sm text-slate">{children}</p>
}

export function StatTile({
  title,
  value,
  hint,
  secondary,
  tone = 'default',
}: {
  title: string
  value: string
  hint: string
  secondary?: string
  tone?: 'default' | 'warning'
}) {
  return (
    <article
      className="card-glow relative min-h-[132px] rounded-[20px] p-5"
      style={{
        background: 'linear-gradient(180deg, rgb(var(--pf-surface)) 0%, rgb(var(--pf-bg-soft)) 100%)',
        border: '1px solid rgb(var(--pf-line)/0.09)',
        boxShadow: '0 12px 32px rgba(0,0,0,0.14)',
      }}
    >
      <p className="text-[13px] font-medium text-slate">{title}</p>
      <p className={cn('mt-2.5 break-words text-[28px] font-bold leading-9 tracking-[-0.04em]', tone === 'warning' ? 'text-amber-700 dark:text-amber-200' : 'text-[rgb(var(--pf-heading))]')}>
        {value}
      </p>
      {secondary && <p className="mt-0.5 text-xs font-medium text-geyser">{secondary}</p>}
      <p className="mt-1 text-xs text-slate">{hint}</p>
    </article>
  )
}

/** Barra horizontal de 0 a 100%. */
export function Bar({ fraction, color = 'rgb(var(--pf-brand-light))' }: { fraction: number; color?: string }) {
  const width = Math.max(0, Math.min(1, fraction)) * 100
  return (
    <div className="h-2 w-full overflow-hidden rounded-full" style={{ background: 'rgb(var(--pf-line)/0.08)' }}>
      <div className="h-full rounded-full" style={{ width: `${width}%`, background: color }} />
    </div>
  )
}

/** "45 s", "12 min", "2 h 5 min", "3 d 4 h". Sem valor vira "—". */
export function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return '—'
  const total = Math.max(0, Math.round(seconds))
  if (total < 60) return `${total} s`
  const minutes = Math.round(total / 60)
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) {
    const rest = minutes % 60
    return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`
  }
  const days = Math.floor(hours / 24)
  const restHours = hours % 24
  return restHours === 0 ? `${days} d` : `${days} d ${restHours} h`
}

export function getInitials(name: string): string {
  const parts = name.replace(/[^A-Za-z0-9À-ÖØ-öø-ÿ\s]/g, ' ').trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}
