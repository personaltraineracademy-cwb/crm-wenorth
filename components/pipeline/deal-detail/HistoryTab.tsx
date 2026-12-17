'use client'

import { useState } from 'react'
import { ArrowRightLeft, CheckCircle2, ClipboardList, Clock, ExternalLink, FileText, Megaphone, MessageSquare, PlusCircle, Search, User, type LucideIcon } from 'lucide-react'
import { formatDistanceToNow } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import { cn } from '@/lib/utils'
import type { DealHistory, Json, LeadConversion } from '@/types/supabase'
import { useFormatters } from '@/components/providers/workspace-locale-provider'
import { DEAL_STATUS_LABELS } from '../deal-labels'

interface HistoryTabProps {
  history: DealHistory[]
  /** Carregando: não mostrar "Nenhum evento" antes da resposta chegar. */
  loading?: boolean
  /** Falha na leitura: avisar em vez de fingir que não há histórico. */
  error?: string | null
  /** Cadastros do lead pelos formulários (mais recentes primeiro). */
  conversions?: LeadConversion[]
  conversionsError?: string | null
}

const ORIGIN_ROWS: Array<{ key: keyof LeadConversion; label: string }> = [
  { key: 'utm_source', label: 'UTM Source' },
  { key: 'utm_medium', label: 'UTM Medium' },
  { key: 'utm_campaign', label: 'UTM Campaign' },
  { key: 'utm_term', label: 'UTM Term' },
  { key: 'utm_content', label: 'UTM Content' },
  { key: 'utm_placement', label: 'UTM Placement' },
  { key: 'utm_track', label: 'UTM Track' },
  { key: 'referrer', label: 'Veio de (referência)' },
  { key: 'gclid', label: 'Clique Google (gclid)' },
  { key: 'gbraid', label: 'Clique Google (gbraid)' },
  { key: 'wbraid', label: 'Clique Google (wbraid)' },
  { key: 'fbclid', label: 'Clique Meta (fbclid)' },
]

/** Respostas guardadas: [{ key, label, value }]. Qualquer outra forma é ignorada. */
function answersOf(value: Json): Array<{ label: string; value: string }> {
  if (!Array.isArray(value)) return []
  const out: Array<{ label: string; value: string }> = []
  for (const item of value) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const label = typeof item.label === 'string' && item.label ? item.label : typeof item.key === 'string' ? item.key : ''
    const answer = typeof item.value === 'string' ? item.value : ''
    if (label || answer) out.push({ label, value: answer })
  }
  return out
}

/** Outros parâmetros de anúncio guardados como chave: valor. */
function extrasOf(value: Json): Array<[string, string]> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return []
  return Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === 'string' && entry[1] !== '')
}

function conversionText(c: LeadConversion): string {
  const parts = [c.source_name, c.page_url, ...ORIGIN_ROWS.map((r) => c[r.key])]
  for (const a of answersOf(c.answers)) parts.push(a.label, a.value)
  for (const [k, v] of extrasOf(c.extra_tracking)) parts.push(k, v)
  return parts.filter((p) => typeof p === 'string').join(' ').toLowerCase()
}

const isHttpUrl = (value: string) => /^https?:\/\//i.test(value)

function ConversionCard({ conversion, open, oldest }: { conversion: LeadConversion; open: boolean; oldest: boolean }) {
  const fmt = useFormatters()
  const answers = answersOf(conversion.answers)
  const extras = extrasOf(conversion.extra_tracking)
  const rows = ORIGIN_ROWS.flatMap((r) => {
    const value = conversion[r.key]
    return typeof value === 'string' && value ? [{ label: r.label, value }] : []
  })

  return (
    <article className="rounded-xl border border-border/30 bg-background p-3 sm:p-4" aria-label={`Cadastro de ${fmt.dateTime(conversion.converted_at)}`}>
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[13px] font-bold text-foreground">
            {conversion.is_new_lead ? 'Primeiro cadastro' : oldest ? 'Primeiro cadastro pelo formulário' : 'Cadastrou de novo'}
          </p>
          {!conversion.is_new_lead && oldest && <p className="text-[11px] text-muted-foreground">O contato já existia no CRM.</p>}
          {conversion.source_name && <p className="truncate text-[11px] text-muted-foreground">Formulário: {conversion.source_name}</p>}
        </div>
        <div className="flex flex-col items-end gap-1">
          <span className="flex items-center gap-1 text-[11px] font-medium text-foreground tabular-nums">
            <Clock className="h-3 w-3 text-muted-foreground" aria-hidden />
            {fmt.dateTime(conversion.converted_at)}
          </span>
          {conversion.is_paid && (
            <span className="inline-flex items-center gap-1 rounded-full bg-brand-light/10 px-2 py-0.5 text-[10px] font-semibold text-brand-light">
              <Megaphone className="h-3 w-3" aria-hidden />
              Veio de anúncio
            </span>
          )}
        </div>
      </header>

      <dl className="mt-3 grid gap-x-4 gap-y-1.5 text-[12px] sm:grid-cols-[minmax(8rem,auto)_1fr]">
        <dt className="text-muted-foreground">Página</dt>
        <dd className="min-w-0 break-all text-foreground">
          {conversion.page_url && isHttpUrl(conversion.page_url) ? (
            <a href={conversion.page_url} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 text-brand-light hover:underline">
              {conversion.page_url}
              <ExternalLink className="h-3 w-3 shrink-0" aria-hidden />
            </a>
          ) : conversion.page_url ? (
            <span>{conversion.page_url}</span>
          ) : (
            <span className="italic text-muted-foreground">não informada</span>
          )}
        </dd>
        {rows.map((r) => (
          <div key={r.label} className="contents">
            <dt className="text-muted-foreground">{r.label}</dt>
            <dd className="min-w-0 break-all text-foreground">{r.value}</dd>
          </div>
        ))}
        {extras.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-muted-foreground">{k}</dt>
            <dd className="min-w-0 break-all text-foreground">{v}</dd>
          </div>
        ))}
        {rows.length === 0 && extras.length === 0 && (
          <>
            <dt className="text-muted-foreground">UTMs</dt>
            <dd className="italic text-muted-foreground">nenhuma neste cadastro</dd>
          </>
        )}
      </dl>

      <details open={open} className="group mt-3 rounded-lg bg-muted/5">
        <summary className="cursor-pointer select-none px-3 py-2 text-[12px] font-semibold text-foreground">
          Respostas do formulário ({answers.length})
        </summary>
        {answers.length > 0 ? (
          <dl className="grid gap-x-4 gap-y-1.5 px-3 pb-3 text-[12px] sm:grid-cols-[minmax(8rem,auto)_1fr]">
            {answers.map((a, i) => (
              <div key={`${a.label}-${i}`} className="contents">
                <dt className="text-muted-foreground">{a.label}</dt>
                <dd className="min-w-0 whitespace-pre-wrap break-words text-foreground">{a.value || '—'}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="px-3 pb-3 text-[12px] italic text-muted-foreground">Nenhuma resposta guardada.</p>
        )}
      </details>
    </article>
  )
}

const EVENT_ICONS: Record<string, LucideIcon> = {
  stage_change: ArrowRightLeft,
  activity_completed: CheckCircle2,
  status_change: CheckCircle2,
  owner_change: User,
  note_added: MessageSquare,
  contact_updated: User,
  company_updated: FileText,
  field_updated: FileText,
  deal_created: PlusCircle,
}

const EVENT_COLORS: Record<string, string> = {
  stage_change: 'text-blue-500 bg-blue-500/10',
  activity_completed: 'text-green-500 bg-green-500/10',
  status_change: 'text-purple-500 bg-purple-500/10',
  owner_change: 'text-amber-500 bg-amber-500/10',
  note_added: 'text-indigo-500 bg-indigo-500/10',
  deal_created: 'text-emerald-500 bg-emerald-500/10',
}

function formatEventType(eventType: string) {
  const labels: Record<string, string> = {
    stage_change: 'Mudança de etapa',
    activity_completed: 'Atividade',
    status_change: 'Mudança de status',
    owner_change: 'Responsável alterado',
    note_added: 'Nota adicionada',
    contact_updated: 'Contato atualizado',
    company_updated: 'Empresa atualizada',
    field_updated: 'Campo atualizado',
    deal_created: 'Negócio criado',
    playbook_applied: 'Template aplicado',
    activity_updated: 'Atividade atualizada',
    activity_created: 'Atividade criada',
    activity_deleted: 'Atividade excluída',
    value_change: 'Valor alterado',
    tag_added: 'Etiqueta adicionada',
    tag_removed: 'Etiqueta removida',
  }

  return labels[eventType] ?? 'Atualização'
}

export function HistoryTab({ history, loading = false, error = null, conversions = [], conversionsError = null }: HistoryTabProps) {
  const fmt = useFormatters()
  const [search, setSearch] = useState('')

  /**
   * Valor antigo/novo como o usuário lê: o servidor grava status como
   * 'open'/'won'/'lost' e o valor do negócio como número cru ("1500.5").
   */
  function shownValue(event: DealHistory, value: string | null): string | null {
    if (value === null) return null
    if (event.event_type === 'status_change') return DEAL_STATUS_LABELS[value] ?? value
    if (event.event_type === 'field_updated' && event.details?.startsWith('Valor do negócio')) {
      if (value === '') return 'Sem valor'
      const amount = Number(value)
      return Number.isFinite(amount) ? fmt.currencyValue(amount) : value
    }
    return value
  }

  const term = search.toLowerCase()
  const filteredConversions = term ? conversions.filter((c) => conversionText(c).includes(term)) : conversions
  const filteredHistory = history.filter((event) =>
    event.details?.toLowerCase().includes(term) ||
    formatEventType(event.event_type).toLowerCase().includes(term) ||
    shownValue(event, event.old_value)?.toLowerCase().includes(term) ||
    shownValue(event, event.new_value)?.toLowerCase().includes(term)
  )

  return (
    <div className="flex h-full flex-col bg-background">
      <div className="border-b border-border/10 bg-brand-light/5 px-6 py-4">
        <h3 className="mb-4 text-[13px] font-bold uppercase tracking-widest text-brand-light/80">Histórico</h3>
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            aria-label="Buscar no histórico"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Buscar no histórico..."
            className="h-10 w-full rounded-xl border border-border/40 bg-background pl-10 pr-4 text-sm outline-none transition-all focus:border-brand-light/50"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 scrollbar-none sm:p-6">
        {(conversions.length > 0 || conversionsError) && (
          <section aria-labelledby="lead-conversions-title" className="mb-8 space-y-3">
            <h4 id="lead-conversions-title" className="flex items-center gap-2 text-[12px] font-bold uppercase tracking-wider text-muted-foreground">
              <ClipboardList className="h-4 w-4" aria-hidden />
              Cadastros pelo formulário ({conversions.length})
            </h4>
            {conversionsError && (
              <p role="alert" className="text-sm text-destructive">{conversionsError}</p>
            )}
            {filteredConversions.map((c, i) => (
              <ConversionCard key={c.id} conversion={c} open={i === 0} oldest={c.id === conversions[conversions.length - 1]?.id} />
            ))}
            {conversions.length > 0 && filteredConversions.length === 0 && (
              <p className="text-sm italic text-muted-foreground">Nenhum cadastro com esse texto.</p>
            )}
          </section>
        )}

        <div className="relative space-y-6 before:absolute before:bottom-2 before:left-[17px] before:top-2 before:w-px before:bg-border/40">
          {filteredHistory.length === 0 ? (
            <div role={error ? 'alert' : undefined} className="py-10 text-center text-sm italic text-muted-foreground">
              {error ? error : loading ? 'Carregando histórico...' : 'Nenhum evento encontrado.'}
            </div>
          ) : (
            filteredHistory.map((event) => {
              const oldShown = shownValue(event, event.old_value)
              const newShown = shownValue(event, event.new_value)
              const Icon = EVENT_ICONS[event.event_type] || Clock
              const colorClass = EVENT_COLORS[event.event_type] || 'text-muted-foreground bg-muted/10'

              return (
                <div key={event.id} className="relative pl-12">
                  <div className={cn(
                    'absolute left-0 top-0 z-10 flex h-9 w-9 items-center justify-center rounded-full border-4 border-background ring-1 ring-border/20',
                    colorClass
                  )}>
                    <Icon className="h-4 w-4" />
                  </div>

                  <div className="flex flex-col">
                    <div className="mb-1 flex items-center gap-2">
                      <span className="text-[13px] font-bold text-foreground">{formatEventType(event.event_type)}</span>
                      <span className="flex items-center gap-1 text-[10px] text-muted-foreground">
                        <Clock className="h-2.5 w-2.5" />
                        {formatDistanceToNow(new Date(event.created_at), { addSuffix: true, locale: ptBR })}
                      </span>
                    </div>

                    {event.details && (
                      <p className="rounded-xl border border-border/5 bg-muted/5 p-3 text-[12px] leading-relaxed text-muted-foreground">
                        {event.details}
                      </p>
                    )}

                    {(oldShown || newShown) && (
                      <div className="mt-2 flex items-center gap-2 text-[10px]">
                        {oldShown && <span className="line-through text-muted-foreground">{oldShown}</span>}
                        {oldShown && <ArrowRightLeft className="h-2 w-2 text-muted-foreground/20" />}
                        <span className="font-bold text-brand-light">{newShown}</span>
                      </div>
                    )}
                  </div>
                </div>
              )
            })
          )}
        </div>
      </div>
    </div>
  )
}
