'use client'

import { useState } from 'react'
import Link from 'next/link'
import { AlertTriangle } from 'lucide-react'
import { useFormatters } from '@/components/providers/workspace-locale-provider'
import type { SalesInsightsData } from '@/lib/actions/dashboard-sales'
import type { SalesFunnel, SourceRow, CampaignRow } from '@/lib/services/sales-insights'
import { STALLED_AFTER_DAYS } from '@/lib/services/sales-insights'
import { cn } from '@/lib/utils/cn'
import { Bar, EmptyState, Panel, PANEL_DIVIDER, SectionTitle, StatTile, getInitials } from '@/components/dashboard/dashboard-ui'
import type { Formatters } from '@/lib/utils/locale'

interface SalesInsightsSectionProps {
  data: SalesInsightsData
}

function days(fmt: Formatters, value: number | null): string {
  if (value === null) return '—'
  const text = fmt.number(value, 1)
  return `${text} ${text === '1' ? 'dia' : 'dias'}`
}

export function SalesInsightsSection({ data }: SalesInsightsSectionProps) {
  const fmt = useFormatters()
  const { insights } = data
  const { winRate, velocity } = insights
  const closed = winRate.won + winRate.lost

  return (
    <section aria-label="Vendas em detalhe" className="space-y-4">
      <div>
        <SectionTitle title="Vendas em detalhe" />
        <p className="mt-1 text-sm text-slate">Funil, ritmo de venda, negócios parados, perdas e origem, no período e no funil escolhidos.</p>
      </div>
      {data.truncated && (
        <div role="alert" className="flex items-start gap-2 rounded-xl border border-amber-400/30 bg-amber-400/5 px-4 py-3 text-sm text-amber-700 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <p>Há registros demais para somar de uma vez. Os números abaixo podem estar incompletos: escolha um funil ou um período menor.</p>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <StatTile
          title="Taxa de vitória"
          value={winRate.rate === null ? '—' : fmt.percent(winRate.rate, 1)}
          hint={closed === 0 ? 'Nenhum negócio ganho ou perdido no período' : `Ganhos ÷ (ganhos + perdidos) fechados no período: ${fmt.number(winRate.won)} de ${fmt.number(closed)}`}
        />
        <StatTile
          title="Ciclo médio de venda"
          value={days(fmt, insights.avgCycleDays)}
          hint={insights.avgCycleDays === null ? 'Nenhuma venda no período' : 'Da criação ao ganho, média das vendas do período'}
        />
        <StatTile
          title="Velocidade de vendas"
          value={velocity.perDay === null ? '—' : `${fmt.currencyValue(velocity.perDay, { cents: 'never' })}/dia`}
          hint={
            velocity.perDay === null
              ? 'Precisa de vendas e de negócios fechados no período'
              : `${fmt.number(insights.openDeals)} negócios abertos × ticket médio ${fmt.currencyValue(insights.avgTicket)} × taxa de vitória ÷ ciclo médio`
          }
        />
      </div>

      <FunnelPanel funnels={insights.funnels} />

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <StalledPanel stalled={insights.stalled} />
        <LostReasonsPanel rows={insights.lostReasons} lost={winRate.lost} />
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <SourcesPanel title="Origem dos negócios" subtitle="Canal de aquisição ou origem (utm_source)." rows={insights.byChannel.map((r) => ({ key: r.label, ...r }))} />
        <SourcesPanel title="Campanhas" subtitle="Campanha de origem (utm_campaign)." rows={insights.byCampaign.map(campaignToRow)} />
      </div>
      <p className="-mt-2 text-xs text-slate">
        Criados: negócios criados no período. Ganhos e faturamento: vendas fechadas no período, de qualquer data de criação.
      </p>

      <Panel title="Atividades por vendedor" subtitle="Tarefas concluídas e registros de contato (ligação, e-mail, reunião, nota) feitos no período. Registros de contato não dependem do funil.">
        {insights.activityBySeller.length === 0 ? (
          <EmptyState />
        ) : (
          <ul className="divide-y divide-[rgb(var(--pf-line)/0.06)]">
            {insights.activityBySeller.map((seller) => (
              <li key={seller.userId} className="grid grid-cols-[1fr_auto_auto_auto] items-center gap-x-5 px-5 py-3">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-bold" style={{ background: 'rgb(var(--pf-line)/0.07)', color: 'rgb(var(--pf-line)/0.85)' }}>
                    {getInitials(seller.name)}
                  </div>
                  <p className="truncate text-[13.5px] font-semibold text-[rgb(var(--pf-heading))]">{seller.name}</p>
                </div>
                <Metric label="Tarefas concluídas" value={fmt.number(seller.tasksDone)} />
                <Metric label="Registros de contato" value={fmt.number(seller.contacts)} />
                <Metric label="Total" value={fmt.number(seller.total)} strong />
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </section>
  )
}

function campaignToRow(row: CampaignRow): SourceRow & { key: string } {
  return { key: row.campaign, label: row.campaign, created: row.created, won: row.won, revenue: row.revenue }
}

function Metric({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="text-right">
      <p className="hidden text-[10px] font-semibold uppercase tracking-[0.06em] text-slate sm:block">{label}</p>
      <p className={cn('tabular-nums', strong ? 'text-[14px] font-bold text-brand-light' : 'text-[13px] font-semibold text-geyser')}>{value}</p>
    </div>
  )
}

// ─── Funil ───────────────────────────────────────────────────────────────────

function FunnelPanel({ funnels }: { funnels: SalesFunnel[] }) {
  const fmt = useFormatters()
  const withDeals = funnels.filter((f) => f.total > 0)
  const [selected, setSelected] = useState<string | null>(null)
  const funnel = funnels.find((f) => f.pipelineId === selected) ?? withDeals[0] ?? funnels[0]

  return (
    <Panel
      title="Funil de conversão"
      subtitle="Dos negócios criados no período, quantos chegaram a cada etapa (todo negócio conta nas etapas por onde passou) e quanto tempo ficam em cada uma."
      aside={
        funnels.length > 1 ? (
          // No celular os botões descem para a linha de baixo (antes ficavam espremidos).
          <div className="flex w-full flex-wrap justify-start gap-1 sm:w-auto sm:max-w-[60%] sm:justify-end" role="group" aria-label="Funil">
            {funnels.map((f) => (
              <button
                key={f.pipelineId}
                type="button"
                aria-pressed={f.pipelineId === funnel?.pipelineId}
                onClick={() => setSelected(f.pipelineId)}
                className={cn(
                  'rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[rgb(var(--pf-brand-light)/0.6)]',
                  f.pipelineId === funnel?.pipelineId ? 'bg-primary text-white' : 'text-slate hover:bg-[rgb(var(--pf-line)/0.06)] hover:text-geyser'
                )}
              >
                {f.pipelineName}
              </button>
            ))}
          </div>
        ) : undefined
      }
    >
      {!funnel || funnel.total === 0 ? (
        <EmptyState />
      ) : (
        <div className="px-5 py-5">
          <p className="mb-4 text-xs text-slate">
            {fmt.number(funnel.total)} negócios criados no período{funnel.lost > 0 ? ` · ${fmt.number(funnel.lost)} perdidos` : ''}
          </p>
          <ul className="space-y-4">
            {funnel.stages.map((stage, index) => (
              <li key={stage.stageId}>
                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                  <span className="text-[13px] font-semibold text-[rgb(var(--pf-heading))]">{stage.name}</span>
                  <span className="text-xs tabular-nums text-slate">
                    <strong className="text-[14px] font-bold text-brand-light">{fmt.number(stage.reached)}</strong>
                    <span className="ml-1.5">{stage.reachedPct === null ? '' : `(${fmt.percent(stage.reachedPct, 0)})`}</span>
                  </span>
                </div>
                <div className="mt-1.5">
                  <Bar fraction={stage.reachedPct ?? 0} color={stage.statusKind === 'won' ? 'rgb(var(--pf-brand-light))' : '#2f8f6b'} />
                </div>
                <p className="mt-1 text-xs tabular-nums text-slate">
                  {index === 0
                    ? 'Etapa inicial'
                    : stage.dropOffPct === null
                      ? 'Nenhum negócio chegou na etapa anterior'
                      : stage.reached > funnel.stages[index - 1].reached
                        // Negócio que pula etapa conta só onde passou: "queda de 0%" enganava.
                        ? 'Mais negócios que na etapa anterior (alguns pularam etapas)'
                        : stage.dropOffPct === 0
                          ? 'Sem queda em relação à etapa anterior'
                          : `Queda de ${fmt.percent(stage.dropOffPct, 0)} em relação à etapa anterior`}
                  {stage.statusKind === 'open' && ` · tempo médio na etapa: ${days(fmt, stage.avgDays)}`}
                </p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Panel>
  )
}

// ─── Parados, perdas, origem ─────────────────────────────────────────────────

function StalledPanel({ stalled }: { stalled: SalesInsightsData['insights']['stalled'] }) {
  const fmt = useFormatters()
  return (
    <Panel
      title="Negócios parados"
      subtitle={`Abertos há mais de ${STALLED_AFTER_DAYS} dias na mesma etapa. Não depende do período.`}
      aside={stalled.count > 0 ? <p className="shrink-0 text-[22px] font-bold leading-6 tracking-[-0.03em] text-amber-700 dark:text-amber-200">{fmt.number(stalled.count)}</p> : undefined}
    >
      {stalled.count === 0 ? (
        <EmptyState>Nenhum negócio parado.</EmptyState>
      ) : (
        <ul>
          {stalled.items.map((deal, index) => (
            <li key={deal.id} style={index > 0 ? { borderTop: PANEL_DIVIDER } : undefined}>
              <Link href={`/pipeline?deal=${deal.id}`} className="flex items-center justify-between gap-3 px-5 py-3 transition-colors hover:bg-[rgb(var(--pf-line)/0.04)] focus-visible:bg-[rgb(var(--pf-line)/0.04)] focus-visible:outline-none">
                <span className="min-w-0">
                  <span className="block truncate text-[13.5px] font-semibold text-[rgb(var(--pf-heading))]">{deal.title}</span>
                  <span className="block truncate text-xs text-slate">{deal.stageName} · {deal.ownerName}{deal.value !== null ? ` · ${fmt.currencyValue(deal.value)}` : ''}</span>
                </span>
                <span className="shrink-0 text-[13px] font-semibold tabular-nums text-amber-700 dark:text-amber-200">{fmt.number(deal.days)} dias</span>
              </Link>
            </li>
          ))}
          {stalled.count > stalled.items.length && (
            <li className="px-5 py-3 text-xs text-slate" style={{ borderTop: PANEL_DIVIDER }}>
              e mais {fmt.number(stalled.count - stalled.items.length)}, dos mais antigos para os mais recentes.
            </li>
          )}
        </ul>
      )}
    </Panel>
  )
}

function LostReasonsPanel({ rows, lost }: { rows: SalesInsightsData['insights']['lostReasons']; lost: number }) {
  const fmt = useFormatters()
  return (
    <Panel title="Motivos de perda" subtitle={`Negócios perdidos no período${lost > 0 ? ` (${fmt.number(lost)})` : ''}.`}>
      {rows.length === 0 ? (
        <EmptyState />
      ) : (
        <ul className="space-y-4 px-5 py-5">
          {rows.map((row) => (
            <li key={row.reason}>
              <div className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 truncate text-[13px] font-medium text-geyser">{row.reason}</span>
                <span className="shrink-0 text-xs tabular-nums text-slate">
                  <strong className="text-[13px] font-bold text-[rgb(var(--pf-heading))]">{fmt.number(row.count)}</strong> · {fmt.percent(row.pct, 0)}
                </span>
              </div>
              <div className="mt-1.5">
                <Bar fraction={row.pct} color="#d97706" />
              </div>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  )
}

function SourcesPanel({ title, subtitle, rows }: { title: string; subtitle: string; rows: (SourceRow & { key: string })[] }) {
  const fmt = useFormatters()
  return (
    <Panel title={title} subtitle={subtitle}>
      {rows.length === 0 ? (
        <EmptyState />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[360px] text-left text-[13px]">
            <thead>
              <tr className="text-[10px] font-semibold uppercase tracking-[0.08em] text-slate" style={{ background: 'rgb(var(--pf-line)/0.02)', borderBottom: '1px solid rgb(var(--pf-line)/0.06)' }}>
                <th className="px-5 py-2.5 font-semibold">Origem</th>
                <th className="px-3 py-2.5 text-right font-semibold">Criados</th>
                <th className="px-3 py-2.5 text-right font-semibold">Ganhos</th>
                <th className="px-5 py-2.5 text-right font-semibold">Faturamento</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[rgb(var(--pf-line)/0.06)]">
              {rows.map((row) => (
                <tr key={row.key}>
                  <td className="max-w-[200px] truncate px-5 py-3 font-semibold text-[rgb(var(--pf-heading))]" title={row.label}>{row.label}</td>
                  <td className="px-3 py-3 text-right tabular-nums text-geyser">{fmt.number(row.created)}</td>
                  <td className="px-3 py-3 text-right tabular-nums text-geyser">{fmt.number(row.won)}</td>
                  <td className="px-5 py-3 text-right font-semibold tabular-nums text-brand-light">{fmt.currencyValue(row.revenue)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  )
}
