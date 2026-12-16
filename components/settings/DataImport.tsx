'use client'

import { useState, useTransition, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { Upload, X, AlertCircle, AlertTriangle, CheckCircle2, Download } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { CSV_BOM, csvLine, decodeCsvBytes, normalizeHeader, parseCsv, type CsvDelimiter } from '@/components/leads/csv'
import { importLeadsCSV } from '@/lib/actions/data'
import type { ParsedRow, ImportResult } from '@/lib/actions/data'
import type { Quota } from '@/lib/limits'

const MAX_ROWS = 500
const MAX_FILE_BYTES = 5 * 1024 * 1024

// ── Campos do sistema ─────────────────────────────────────────────────────────

type FieldKey = Exclude<keyof ParsedRow, 'line'>

const SYSTEM_FIELDS: { value: FieldKey | 'ignore'; label: string }[] = [
  { value: 'ignore', label: 'Ignorar' },
  { value: 'name', label: 'Nome *' },
  { value: 'email', label: 'E-mail' },
  { value: 'phone', label: 'Telefone' },
  { value: 'company', label: 'Empresa' },
  { value: 'job_title', label: 'Cargo' },
  { value: 'status', label: 'Status' },
  { value: 'notes', label: 'Anotações' },
  { value: 'origin', label: 'Origem' },
  { value: 'website', label: 'Site' },
  { value: 'instagram', label: 'Instagram' },
  { value: 'whatsapp', label: 'WhatsApp' },
]

/** Cabeçalhos reconhecidos (já sem acento, minúsculos, sem espaço/hífen). */
const HEADER_ALIASES: Record<string, FieldKey> = {
  nome: 'name', name: 'name', nomecompleto: 'name', fullname: 'name', contato: 'name', cliente: 'name',
  email: 'email', mail: 'email', emailaddress: 'email', enderecodeemail: 'email',
  telefone: 'phone', phone: 'phone', tel: 'phone', celular: 'phone', fone: 'phone', mobile: 'phone',
  empresa: 'company', company: 'company', companhia: 'company', organizacao: 'company',
  cargo: 'job_title', jobtitle: 'job_title', position: 'job_title', funcao: 'job_title',
  status: 'status', situacao: 'status', etapa: 'status',
  anotacoes: 'notes', anotacao: 'notes', notas: 'notes', notes: 'notes', observacoes: 'notes', obs: 'notes',
  origem: 'origin', origin: 'origin', fonte: 'origin', source: 'origin',
  website: 'website', site: 'website', url: 'website',
  instagram: 'instagram', insta: 'instagram',
  whatsapp: 'whatsapp', whats: 'whatsapp', zap: 'whatsapp',
}

function autoMap(headers: string[]): Record<number, FieldKey | 'ignore'> {
  const used = new Set<FieldKey>()
  const mapping: Record<number, FieldKey | 'ignore'> = {}
  headers.forEach((header, index) => {
    const field = HEADER_ALIASES[normalizeHeader(header)]
    if (field && !used.has(field)) {
      used.add(field)
      mapping[index] = field
    } else {
      mapping[index] = 'ignore'
    }
  })
  return mapping
}

const DELIMITER_LABEL: Record<CsvDelimiter, string> = { ',': 'vírgula', ';': 'ponto e vírgula', '\t': 'tabulação' }

// ── Componente ────────────────────────────────────────────────────────────────

interface ParsedFile {
  headers: string[]
  rows: { line: number; cells: string[] }[]
  fileName: string
  delimiter: CsvDelimiter
  encoding: 'utf-8' | 'windows-1252'
}

interface DataImportProps {
  /** Cota de leads do plano (null = não foi possível ler). */
  quota?: Quota | null
}

export function DataImport({ quota = null }: DataImportProps) {
  const router = useRouter()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [parsed, setParsed] = useState<ParsedFile | null>(null)
  const [mapping, setMapping] = useState<Record<number, FieldKey | 'ignore'>>({})
  const [parseError, setParseError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()
  const [result, setResult] = useState<ImportResult | null>(null)
  const [importError, setImportError] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)

  function processFile(file: File) {
    setParseError(null)
    setResult(null)
    setImportError(null)
    const isCsv = /\.(csv|txt)$/i.test(file.name) || file.type === 'text/csv'
    if (!isCsv) {
      setParseError('Selecione um arquivo CSV (.csv). No Excel: Arquivo › Salvar como › CSV.')
      return
    }
    if (file.size > MAX_FILE_BYTES) {
      setParseError('Arquivo grande demais (máximo de 5 MB).')
      return
    }
    file
      .arrayBuffer()
      .then((buffer) => {
        const { text, encoding } = decodeCsvBytes(buffer)
        const { headers, rows, delimiter } = parseCsv(text)
        if (headers.length === 0 || headers.every((h) => !h)) {
          setParseError('O arquivo está vazio ou não é um CSV válido.')
          return
        }
        if (rows.length === 0) {
          setParseError('O arquivo só tem o cabeçalho: nenhuma linha de lead para importar.')
          return
        }
        setParsed({ headers, rows, fileName: file.name, delimiter, encoding })
        setMapping(autoMap(headers))
      })
      .catch(() => setParseError('Não foi possível ler o arquivo. Tente de novo.'))
  }

  function onFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (file) processFile(file)
  }

  function onDrop(e: React.DragEvent) {
    e.preventDefault()
    setDragging(false)
    const file = e.dataTransfer.files?.[0]
    if (file) processFile(file)
  }

  const mappedFields = Object.values(mapping).filter((f): f is FieldKey => f !== 'ignore')
  const hasName = mappedFields.includes('name')
  const duplicateFields = mappedFields.filter((f, i) => mappedFields.indexOf(f) !== i)
  const rowCount = parsed?.rows.length ?? 0
  const tooMany = rowCount > MAX_ROWS
  const remaining = quota?.remaining ?? null
  const willCut = remaining !== null && rowCount > remaining

  function handleImport() {
    if (!parsed || !hasName || duplicateFields.length > 0 || tooMany) return
    setImportError(null)
    startTransition(async () => {
      const rows: ParsedRow[] = parsed.rows.map(({ line, cells }) => {
        const built: ParsedRow = { line, name: '' }
        Object.entries(mapping).forEach(([colIdx, field]) => {
          const value = cells[Number(colIdx)]
          if (field !== 'ignore' && value !== undefined) built[field] = value
        })
        return built
      })

      const res = await importLeadsCSV(rows)
      if (res.error || !res.data) {
        const message = res.error ?? 'Não foi possível importar.'
        setImportError(message)
        toast.error(message)
        return
      }
      setResult(res.data)
      if (res.data.imported > 0) {
        toast.success(`${res.data.imported} ${res.data.imported === 1 ? 'lead importado' : 'leads importados'}.`)
        router.refresh()
      } else {
        toast.warning('Nenhum lead foi importado. Veja os motivos abaixo.')
      }
    })
  }

  function handleReset() {
    setParsed(null)
    setMapping({})
    setResult(null)
    setImportError(null)
    setParseError(null)
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  function downloadReport(res: ImportResult) {
    const lines = [csvLine(['linha', 'situação', 'motivo'])]
    const add = (items: ImportResult['errors'], label: string) =>
      items.forEach((e) => lines.push(csvLine([e.row > 0 ? e.row : '', label, e.message])))
    add(res.errors, 'erro')
    add(res.duplicates, 'duplicado')
    add(res.limitRows, 'limite do plano')
    add(res.warnings, 'aviso')
    const blob = new Blob([CSV_BOM + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'relatorio-importacao.csv'
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
  }

  const problems = result
    ? result.errors.length + result.duplicates.length + result.limitRows.length + result.warnings.length
    : 0
  const outcome: 'ok' | 'partial' | 'none' = !result
    ? 'ok'
    : result.imported === 0
      ? 'none'
      : result.errors.length + result.skippedByLimit + result.skipped > 0
        ? 'partial'
        : 'ok'
  const outcomeStyle = {
    ok: { box: 'border-success/20 bg-success/5', text: 'text-success', title: 'Importação concluída' },
    partial: { box: 'border-warning/25 bg-warning/5', text: 'text-warning', title: 'Importação concluída em parte' },
    none: { box: 'border-danger/25 bg-danger/5', text: 'text-danger', title: 'Nenhum lead importado' },
  }[outcome]

  return (
    <div
      className="flex flex-col gap-5 rounded-2xl p-5"
      style={{ background: 'rgb(var(--pf-surface))', border: '1px solid rgb(var(--pf-line)/0.08)' }}
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div
            className="flex h-8 w-8 items-center justify-center rounded-lg"
            style={{ background: 'rgb(var(--pf-line)/0.06)' }}
          >
            <Upload className="h-4 w-4 text-slate" />
          </div>
          <span className="text-sm font-semibold text-geyser">Importar leads</span>
        </div>
        {(parsed || result) && (
          <button
            type="button"
            onClick={handleReset}
            aria-label="Fechar importação"
            className="rounded-md text-slate transition-colors hover:text-geyser focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Resultado */}
      {result && (
        <div role="status" className={`flex flex-col gap-3 rounded-xl border p-4 ${outcomeStyle.box}`}>
          <div className="flex items-center gap-2">
            {outcome === 'ok' ? (
              <CheckCircle2 className={`h-4 w-4 ${outcomeStyle.text}`} />
            ) : (
              <AlertTriangle className={`h-4 w-4 ${outcomeStyle.text}`} />
            )}
            <span className={`text-sm font-semibold ${outcomeStyle.text}`}>{outcomeStyle.title}</span>
          </div>
          <ul className="flex flex-col gap-1 text-sm text-slate">
            <li>
              <span className="font-semibold text-geyser">{result.imported}</span>{' '}
              {result.imported === 1 ? 'lead importado' : 'leads importados'}
              {result.companiesCreated > 0 &&
                ` (${result.companiesCreated} ${result.companiesCreated === 1 ? 'empresa nova cadastrada' : 'empresas novas cadastradas'})`}
            </li>
            {result.skipped > 0 && (
              <li>
                <span className="font-semibold text-geyser">{result.skipped}</span>{' '}
                {result.skipped === 1 ? 'linha ignorada' : 'linhas ignoradas'}: e-mail que já existe no workspace ou repetido no arquivo
              </li>
            )}
            {result.skippedByLimit > 0 && (
              <li>
                <span className="font-semibold text-warning">{result.skippedByLimit}</span>{' '}
                {result.skippedByLimit === 1 ? 'linha ficou' : 'linhas ficaram'} de fora pelo limite do plano Free.{' '}
                {result.limitMessage}
              </li>
            )}
            {result.errors.length > 0 && (
              <li>
                <span className="font-semibold text-danger">{result.errors.length}</span>{' '}
                {result.errors.length === 1 ? 'linha com erro' : 'linhas com erro'} (não importadas)
              </li>
            )}
            {result.warnings.length > 0 && (
              <li>
                <span className="font-semibold text-geyser">{result.warnings.length}</span>{' '}
                {result.warnings.length === 1 ? 'aviso' : 'avisos'} (importadas com ajuste)
              </li>
            )}
          </ul>
          {result.errors.length > 0 && (
            <ul className="max-h-40 overflow-y-auto rounded-lg bg-black/20 p-2 text-xs text-slate">
              {result.errors.slice(0, 20).map((e) => (
                <li key={`${e.row}-${e.message}`}>Linha {e.row}: {e.message}</li>
              ))}
              {result.errors.length > 20 && <li>… e mais {result.errors.length - 20} no relatório.</li>}
            </ul>
          )}
          {problems > 0 && (
            <button
              type="button"
              onClick={() => downloadReport(result)}
              className="flex w-fit items-center gap-1.5 text-xs text-slate transition-colors hover:text-geyser"
            >
              <Download className="h-3 w-3" />
              Baixar relatório com todas as linhas não importadas e avisos
            </button>
          )}
          <Button size="sm" variant="outline" className="w-fit" onClick={handleReset}>
            Importar outro arquivo
          </Button>
        </div>
      )}

      {!parsed && !result && (
        <>
          <div
            role="button"
            tabIndex={0}
            aria-label="Escolher arquivo CSV para importar"
            onClick={() => fileInputRef.current?.click()}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                fileInputRef.current?.click()
              }
            }}
            onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            className="flex cursor-pointer flex-col items-center justify-center gap-3 rounded-xl px-4 py-10 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            style={{
              border: `1px dashed ${dragging ? 'rgb(var(--pf-line)/0.30)' : 'rgb(var(--pf-line)/0.12)'}`,
              background: dragging ? 'rgb(var(--pf-line)/0.04)' : 'transparent',
            }}
          >
            <div
              className="flex h-10 w-10 items-center justify-center rounded-xl"
              style={{ background: 'rgb(var(--pf-line)/0.06)', border: '1px solid rgb(var(--pf-line)/0.08)' }}
            >
              <Upload className="h-5 w-5 text-slate" />
            </div>
            <div className="flex flex-col items-center gap-0.5 text-center">
              <p className="text-sm text-slate">Arraste um arquivo CSV ou clique para selecionar</p>
              <p className="text-xs text-slate">
                Até {MAX_ROWS} leads por arquivo. Aceita separador vírgula ou ponto e vírgula, com ou sem acentos (UTF-8 ou ANSI do Excel).
              </p>
              {quota && quota.remaining !== null && (
                <p className={quota.remaining === 0 ? 'text-xs text-danger' : 'text-xs text-slate'}>
                  Plano Free: ainda cabem {quota.remaining} {quota.remaining === 1 ? 'lead' : 'leads'} ({quota.used} de {quota.limit} usados).
                </p>
              )}
            </div>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.CSV,text/csv"
            className="hidden"
            onChange={onFileChange}
          />
          {parseError && (
            <div role="alert" className="flex items-center gap-2 text-sm text-danger">
              <AlertCircle className="h-4 w-4 shrink-0" />
              {parseError}
            </div>
          )}
          <p className="text-xs text-slate">
            Dica: o arquivo gerado em &quot;Exportar leads&quot; pode ser importado de volta sem ajustes.
          </p>
        </>
      )}

      {/* Mapeamento + prévia */}
      {parsed && !result && (
        <div className="flex flex-col gap-4">
          <p className="text-xs text-slate">
            Arquivo: <span className="break-all text-geyser">{parsed.fileName}</span> — {rowCount}{' '}
            {rowCount === 1 ? 'linha' : 'linhas'}, separador {DELIMITER_LABEL[parsed.delimiter]}
            {parsed.encoding === 'windows-1252' && ', codificação ANSI (Excel) convertida'}
          </p>

          <div className="flex flex-col gap-2">
            <p className="text-xs font-medium text-slate">Mapeamento de colunas</p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {parsed.headers.map((header, colIdx) => (
                <div key={colIdx} className="flex min-w-0 items-center gap-2">
                  <span className="w-28 shrink-0 truncate text-xs text-slate" title={header}>
                    {header || `Coluna ${colIdx + 1}`}
                  </span>
                  <span className="text-xs text-slate" aria-hidden>→</span>
                  <Select
                    items={SYSTEM_FIELDS}
                    value={mapping[colIdx] ?? 'ignore'}
                    onValueChange={(value) =>
                      setMapping((prev) => ({ ...prev, [colIdx]: (value ?? 'ignore') as FieldKey | 'ignore' }))
                    }
                  >
                    <SelectTrigger size="sm" className="min-w-0 flex-1" aria-label={`Campo para a coluna ${header || colIdx + 1}`}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {SYSTEM_FIELDS.map((f) => (
                        <SelectItem key={f.value} value={f.value}>{f.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ))}
            </div>
          </div>

          {parsed.rows.length > 0 && (
            <div className="flex flex-col gap-2">
              <p className="text-xs font-medium text-slate">Prévia (primeiras 5 linhas)</p>
              <div className="overflow-x-auto rounded-lg" style={{ border: '1px solid rgb(var(--pf-line)/0.08)' }}>
                <table className="w-full text-xs">
                  <thead>
                    <tr style={{ background: 'rgb(var(--pf-line)/0.04)', borderBottom: '1px solid rgb(var(--pf-line)/0.08)' }}>
                      {parsed.headers.map((h, i) => (
                        <th key={i} className="whitespace-nowrap px-3 py-2 text-left font-medium text-slate">
                          {h || `Coluna ${i + 1}`}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {parsed.rows.slice(0, 5).map((row) => (
                      <tr key={row.line} style={{ borderBottom: '1px solid rgb(var(--pf-line)/0.05)' }}>
                        {parsed.headers.map((_, ci) => (
                          <td key={ci} className="max-w-[160px] truncate whitespace-nowrap px-3 py-2 text-geyser" title={row.cells[ci] ?? ''}>
                            {row.cells[ci] ?? ''}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {parsed.rows.length > 5 && (
                <p className="text-xs text-slate">
                  +{parsed.rows.length - 5} {parsed.rows.length - 5 === 1 ? 'linha não exibida' : 'linhas não exibidas'}
                </p>
              )}
            </div>
          )}

          {/* Avisos antes de importar */}
          {!hasName && (
            <p role="alert" className="flex items-start gap-2 text-sm text-danger">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              Escolha qual coluna é o &quot;Nome&quot;. Sem ela não dá para importar.
            </p>
          )}
          {duplicateFields.length > 0 && (
            <p role="alert" className="flex items-start gap-2 text-sm text-danger">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              Duas colunas estão ligadas ao mesmo campo. Deixe cada campo em uma coluna só.
            </p>
          )}
          {tooMany && (
            <p role="alert" className="flex items-start gap-2 text-sm text-danger">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              O arquivo tem {rowCount} linhas; o máximo é {MAX_ROWS} por importação. Divida a planilha e importe em partes.
            </p>
          )}
          {!tooMany && willCut && remaining !== null && (
            <p className="flex items-start gap-2 text-sm text-warning">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              {remaining === 0
                ? 'Seu workspace já está no limite de leads do plano Free: nada será importado. Faça upgrade para o Pro.'
                : `Pelo limite do plano Free, só cabem mais ${remaining} ${remaining === 1 ? 'lead' : 'leads'}. As linhas válidas depois disso ficarão de fora e serão listadas no relatório.`}
            </p>
          )}

          {importError && (
            <div role="alert" className="flex items-center gap-2 text-sm text-danger">
              <AlertCircle className="h-4 w-4 shrink-0" />
              {importError}
            </div>
          )}

          <div className="flex items-center justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={handleReset} disabled={isPending}>
              Cancelar
            </Button>
            <Button
              size="sm"
              onClick={handleImport}
              disabled={isPending || !hasName || duplicateFields.length > 0 || tooMany || remaining === 0}
            >
              {isPending ? 'Importando…' : `Importar ${rowCount} ${rowCount === 1 ? 'linha' : 'linhas'}`}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
