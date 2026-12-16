'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Check, ChevronDown, ChevronRight, Copy, Loader2, Plus, Send, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useFormatters } from '@/components/providers/workspace-locale-provider'
import {
  listFieldMapCustomFields, listInboundSubmissions, sendTestSubmission, updateInboundWebhook,
  type FieldMapCustomOption, type InboundSubmissionItem, type InboundWebhookListItem, type TestSubmissionResult,
} from '@/lib/actions/inbound-webhooks'
import { FIELD_MAP_TARGETS } from '@/lib/services/form-payload'

/**
 * Parte de formulários de um webhook de entrada: mapeamento de campos,
 * últimos envios, envio de teste e exemplos prontos para copiar.
 */

type Panel = 'campos' | 'envios' | 'exemplos'

const inputClass =
  'w-full rounded-lg border border-border/40 bg-background px-3 py-2 text-sm focus:border-brand-light/50 focus:outline-none focus:ring-1 focus:ring-brand-light/20'

const STATUS_LABELS: Record<string, { label: string; tone: string }> = {
  lead_criado: { label: 'Lead criado', tone: 'bg-green-500/10 text-green-600' },
  lead_existente: { label: 'Lead existente', tone: 'bg-sky-500/10 text-sky-500' },
  sem_contato: { label: 'Sem contato', tone: 'bg-muted text-muted-foreground' },
  erro: { label: 'Erro', tone: 'bg-destructive/10 text-destructive' },
  limite_do_plano: { label: 'Limite do plano', tone: 'bg-amber-500/10 text-amber-600' },
}

function StatusBadge({ status }: { status: string }) {
  const s = STATUS_LABELS[status] ?? { label: status, tone: 'bg-muted text-muted-foreground' }
  return <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${s.tone}`}>{s.label}</span>
}

function CopyBlock({ title, code }: { title: string; code: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div>
      <div className="mb-1 flex items-center justify-between">
        <span className="text-xs font-semibold text-muted-foreground">{title}</span>
        <button
          type="button"
          onClick={() => {
            navigator.clipboard.writeText(code).then(
              () => { setCopied(true); setTimeout(() => setCopied(false), 2000) },
              () => toast.error('Não foi possível copiar. Selecione o texto e copie manualmente.')
            )
          }}
          className="flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-muted-foreground hover:bg-muted/10"
          aria-label={`Copiar ${title}`}
        >
          {copied ? <Check className="h-3.5 w-3.5 text-green-500" /> : <Copy className="h-3.5 w-3.5" />} Copiar
        </button>
      </div>
      <pre className="dark-hues overflow-x-auto rounded-lg border border-border/20 bg-zinc-900 p-3 font-mono text-[11px] leading-relaxed text-green-400">{code}</pre>
    </div>
  )
}

interface MapRow {
  id: number
  from: string
  to: string
}

export function InboundWebhookExtras({
  webhook, url, onSaved,
}: {
  webhook: InboundWebhookListItem
  url: string
  onSaved: (updated: InboundWebhookListItem) => void
}) {
  const fmt = useFormatters()
  const [panel, setPanel] = useState<Panel | null>(null)
  const [loading, setLoading] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [submissions, setSubmissions] = useState<InboundSubmissionItem[]>([])
  const [seenKeys, setSeenKeys] = useState<string[]>([])
  const [customFields, setCustomFields] = useState<FieldMapCustomOption[]>([])
  const [rows, setRows] = useState<MapRow[]>(() =>
    Object.entries(webhook.field_map).map(([from, to], i) => ({ id: i, from, to }))
  )
  const [nextId, setNextId] = useState(Object.keys(webhook.field_map).length)
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<TestSubmissionResult | null>(null)
  const [openSubmission, setOpenSubmission] = useState<string | null>(null)

  async function load() {
    setLoading(true)
    const [subs, custom] = await Promise.all([listInboundSubmissions(webhook.id), listFieldMapCustomFields()])
    setLoading(false)
    if (subs.error) toast.error(subs.error)
    else if (subs.data) {
      setSubmissions(subs.data.submissions)
      setSeenKeys(subs.data.seenKeys)
    }
    if (custom.data) setCustomFields(custom.data)
    setLoaded(true)
  }

  function togglePanel(next: Panel) {
    if (panel === next) return setPanel(null)
    setPanel(next)
    if (!loaded && next !== 'exemplos') void load()
  }

  const targetItems = [
    ...FIELD_MAP_TARGETS.map((t) => ({ value: t.value, label: t.label })),
    ...customFields.map((c) => ({ value: `custom:${c.id}`, label: `Campo personalizado: ${c.label}` })),
  ]
  // Mapeamento já salvo que aponta para campo personalizado ainda não carregado também aparece.
  const knownValues = new Set(targetItems.map((t) => t.value))
  const itemsWithSaved = [
    ...targetItems,
    ...rows.filter((r) => r.to && !knownValues.has(r.to)).map((r) => ({ value: r.to, label: r.to.startsWith('custom:') ? 'Campo personalizado' : r.to })),
  ]

  async function saveMap() {
    const map: Record<string, string> = {}
    for (const r of rows) {
      const from = r.from.trim()
      if (!from && !r.to) continue
      if (!from) return toast.error('Informe o nome do campo do formulário em todas as linhas.')
      if (!r.to) return toast.error(`Escolha o campo do CRM para "${from}".`)
      if (map[from] !== undefined) return toast.error(`O campo "${from}" aparece duas vezes.`)
      map[from] = r.to
    }
    setSaving(true)
    try {
      const res = await updateInboundWebhook(webhook.id, { field_map: map })
      if (res.error || !res.data) return toast.error(res.error ?? 'Não foi possível salvar os campos.')
      onSaved(res.data)
      toast.success('Campos salvos.')
    } finally {
      setSaving(false)
    }
  }

  async function runTest() {
    setTesting(true)
    setTestResult(null)
    try {
      const res = await sendTestSubmission(webhook.id)
      if (res.error || !res.data) return toast.error(res.error ?? 'Não foi possível enviar o teste.')
      setTestResult(res.data)
      setLoaded(false)
      if (panel === 'envios') void load()
    } finally {
      setTesting(false)
    }
  }

  const tabClass = (active: boolean) =>
    `flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium ${active ? 'bg-brand-light/10 text-brand-light' : 'text-muted-foreground hover:bg-muted/10 hover:text-foreground'}`

  const sample = '{ "nome": "Maria Souza", "email": "maria@exemplo.com", "telefone": "11999990000", "mensagem": "Quero saber mais" }'
  const htmlSnippet = `<form action="${url}" method="POST">
  <input name="nome" placeholder="Seu nome" required>
  <input name="email" type="email" placeholder="Seu e-mail">
  <input name="telefone" placeholder="Seu WhatsApp">
  <textarea name="mensagem" placeholder="Mensagem"></textarea>
  <!-- Para onde a pessoa volta depois de enviar (opcional) -->
  <input type="hidden" name="_redirect" value="https://seusite.com/obrigado">
  <button type="submit">Enviar</button>
</form>`
  const fetchSnippet = `fetch("${url}", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    nome: "Maria Souza",
    email: "maria@exemplo.com",
    telefone: "11999990000",
    mensagem: "Quero saber mais",
  }),
}).then((r) => r.json()).then(console.log)`
  const curlSnippet = `curl -X POST "${url}" \\
  -H "Content-Type: application/json" \\
  -d '${sample}'`

  return (
    <div className="mt-3 border-t border-border/20 pt-3">
      <div className="flex flex-wrap items-center gap-1">
        <button type="button" onClick={() => togglePanel('campos')} className={tabClass(panel === 'campos')} aria-expanded={panel === 'campos'}>
          {panel === 'campos' ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />} Campos
        </button>
        <button type="button" onClick={() => togglePanel('envios')} className={tabClass(panel === 'envios')} aria-expanded={panel === 'envios'}>
          {panel === 'envios' ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />} Últimos envios
        </button>
        <button type="button" onClick={() => togglePanel('exemplos')} className={tabClass(panel === 'exemplos')} aria-expanded={panel === 'exemplos'}>
          {panel === 'exemplos' ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />} Exemplos de uso
        </button>
        <Button type="button" size="sm" variant="outline" className="ml-auto gap-1.5 text-xs" disabled={testing || !webhook.is_active} onClick={() => void runTest()}>
          {testing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />} Enviar teste
        </Button>
      </div>

      {testResult && (
        <div role="status" className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-border/30 bg-muted/5 px-3 py-2 text-xs">
          <StatusBadge status={testResult.status} />
          <span className="text-foreground/80">{testResult.message}</span>
          {testResult.contact_id && (
            <Link href={`/leads/${testResult.contact_id}`} className="text-brand-light hover:underline">Abrir o lead</Link>
          )}
        </div>
      )}

      {panel === 'campos' && (
        <div className="mt-3 space-y-3">
          <p className="text-[11px] text-muted-foreground">
            O WeNorth CRM já reconhece nome, e-mail, telefone, empresa, cargo, valor, produto e mensagem pelo nome do campo. Use esta lista só
            para dizer onde vai um campo que ele não reconhece, ou para trocar o destino de um campo. O que você mapear aqui vale mais que o
            reconhecimento automático. Todas as respostas, mapeadas ou não, ficam guardadas no histórico do negócio.
          </p>
          {loading && !loaded ? (
            <p className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Carregando...</p>
          ) : (
            <>
              <datalist id={`seen-${webhook.id}`}>
                {seenKeys.map((k) => <option key={k} value={k} />)}
              </datalist>
              {rows.length === 0 && <p className="text-xs text-muted-foreground">Nenhum campo mapeado. O reconhecimento automático está valendo.</p>}
              <ul className="space-y-2">
                {rows.map((r) => (
                  <li key={r.id} className="grid grid-cols-1 items-center gap-2 sm:grid-cols-[1fr_1fr_auto]">
                    <div>
                      <input
                        className={inputClass}
                        list={`seen-${webhook.id}`}
                        placeholder="Campo do formulário"
                        aria-label="Campo do formulário"
                        value={r.from}
                        maxLength={200}
                        onChange={(e) => setRows((prev) => prev.map((x) => (x.id === r.id ? { ...x, from: e.target.value } : x)))}
                      />
                    </div>
                    <Select
                      items={itemsWithSaved}
                      value={r.to || null}
                      onValueChange={(value) => {
                        if (typeof value === 'string') setRows((prev) => prev.map((x) => (x.id === r.id ? { ...x, to: value } : x)))
                      }}
                    >
                      <SelectTrigger size="sm" aria-label="Campo do CRM" className="w-full">
                        <SelectValue placeholder="Campo do CRM" />
                      </SelectTrigger>
                      <SelectContent>
                        {itemsWithSaved.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
                      </SelectContent>
                    </Select>
                    <button
                      type="button"
                      onClick={() => setRows((prev) => prev.filter((x) => x.id !== r.id))}
                      aria-label="Remover linha"
                      title="Remover linha"
                      className="justify-self-end rounded-md p-2 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </li>
                ))}
              </ul>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="gap-1.5 text-xs"
                  disabled={rows.length >= 50}
                  onClick={() => { setRows((prev) => [...prev, { id: nextId, from: '', to: '' }]); setNextId((n) => n + 1) }}
                >
                  <Plus className="h-3.5 w-3.5" /> Adicionar campo
                </Button>
                <Button type="button" size="sm" className="gap-1.5 text-xs" disabled={saving} onClick={() => void saveMap()}>
                  {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Salvar campos
                </Button>
              </div>
            </>
          )}
        </div>
      )}

      {panel === 'envios' && (
        <div className="mt-3">
          {loading && !loaded ? (
            <p className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Carregando...</p>
          ) : submissions.length === 0 ? (
            <p className="text-xs text-muted-foreground">Nenhum envio recebido ainda. Use “Enviar teste” ou copie um dos exemplos.</p>
          ) : (
            <ul className="divide-y divide-border/20 rounded-lg border border-border/30">
              {submissions.map((s) => {
                const open = openSubmission === s.id
                return (
                  <li key={s.id} className="px-3 py-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => setOpenSubmission(open ? null : s.id)}
                        aria-expanded={open}
                        aria-label={open ? 'Esconder respostas' : 'Ver respostas'}
                        className="rounded p-0.5 text-muted-foreground hover:bg-muted/10"
                      >
                        {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                      </button>
                      <span className="text-muted-foreground" title={fmt.dateTime(s.received_at)}>{fmt.dateTime(s.received_at)}</span>
                      <StatusBadge status={s.status} />
                      {s.contact_id ? (
                        <Link href={`/leads/${s.contact_id}`} className="text-brand-light hover:underline">{s.contact_name ?? 'Ver lead'}</Link>
                      ) : null}
                      <span className="ml-auto text-[11px] text-muted-foreground">{s.answers.length} {s.answers.length === 1 ? 'resposta' : 'respostas'}</span>
                    </div>
                    {s.error_message && s.status !== 'lead_criado' && s.status !== 'lead_existente' && (
                      <p className="mt-1 pl-6 text-[11px] text-muted-foreground">{s.error_message}</p>
                    )}
                    {open && (
                      <dl className="mt-2 space-y-1 pl-6 text-xs">
                        {s.answers.length === 0 && <p className="text-muted-foreground">Nenhuma resposta lida neste envio.</p>}
                        {s.answers.map((a, i) => (
                          <div key={`${a.key}-${i}`} className="grid grid-cols-1 gap-0.5 sm:grid-cols-[minmax(0,14rem)_1fr] sm:gap-3">
                            <dt className="break-words text-muted-foreground">{a.label}</dt>
                            <dd className="whitespace-pre-wrap break-words text-foreground/90">{a.value}</dd>
                          </div>
                        ))}
                        {Object.keys(s.utm).length > 0 && (
                          <p className="pt-1 text-[11px] text-muted-foreground">
                            Origem: {Object.entries(s.utm).map(([k, v]) => `${k}=${v}`).join(' · ')}
                          </p>
                        )}
                      </dl>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      )}

      {panel === 'exemplos' && (
        <div className="mt-3 space-y-4">
          <p className="text-[11px] text-muted-foreground">
            A mesma URL aceita JSON, formulário HTML (urlencoded ou multipart) e texto. Nenhum token é necessário: a chave está na URL, então
            trate-a como segredo e gere outra se ela vazar.
          </p>
          <CopyBlock title="Formulário HTML" code={htmlSnippet} />
          <CopyBlock title="fetch (JavaScript)" code={fetchSnippet} />
          <CopyBlock title="curl" code={curlSnippet} />
        </div>
      )}
    </div>
  )
}
