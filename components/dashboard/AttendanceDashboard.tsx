'use client'

import Link from 'next/link'
import { AlertTriangle } from 'lucide-react'
import { useFormatters } from '@/components/providers/workspace-locale-provider'
import type { AttendanceDashboardData } from '@/lib/actions/dashboard-attendance'
import { Bar, EmptyState, Panel, PANEL_DIVIDER, SectionTitle, StatTile, formatDuration } from '@/components/dashboard/dashboard-ui'

interface AttendanceDashboardProps {
  data: AttendanceDashboardData
}

const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0] as const
const WEEKDAY_LABELS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']

export function AttendanceDashboard({ data }: AttendanceDashboardProps) {
  const fmt = useFormatters()
  const { metrics, waiting, people } = data
  const names = new Map(people.map((p) => [p.id, p.name]))
  const nameOf = (id: string | null) => (id ? names.get(id) ?? 'Ex-membro' : 'Sem atendente')
  const first = metrics.firstResponse
  const slaTotal = metrics.sla[0]?.total ?? 0

  return (
    <div className="space-y-6">
      <div role="note" className="rounded-xl border border-[rgb(var(--pf-line)/0.10)] bg-[rgb(var(--pf-surface))] px-4 py-3 text-sm text-slate">
        Os tempos usam horário corrido, sem descontar horário comercial. O número grande é a mediana (o valor do meio, que não
        se distorce com um caso muito demorado); a média aparece embaixo. Dias e horas seguem o fuso do workspace ({data.timezone}).
      </div>
      {data.truncated && (
        <div role="alert" className="flex items-start gap-2 rounded-xl border border-amber-400/30 bg-amber-400/5 px-4 py-3 text-sm text-amber-700 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <p>Há mensagens demais neste período para somar de uma vez. Os números podem estar incompletos: escolha um período menor.</p>
        </div>
      )}

      <section aria-label="Resumo do atendimento">
        <SectionTitle title="Resumo do atendimento" />
        <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <StatTile title="Conversas novas" value={fmt.number(metrics.newConversations)} hint="Conversas iniciadas no período" />
          <StatTile title="Mensagens recebidas" value={fmt.number(metrics.inboundMessages)} hint="Enviadas pelos contatos no período" />
          <StatTile title="Mensagens enviadas" value={fmt.number(metrics.outboundMessages)} hint="Respostas e mensagens da equipe no período" />
          <StatTile
            title="Tempo da primeira resposta"
            value={formatDuration(first.medianSeconds)}
            secondary={first.averageSeconds === null ? undefined : `Média: ${formatDuration(first.averageSeconds)}`}
            hint={first.answered === 0 ? 'Nenhuma conversa nova respondida' : `Mediana de ${fmt.number(first.answered)} conversas novas respondidas`}
          />
          <StatTile
            title="Tempo de resposta na conversa"
            value={formatDuration(metrics.responseTime.medianSeconds)}
            secondary={metrics.responseTime.averageSeconds === null ? undefined : `Média: ${formatDuration(metrics.responseTime.averageSeconds)}`}
            hint={
              metrics.responseTime.count === 0
                ? 'Nenhuma mensagem respondida'
                : `Cada mensagem do contato até a resposta (${fmt.number(metrics.responseTime.count)} respostas)`
            }
          />
          <StatTile
            title="Sem resposta"
            value={fmt.number(first.unanswered)}
            tone={first.unanswered > 0 ? 'warning' : 'default'}
            hint="Conversas novas em que ninguém respondeu ainda (fora do cálculo do tempo)"
          />
        </div>
      </section>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Panel title="Respostas dentro do prazo" subtitle="Das conversas novas em que o contato escreveu primeiro. Sem resposta conta como fora do prazo.">
          {slaTotal === 0 ? (
            <EmptyState />
          ) : (
            <ul className="space-y-5 px-5 py-5">
              {metrics.sla.map((band) => (
                <li key={band.label}>
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="text-[13px] font-medium text-geyser">{band.label}</span>
                    <span className="text-[13px] tabular-nums text-slate">
                      <strong className="text-[15px] font-bold text-brand-light">{fmt.percent(band.rate ?? 0, 0)}</strong>
                      <span className="ml-2">{fmt.number(band.within)} de {fmt.number(band.total)}</span>
                    </span>
                  </div>
                  <div className="mt-2">
                    <Bar fraction={band.rate ?? 0} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel
          title="Aguardando resposta agora"
          subtitle="Conversas abertas em que a última mensagem é do contato. Não depende do período."
          aside={
            waiting.total > 0 ? (
              <div className="shrink-0 text-right">
                <p className="text-[22px] font-bold leading-6 tracking-[-0.03em] text-amber-700 dark:text-amber-200">{fmt.number(waiting.total)}</p>
                <p className="text-[11px] text-slate">Mais antiga: {formatDuration(waiting.longestSeconds)}</p>
              </div>
            ) : undefined
          }
        >
          {waiting.total === 0 ? (
            <EmptyState>Ninguém está esperando resposta.</EmptyState>
          ) : (
            <ul>
              {waiting.items.map((item, index) => (
                <li key={item.conversationId} style={index > 0 ? { borderTop: PANEL_DIVIDER } : undefined}>
                  <Link
                    href={item.leadId ? `/inbox?leadId=${item.leadId}` : '/inbox'}
                    className="flex items-center justify-between gap-3 px-5 py-3 transition-colors hover:bg-[rgb(var(--pf-line)/0.04)] focus-visible:bg-[rgb(var(--pf-line)/0.04)] focus-visible:outline-none"
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-[13.5px] font-semibold text-[rgb(var(--pf-heading))]">{item.contactName}</span>
                      <span className="block text-xs text-slate">{item.providerLabel}</span>
                    </span>
                    <span className="shrink-0 text-[13px] font-semibold tabular-nums text-amber-700 dark:text-amber-200">{formatDuration(item.waitingSeconds)}</span>
                  </Link>
                </li>
              ))}
              {waiting.total > waiting.items.length && (
                <li className="px-5 py-3 text-xs text-slate" style={{ borderTop: PANEL_DIVIDER }}>
                  e mais {fmt.number(waiting.total - waiting.items.length)} na fila, da espera mais longa para a mais curta.
                </li>
              )}
            </ul>
          )}
        </Panel>
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <Panel title="Volume por canal" subtitle="Conversas novas e mensagens do período.">
          {metrics.byProvider.length === 0 ? (
            <EmptyState />
          ) : (
            <ProviderVolume rows={metrics.byProvider} />
          )}
        </Panel>

        <Panel title="Quando os contatos escrevem" subtitle="Mensagens recebidas por dia da semana e hora do dia.">
          {metrics.heatmapMax === 0 ? <EmptyState /> : <Heatmap heatmap={metrics.heatmap} max={metrics.heatmapMax} />}
        </Panel>
      </div>

      <Panel title="Por atendente" subtitle="Conversas do período em que a pessoa é a responsável ou enviou mensagem. A primeira resposta vale para as conversas novas.">
        {metrics.byAgent.length === 0 ? (
          <EmptyState />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-[13px]">
              <thead>
                <tr className="text-[10px] font-semibold uppercase tracking-[0.08em] text-slate" style={{ background: 'rgb(var(--pf-line)/0.02)', borderBottom: '1px solid rgb(var(--pf-line)/0.06)' }}>
                  <th className="px-5 py-2.5 font-semibold">Atendente</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Conversas</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Mensagens enviadas</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Primeira resposta (mediana)</th>
                  <th className="px-5 py-2.5 text-right font-semibold">Sem resposta</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[rgb(var(--pf-line)/0.06)]">
                {metrics.byAgent.map((row) => (
                  <tr key={row.userId ?? 'sem-atendente'}>
                    <td className="max-w-[220px] truncate px-5 py-3 font-semibold text-[rgb(var(--pf-heading))]">{nameOf(row.userId)}</td>
                    <td className="px-3 py-3 text-right tabular-nums text-geyser">{fmt.number(row.conversations)}</td>
                    <td className="px-3 py-3 text-right tabular-nums text-geyser">{fmt.number(row.sent)}</td>
                    <td className="px-3 py-3 text-right font-semibold tabular-nums text-brand-light">{formatDuration(row.firstResponseMedianSeconds)}</td>
                    <td className={`px-5 py-3 text-right tabular-nums ${row.unanswered > 0 ? 'font-semibold text-amber-700 dark:text-amber-200' : 'text-geyser'}`}>{fmt.number(row.unanswered)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  )
}

function ProviderVolume({ rows }: { rows: AttendanceDashboardData['metrics']['byProvider'] }) {
  const fmt = useFormatters()
  const max = Math.max(1, ...rows.map((r) => r.inbound + r.outbound))
  return (
    <ul className="space-y-5 px-5 py-5">
      {rows.map((row) => (
        <li key={row.provider}>
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-[13px] font-semibold text-[rgb(var(--pf-heading))]">{row.label}</span>
            <span className="text-xs tabular-nums text-slate">{fmt.number(row.conversations)} {row.conversations === 1 ? 'conversa nova' : 'conversas novas'}</span>
          </div>
          <div className="mt-2">
            <Bar fraction={(row.inbound + row.outbound) / max} />
          </div>
          <p className="mt-1.5 text-xs tabular-nums text-slate">
            {fmt.number(row.inbound)} recebidas · {fmt.number(row.outbound)} enviadas
          </p>
        </li>
      ))}
    </ul>
  )
}

function Heatmap({ heatmap, max }: { heatmap: number[][]; max: number }) {
  const fmt = useFormatters()
  return (
    <div className="overflow-x-auto px-5 py-5">
      <div className="min-w-[480px]">
        <div className="grid gap-[3px]" style={{ gridTemplateColumns: '32px repeat(24, minmax(0, 1fr))' }}>
          <span />
          {Array.from({ length: 24 }, (_, hour) => (
            <span key={hour} className="text-center text-[9px] tabular-nums text-slate">
              {hour % 3 === 0 ? hour : ''}
            </span>
          ))}
          {WEEKDAY_ORDER.map((weekday) => (
            <HeatRow key={weekday} label={WEEKDAY_LABELS[weekday]} counts={heatmap[weekday]} max={max} format={fmt.number} />
          ))}
        </div>
        <p className="mt-3 text-[11px] text-slate">Quanto mais verde, mais mensagens. A hora é a do início da faixa (9 = das 9h às 9h59).</p>
      </div>
    </div>
  )
}

function HeatRow({ label, counts, max, format }: { label: string; counts: number[]; max: number; format: (n: number) => string }) {
  return (
    <>
      <span className="self-center text-[10px] font-medium text-slate">{label}</span>
      {counts.map((count, hour) => (
        <span
          key={hour}
          title={`${label}, ${hour}h: ${format(count)} ${count === 1 ? 'mensagem' : 'mensagens'}`}
          className="aspect-square rounded-[3px]"
          style={{ background: count === 0 ? 'rgb(var(--pf-line)/0.05)' : `rgba(76,195,151,${(0.18 + 0.82 * (count / max)).toFixed(2)})` }}
        />
      ))}
    </>
  )
}
