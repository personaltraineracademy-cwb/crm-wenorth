'use client'

import { useState, useTransition } from 'react'
import { Download, FileText } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { useFormatters } from '@/components/providers/workspace-locale-provider'
import { CSV_BOM } from '@/components/leads/csv'
import { exportLeadsCSV } from '@/lib/actions/data'

export function DataExport() {
  const fmt = useFormatters()
  const [isPending, startTransition] = useTransition()
  const [lastExport, setLastExport] = useState<{ count: number; at: Date; truncated: boolean } | null>(null)
  const [error, setError] = useState<string | null>(null)

  function handleExport() {
    setError(null)
    startTransition(async () => {
      // A lista vem em partes (até 5.000 leads cada) e é juntada aqui.
      const parts: string[] = []
      let count = 0
      let truncated = false
      let offset: number | null = 0
      while (offset !== null) {
        const result = await exportLeadsCSV(offset)
        if (result.error !== null || result.csv === undefined) {
          const message = result.error ?? 'Não foi possível exportar os leads.'
          setError(message)
          toast.error(message)
          return
        }
        parts.push(result.csv)
        count += result.count
        truncated = Boolean(result.truncated)
        offset = result.nextOffset
      }
      // BOM UTF-8 na frente: o Excel abre os acentos certos.
      const blob = new Blob([CSV_BOM, ...parts], { type: 'text/csv;charset=utf-8;' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `leads-${fmt.today()}.csv`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)
      setLastExport({ count, at: new Date(), truncated })
      toast.success(`${count} ${count === 1 ? 'lead exportado' : 'leads exportados'}.`)
    })
  }

  return (
    <div
      className="flex flex-col gap-4 rounded-2xl p-5"
      style={{ background: 'rgb(var(--pf-surface))', border: '1px solid rgb(var(--pf-line)/0.08)' }}
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <div
              className="flex h-8 w-8 items-center justify-center rounded-lg"
              style={{ background: 'rgb(var(--pf-line)/0.06)' }}
            >
              <FileText className="h-4 w-4 text-slate" />
            </div>
            <span className="text-sm font-semibold text-geyser">Exportar leads</span>
          </div>
          <p className="mt-1 text-xs text-slate">
            Baixe todos os leads que você pode ver como CSV separado por ponto e vírgula, pronto para abrir no Excel e no Google Planilhas.
          </p>
          {lastExport && (
            <p className="mt-1 text-xs text-slate">
              Última exportação: {lastExport.count} {lastExport.count === 1 ? 'lead' : 'leads'} às {fmt.time(lastExport.at)}
              {lastExport.truncated ? ' (a lista passou de 50.000 leads e foi cortada).' : '.'}
            </p>
          )}
          {error && <p role="alert" className="mt-1 text-xs text-danger">{error}</p>}
        </div>
        <Button
          size="sm"
          onClick={handleExport}
          disabled={isPending}
          className="shrink-0 gap-1.5 self-start"
        >
          <Download className="h-3.5 w-3.5" />
          {isPending ? 'Exportando…' : 'Baixar CSV'}
        </Button>
      </div>

      <div
        className="rounded-lg px-3 py-2 text-xs text-slate"
        style={{ background: 'rgb(var(--pf-line)/0.04)', border: '1px solid rgb(var(--pf-line)/0.06)' }}
      >
        Campos exportados: nome, e-mail, telefone, empresa, cargo, status, anotações, origem, site, Instagram e WhatsApp.
        Textos que começam com =, +, - ou @ ganham um apóstrofo na frente para o Excel não tratá-los como fórmula; a importação daqui remove esse apóstrofo.
      </div>
    </div>
  )
}
