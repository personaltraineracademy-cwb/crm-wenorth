'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useMemo, useState, useTransition } from 'react'
import { AlertTriangle, ArrowDownRight, ArrowUpRight, Loader2, Megaphone, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { Button, buttonVariants } from '@/components/ui/button'
import { useFormatters } from '@/components/providers/workspace-locale-provider'
import { refreshMetaAds } from '@/lib/actions/meta-ads'
import type { MetaAdsDashboard as MetaData, MetaCampaignLine } from '@/lib/actions/dashboard-meta'
import { cn } from '@/lib/utils/cn'

const card = {
  background: 'linear-gradient(180deg, rgb(var(--pf-surface)) 0%, rgb(var(--pf-bg-soft)) 100%)',
  border: '1px solid rgb(var(--pf-line)/0.09)',
  boxShadow: '0 12px 32px rgba(0,0,0,0.14)',
}

const OBJECTIVES: Record<string, string> = {
  OUTCOME_LEADS: 'Leads',
  OUTCOME_SALES: 'Vendas',
  OUTCOME_TRAFFIC: 'Tráfego',
  OUTCOME_ENGAGEMENT: 'Engajamento',
  OUTCOME_AWARENESS: 'Reconhecimento',
  OUTCOME_APP_PROMOTION: 'App',
}

const STATUS: Record<string, { label: string; cls: string }> = {
  ACTIVE: { label: 'Ativa', cls: 'text-emerald-700 dark:text-emerald-300 bg-emerald-400/10' },
  PAUSED: { label: 'Pausada', cls: 'text-slate bg-ink/5' },
  CAMPAIGN_PAUSED: { label: 'Pausada', cls: 'text-slate bg-ink/5' },
  ARCHIVED: { label: 'Arquivada', cls: 'text-slate bg-ink/5' },
  DELETED: { label: 'Excluída', cls: 'text-slate bg-ink/5' },
  IN_PROCESS: { label: 'Processando', cls: 'text-sky-700 dark:text-sky-300 bg-sky-400/10' },
  WITH_ISSUES: { label: 'Com problema', cls: 'text-amber-700 dark:text-amber-300 bg-amber-400/10' },
}

type SortKey = 'spend' | 'leads' | 'costPerLead' | 'crmWon' | 'crmRevenue' | 'roas'

export function MetaAdsNotConnected({ isAdmin }: { isAdmin: boolean }) {
  return (
    <section className="rounded-[20px] p-8 text-center" style={card}>
      <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#0e5a3c]/30">
        <Megaphone className="h-5 w-5 text-brand-light" />
      </span>
      <h2 className="mt-4 text-[18px] font-semibold text-[rgb(var(--pf-heading))]">Conecte o Meta Ads para ver as campanhas aqui</h2>
      <p className="mx-auto mt-2 max-w-xl text-sm leading-6 text-slate">
        Com o token da Meta conectado, esta aba mostra investimento, leads, custo por lead e, cruzando com o CRM, quantas vendas e
        quanto faturamento cada campanha trouxe.
      </p>
      {isAdmin ? (
        <Link href="/settings/meta-ads" className={cn(buttonVariants(), 'mt-5 inline-flex')}>Conectar Meta Ads</Link>
      ) : (
        <p className="mt-5 text-sm text-slate">Peça a um administrador para conectar em Configurações → Meta Ads.</p>
      )}
    </section>
  )
}

export function MetaAdsDashboard({ data }: { data: MetaData }) {
  const fmt = useFormatters()
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [sort, setSort] = useState<SortKey>('spend')
  // Investimento e custos vêm na moeda da conta de anúncios; faturamento, na moeda do CRM.
  const adMoneyFormat = useMemo(() => {
    try {
      return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: data.currency })
    } catch {
      return null
    }
  }, [data.currency])
  const money = (v: number | null) => (v === null ? '—' : adMoneyFormat ? adMoneyFormat.format(v) : fmt.currencyValue(v))
  const crmMoney = (v: number | null) => (v === null ? '—' : fmt.currencyValue(v))
  const int = (v: number) => fmt.number(v)
  const pct = (v: number | null) => (v === null ? '—' : `${fmt.number(v, 2)}%`)
  const times = (v: number | null) => (v === null ? '—' : `${fmt.number(v, 2)}x`)
  const s = data.summary

  const campaigns = useMemo(() => {
    const val = (c: MetaCampaignLine) => {
      const v = c[sort]
      return v === null ? -Infinity : v
    }
    // Custo por lead: menor é melhor.
    return [...data.campaigns].sort((a, b) => (sort === 'costPerLead' ? val(a) === -Infinity ? 1 : val(b) === -Infinity ? -1 : val(a) - val(b) : val(b) - val(a)))
  }, [data.campaigns, sort])

  function refresh() {
    startTransition(async () => {
      const result = await refreshMetaAds()
      if (!result.ok) toast.error(result.error)
      else if (result.skipped) toast.message('Os números já foram atualizados há instantes. Tente de novo em 2 minutos.')
      else toast.success('Números da Meta atualizados.')
      router.refresh()
    })
  }

  const lastSync = data.lastSyncAt
    ? new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(data.lastSyncAt))
    : 'ainda não'

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px] text-slate">
          Comparando com {fmt.date(data.previousRange.fromKey)} a {fmt.date(data.previousRange.toKey)}. Números da Meta atualizados em {lastSync}.
        </p>
        <Button variant="secondary" size="sm" onClick={refresh} disabled={pending} className="gap-1.5">
          {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
          Atualizar agora
        </Button>
      </div>

      {data.status === 'error' && data.lastError && (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-400/25 bg-amber-400/5 p-4 text-sm text-amber-700 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            {data.lastError}{' '}
            <Link href="/settings/meta-ads" className="font-semibold underline-offset-2 hover:underline">Abrir configuração</Link>
          </span>
        </div>
      )}

      {data.currencyNote && (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-400/25 bg-amber-400/5 p-4 text-sm text-amber-700 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            {data.currencyNote === 'mixed'
              ? 'As contas de anúncios escolhidas usam moedas diferentes: o investimento somado não é confiável e o ROAS fica oculto. Escolha contas de uma moeda só.'
              : `A conta de anúncios está em ${data.currency} e o CRM em ${data.crmCurrency}: o ROAS e os custos por negócio e por venda ficam ocultos.`}{' '}
            <Link href="/settings/meta-ads" className="font-semibold underline-offset-2 hover:underline">Abrir configuração</Link>
          </span>
        </div>
      )}

      <section aria-label="Resultado da Meta">
        <SectionTitle title="Resultado dos anúncios" />
        <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Kpi title="Investimento" value={money(s.spend)} delta={data.deltas.spend} neutral />
          <Kpi title="Leads (Meta)" value={int(s.leads)} delta={data.deltas.leads} hint="Cadastros contados pela Meta" />
          <Kpi title="Custo por lead" value={money(s.costPerLead)} delta={data.deltas.costPerLead} lowerIsBetter />
          <Kpi title="Conversas iniciadas" value={int(s.conversations)} delta={data.deltas.conversations} hint={`Custo por conversa: ${money(s.costPerConversation)}`} />
          <Kpi title="Cliques no link" value={int(s.linkClicks)} delta={data.deltas.linkClicks} hint={`${int(s.impressions)} impressões`} />
          <Kpi title="CTR" value={pct(s.ctr)} delta={data.deltas.ctr} hint="Cliques no link ÷ impressões" />
          <Kpi title="CPC" value={money(s.cpc)} delta={data.deltas.cpc} lowerIsBetter hint="Custo por clique no link" />
          <Kpi title="CPM" value={money(s.cpm)} hint="Custo por mil impressões" />
        </div>
      </section>

      <section aria-label="Retorno no CRM">
        <SectionTitle title="Retorno no CRM" />
        <p className="mt-1 text-xs text-slate">
          Negócios do CRM cujo utm_campaign tem o nome ou o código da campanha. Use utm_campaign={'{{campaign.id}}'} nos anúncios para não depender do nome.
          {data.ownDealsOnly && ' Você vê só os seus negócios; ROAS e custo por venda aparecem para administradores.'}
        </p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Kpi title="Negócios gerados" value={int(data.crm.deals)} hint={`Custo por negócio: ${money(data.crm.costPerDeal)}`} />
          <Kpi title="Vendas" value={int(data.crm.won)} hint={`Custo por venda: ${money(data.crm.costPerSale)}`} />
          <Kpi title="Faturamento" value={crmMoney(data.crm.revenue)} delta={data.deltas.crmRevenue} />
          <Kpi title="ROAS real" value={times(data.crm.roas)} delta={data.deltas.roas} hint="Faturamento do CRM ÷ investimento" />
        </div>
        {data.unmatchedUtms.length > 0 && (
          <p className="mt-3 text-xs text-slate">
            UTMs que não batem com nenhuma campanha:{' '}
            {data.unmatchedUtms.map((u) => `${u.utm} (${u.deals})`).join(', ')}.
          </p>
        )}
      </section>

      <section aria-label="Investimento por dia" className="rounded-[20px] p-5" style={card}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[14px] font-semibold text-[rgb(var(--pf-heading))]">Investimento e leads por dia</p>
          <div className="flex items-center gap-4 text-[12px] text-slate">
            <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-[#1f8a5b]" /> Investimento</span>
            <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-[#e8c468]" /> Leads</span>
          </div>
        </div>
        <DailyChart data={data.daily} money={money} />
      </section>

      <section aria-label="Campanhas" className="overflow-hidden rounded-[20px]" style={card}>
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 pt-5">
          <div>
            <p className="text-[14px] font-semibold text-[rgb(var(--pf-heading))]">Campanhas</p>
            <p className="text-xs text-slate">Clique no título de uma coluna para ordenar.</p>
          </div>
        </div>
        {campaigns.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-slate">Nenhuma campanha com investimento no período.</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[980px] text-[13px]">
              <thead>
                <tr className="border-y border-[rgb(var(--pf-line)/0.07)] text-left text-[11px] uppercase tracking-[0.06em] text-slate">
                  <th className="px-5 py-2.5 font-semibold">Campanha</th>
                  <SortTh label="Investimento" k="spend" sort={sort} onSort={setSort} />
                  <th className="px-3 py-2.5 text-right font-semibold">Cliques</th>
                  <th className="px-3 py-2.5 text-right font-semibold">CTR</th>
                  <SortTh label="Leads" k="leads" sort={sort} onSort={setSort} />
                  <SortTh label="Custo/lead" k="costPerLead" sort={sort} onSort={setSort} />
                  <th className="px-3 py-2.5 text-right font-semibold">Negócios</th>
                  <SortTh label="Vendas" k="crmWon" sort={sort} onSort={setSort} />
                  <SortTh label="Faturamento" k="crmRevenue" sort={sort} onSort={setSort} />
                  <SortTh label="ROAS" k="roas" sort={sort} onSort={setSort} last />
                </tr>
              </thead>
              <tbody>
                {campaigns.map((c) => {
                  const status = c.status ? STATUS[c.status] : undefined
                  return (
                    <tr key={c.campaignId} className="border-b border-[rgb(var(--pf-line)/0.05)] last:border-0 hover:bg-ink/[0.02]">
                      <td className="max-w-[320px] px-5 py-3">
                        <p className="truncate font-medium text-geyser" title={c.name}>{c.name}</p>
                        <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate">
                          {status && <span className={cn('rounded-full px-1.5 py-px font-semibold', status.cls)}>{status.label}</span>}
                          {c.objective && <span>{OBJECTIVES[c.objective] ?? c.objective}</span>}
                          {c.conversations > 0 && <span>· {int(c.conversations)} conversas</span>}
                        </p>
                      </td>
                      <Td>{money(c.spend)}</Td>
                      <Td>{int(c.linkClicks)}</Td>
                      <Td>{pct(c.ctr)}</Td>
                      <Td>{int(c.leads)}</Td>
                      <Td>{money(c.costPerLead)}</Td>
                      <Td>{int(c.crmDeals)}</Td>
                      <Td>{int(c.crmWon)}</Td>
                      <Td>{crmMoney(c.crmRevenue)}</Td>
                      <Td last className={c.roas !== null && c.roas >= 1 ? 'text-emerald-700 dark:text-emerald-300' : undefined}>{times(c.roas)}</Td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}

function SectionTitle({ title }: { title: string }) {
  return <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate">{title}</p>
}

function Kpi({ title, value, hint, delta, lowerIsBetter, neutral }: {
  title: string
  value: string
  hint?: string
  delta?: number | null
  lowerIsBetter?: boolean
  neutral?: boolean
}) {
  const hasDelta = delta !== undefined && delta !== null
  const good = hasDelta && (lowerIsBetter ? delta < 0 : delta > 0)
  return (
    <article className="rounded-[20px] p-5" style={card}>
      <p className="text-[13px] font-medium text-slate">{title}</p>
      <p className="mt-2.5 break-words text-[26px] font-bold leading-8 tracking-[-0.03em] text-[rgb(var(--pf-heading))]">{value}</p>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate">
        {hasDelta && (
          <span
            className={cn(
              'inline-flex items-center gap-0.5 rounded-full px-1.5 py-px font-semibold',
              neutral || delta === 0 ? 'bg-ink/5 text-geyser' : good ? 'bg-emerald-400/10 text-emerald-700 dark:text-emerald-300' : 'bg-red-400/10 text-red-700 dark:text-red-300'
            )}
            title="Variação em relação ao período anterior"
          >
            {delta > 0 ? <ArrowUpRight className="h-3 w-3" /> : delta < 0 ? <ArrowDownRight className="h-3 w-3" /> : null}
            {delta > 0 ? '+' : ''}{delta.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%
          </span>
        )}
        {hint && <span>{hint}</span>}
      </div>
    </article>
  )
}

function SortTh({ label, k, sort, onSort, last }: { label: string; k: SortKey; sort: SortKey; onSort: (k: SortKey) => void; last?: boolean }) {
  return (
    <th className={cn('py-2.5 text-right font-semibold', last ? 'pl-3 pr-5' : 'px-3')} aria-sort={sort === k ? (k === 'costPerLead' ? 'ascending' : 'descending') : 'none'}>
      <button type="button" onClick={() => onSort(k)} className={cn('uppercase tracking-[0.06em] hover:text-geyser', sort === k && 'text-brand-light')}>
        {label}
      </button>
    </th>
  )
}

function Td({ children, last, className }: { children: React.ReactNode; last?: boolean; className?: string }) {
  return <td className={cn('whitespace-nowrap py-3 text-right tabular-nums text-geyser', last ? 'pl-3 pr-5' : 'px-3', className)}>{children}</td>
}

function DailyChart({ data, money }: { data: MetaData['daily']; money: (v: number | null) => string }) {
  const [hover, setHover] = useState<number | null>(null)
  const W = 960
  const H = 220
  const pad = { l: 8, r: 8, t: 12, b: 24 }
  const maxSpend = Math.max(1, ...data.map((d) => d.spend))
  const maxLeads = Math.max(1, ...data.map((d) => d.leads))
  const step = (W - pad.l - pad.r) / Math.max(1, data.length)
  const barW = Math.max(2, Math.min(28, step * 0.62))
  const y = (v: number, max: number) => pad.t + (H - pad.t - pad.b) * (1 - v / max)
  const labelEvery = Math.ceil(data.length / 10)
  const active = hover !== null ? data[hover] : null
  const points = data.map((d, i) => `${pad.l + step * i + step / 2},${y(d.leads, maxLeads)}`).join(' ')

  if (data.every((d) => d.spend === 0 && d.leads === 0)) {
    return <p className="py-10 text-center text-sm text-slate">Sem investimento no período.</p>
  }

  return (
    <div className="relative mt-4">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-[220px] w-full" preserveAspectRatio="none" role="img" aria-label="Investimento e leads por dia">
        {[0.25, 0.5, 0.75, 1].map((f) => (
          <line key={f} x1={pad.l} x2={W - pad.r} y1={y(maxSpend * f, maxSpend)} y2={y(maxSpend * f, maxSpend)} stroke="rgb(var(--pf-line)/0.06)" />
        ))}
        {data.map((d, i) => {
          const x = pad.l + step * i + (step - barW) / 2
          return (
            <g key={d.day} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              <rect x={pad.l + step * i} y={pad.t} width={step} height={H - pad.t - pad.b} fill="transparent" />
              <rect x={x} y={y(d.spend, maxSpend)} width={barW} height={Math.max(0, H - pad.b - y(d.spend, maxSpend))} rx={3} fill={hover === i ? '#2bb377' : '#1f8a5b'} />
            </g>
          )
        })}
        <polyline points={points} fill="none" stroke="#e8c468" strokeWidth={2} vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="mt-1 flex justify-between text-[10.5px] text-slate">
        {data.map((d, i) => (i % labelEvery === 0 ? <span key={d.day}>{d.day.slice(8, 10)}/{d.day.slice(5, 7)}</span> : null))}
      </div>
      {active && (
        <div className="pointer-events-none absolute right-2 top-0 rounded-lg border border-ink/10 bg-[rgb(var(--pf-surface))] px-3 py-2 text-[12px] text-geyser shadow-lg">
          <p className="font-semibold">{active.day.slice(8, 10)}/{active.day.slice(5, 7)}</p>
          <p>Investimento: {money(active.spend)}</p>
          <p>Leads: {active.leads} · Conversas: {active.conversations}</p>
          <p>Cliques no link: {active.linkClicks}</p>
        </div>
      )}
    </div>
  )
}
