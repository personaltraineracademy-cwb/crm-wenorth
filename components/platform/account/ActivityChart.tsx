'use client'

import { useState } from 'react'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { PANEL_DIVIDER, PANEL_STYLE } from '@/components/dashboard/dashboard-ui'

export interface ChartWeek {
  start: string
  /** "15/12 a 21/12" */
  label: string
  /** "15/12" */
  short: string
  leads: number
  messages: number
  won: number
  wonValueText: string
}

const METRICS = [
  { value: 'leads', label: 'Leads', one: 'lead novo', many: 'leads novos' },
  { value: 'messages', label: 'Mensagens', one: 'mensagem', many: 'mensagens' },
  { value: 'won', label: 'Vendas', one: 'venda ganha', many: 'vendas ganhas' },
] as const

type Metric = (typeof METRICS)[number]['value']

/** Movimento das últimas 12 semanas, um assunto por vez. A última barra é a semana atual, ainda incompleta. */
export function ActivityChart({ weeks, emptyText }: { weeks: ChartWeek[]; emptyText: string }) {
  const [metric, setMetric] = useState<Metric>('leads')
  const [active, setActive] = useState<number | null>(null)
  const info = METRICS.find((m) => m.value === metric) ?? METRICS[0]

  const values = weeks.map((w) => w[metric])
  const max = Math.max(...values, 0)
  // Empate: o número aparece só na barra mais recente.
  const peak = values.lastIndexOf(max)
  const total = values.reduce((sum, v) => sum + v, 0)
  const count = (n: number) => `${n.toLocaleString('pt-BR')} ${n === 1 ? info.one : info.many}`

  const shown = active === null ? null : weeks[active]
  const caption = shown
    ? `${shown.label}${active === weeks.length - 1 ? ' (até agora)' : ''}: ${count(shown[metric])}${metric === 'won' && shown.won > 0 ? ` (${shown.wonValueText})` : ''}`
    : `${count(total)} em 12 semanas (a atual, mais clara, ainda não acabou)`

  return (
    <section aria-label="Movimento por semana" className="overflow-hidden rounded-[20px]" style={PANEL_STYLE}>
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4" style={{ borderBottom: PANEL_DIVIDER }}>
        <div className="min-w-0">
          <h2 className="text-[14px] font-semibold text-heading">Movimento por semana</h2>
          <p className="mt-0.5 text-xs tabular-nums text-slate" aria-live="polite">{caption}</p>
        </div>
        <Tabs
          value={metric}
          onValueChange={(value) => {
            setMetric(value as Metric)
            setActive(null)
          }}
        >
          <TabsList aria-label="O que mostrar">
            {METRICS.map((m) => (
              <TabsTrigger key={m.value} value={m.value}>{m.label}</TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </div>

      {total === 0 ? (
        <p className="px-5 py-14 text-center text-sm text-slate">{emptyText}</p>
      ) : (
        <div className="px-5 pb-4 pt-6">
          <div className="flex h-36 items-stretch gap-0.5 border-b border-line/15" onMouseLeave={() => setActive(null)} aria-hidden>
            {weeks.map((week, i) => {
              const value = week[metric]
              return (
                <div
                  key={week.start}
                  className="flex h-full min-w-0 flex-1 cursor-default flex-col items-center justify-end rounded-t-md transition-colors hover:bg-line/[0.05]"
                  onMouseEnter={() => setActive(i)}
                  onClick={() => setActive(i)}
                >
                  {(peak === i || active === i) && value > 0 && (
                    <span className="mb-1 text-[11px] font-semibold tabular-nums text-geyser">{value.toLocaleString('pt-BR')}</span>
                  )}
                  {value > 0 && (
                    <span
                      className="w-full max-w-6 rounded-t-[4px] bg-brand-light"
                      style={{ height: `${Math.max(3, (value / max) * 82)}%`, opacity: (active === null || active === i ? 1 : 0.45) * (i === weeks.length - 1 ? 0.55 : 1) }}
                    />
                  )}
                </div>
              )
            })}
          </div>
          <div className="mt-1.5 flex gap-0.5 text-[10px] tabular-nums text-slate sm:text-[11px]" aria-hidden>
            {weeks.map((week, i) => (
              <span key={week.start} className="min-w-0 flex-1 whitespace-nowrap text-center">
                {i === weeks.length - 1 ? 'Atual' : (weeks.length - 1 - i) % 3 === 0 ? week.short : ''}
              </span>
            ))}
          </div>
          <table className="sr-only">
            <caption>{info.label} por semana</caption>
            <thead><tr><th>Semana</th><th>{info.label}</th></tr></thead>
            <tbody>
              {weeks.map((week) => (
                <tr key={week.start}><td>{week.label}</td><td>{week[metric]}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
