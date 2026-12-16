'use client'

import { useState } from 'react'
import {
  AlertTriangle, ArrowUpRight, Check, Copy, ExternalLink, History, Key, Loader2, Pencil, Plus, RefreshCw, RotateCcw, Send, Trash2, Webhook,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { InboundWebhookExtras } from './InboundWebhookExtras'
import { useFormatters } from '@/components/providers/workspace-locale-provider'
import { createApiToken, deleteApiToken, revokeApiToken, type ApiTokenListItem } from '@/lib/actions/api-tokens'
import {
  createInboundWebhook, deleteInboundWebhook, regenerateInboundWebhookKey, updateInboundWebhook,
  type InboundWebhookListItem,
} from '@/lib/actions/inbound-webhooks'
import {
  createWebhookSubscription, deleteWebhookSubscription, listWebhookDeliveries, testWebhookSubscription, updateWebhookSubscription,
  type WebhookDeliveryItem, type WebhookSubscriptionListItem,
} from '@/lib/actions/webhook-subscriptions'
import { ALL_SCOPES, SCOPE_LABELS, type Scope } from '@/lib/api/scopes'
import { ALL_WEBHOOK_EVENTS, WEBHOOK_EVENT_LABELS, type WebhookEvent } from '@/lib/webhooks/events'

export interface PipelineOption {
  id: string
  name: string
  /** Só as etapas abertas (lead novo não entra em etapa de ganho/perda). */
  stages: { id: string; name: string }[]
}

export interface MemberOption {
  id: string
  name: string
}

interface Props {
  initialTokens: ApiTokenListItem[]
  initialInboundWebhooks: InboundWebhookListItem[]
  initialWebhooks: WebhookSubscriptionListItem[]
  pipelines: PipelineOption[]
  members: MemberOption[]
  loadError?: string | null
}

type Tab = 'tokens' | 'webhooks' | 'inbound'

const TABS: { id: Tab; label: string; icon: React.ElementType }[] = [
  { id: 'tokens', label: 'Tokens de API', icon: Key },
  { id: 'webhooks', label: 'Webhooks de saída', icon: Webhook },
  { id: 'inbound', label: 'Webhooks de entrada', icon: ArrowUpRight },
]

const NONE = '__none__'

const inputClass =
  'w-full rounded-lg border border-border/40 bg-background px-3 py-2 text-sm focus:border-brand-light/50 focus:outline-none focus:ring-1 focus:ring-brand-light/20'
const labelClass = 'mb-1.5 block text-xs font-semibold text-muted-foreground'
const iconButton = 'rounded-md p-2 text-muted-foreground disabled:opacity-50'

/** Só para avisar cedo no formulário; o servidor confere de novo (DNS incluído). */
function clientUrlProblem(raw: string): string | null {
  let url: URL
  try {
    url = new URL(raw.trim())
  } catch {
    return 'Informe uma URL completa, começando com https://.'
  }
  if (url.protocol !== 'https:') return 'A URL precisa começar com https://.'
  return null
}

function Badge({ tone, children }: { tone: 'ok' | 'muted' | 'danger' | 'warn'; children: React.ReactNode }) {
  const tones = {
    ok: 'bg-green-500/10 text-green-600',
    muted: 'bg-muted text-muted-foreground',
    danger: 'bg-destructive/10 text-destructive',
    warn: 'bg-amber-500/10 text-amber-600',
  }
  return <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${tones[tone]}`}>{children}</span>
}

/** Interruptor ativo/inativo acessível. */
function ToggleSwitch({
  checked, disabled, onChange, label,
}: { checked: boolean; disabled?: boolean; onChange: () => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onChange}
      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${
        checked ? 'bg-brand-light' : 'bg-muted-foreground/30'
      }`}
    >
      <span
        className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${
          checked ? 'translate-x-[18px]' : 'translate-x-0.5'
        }`}
      />
    </button>
  )
}

interface ConfirmState {
  title: string
  description: string
  confirmLabel: string
  destructive?: boolean
  action: () => Promise<void>
}

function ConfirmDialog({ state, onClose }: { state: ConfirmState | null; onClose: () => void }) {
  const [busy, setBusy] = useState(false)
  return (
    <Dialog open={state !== null} onOpenChange={(open) => { if (!open && !busy) onClose() }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{state?.title}</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">{state?.description}</p>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancelar</Button>
          <Button
            variant={state?.destructive ? 'destructive' : 'default'}
            disabled={busy}
            onClick={async () => {
              if (!state) return
              setBusy(true)
              try {
                await state.action()
              } finally {
                setBusy(false)
                onClose()
              }
            }}
          >
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {state?.confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      type="button"
      onClick={() => {
        navigator.clipboard.writeText(text).then(
          () => { setCopied(true); setTimeout(() => setCopied(false), 2000) },
          () => toast.error('Não foi possível copiar. Selecione o texto e copie manualmente.')
        )
      }}
      className="shrink-0 rounded-lg border border-border/40 p-2 hover:bg-muted/10"
      title={label}
      aria-label={label}
    >
      {copied ? <Check className="h-4 w-4 text-green-500" /> : <Copy className="h-4 w-4 text-muted-foreground" />}
    </button>
  )
}

function SecretBox({ value, warning, hint }: { value: string; warning: string; hint?: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4">
      <p className="mb-3 text-xs font-semibold text-amber-600">{warning}</p>
      <div className="flex items-center gap-2">
        <code className="dark-hues min-w-0 flex-1 break-all rounded-lg bg-zinc-900 px-3 py-2 font-mono text-xs text-green-400">{value}</code>
        <CopyButton text={value} label="Copiar" />
      </div>
      {hint && <p className="mt-2 text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  )
}

function DeliveryList({ items }: { items: WebhookDeliveryItem[] | 'loading' }) {
  const fmt = useFormatters()
  if (items === 'loading') {
    return (
      <p className="mt-3 flex items-center gap-2 text-[11px] text-muted-foreground">
        <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" /> Carregando entregas...
      </p>
    )
  }
  if (items.length === 0) {
    return <p className="mt-3 rounded-lg border border-dashed border-border/40 p-3 text-[11px] text-muted-foreground">Nenhuma entrega registrada ainda.</p>
  }
  return (
    <div className="mt-3">
      <p className="mb-1.5 text-[11px] font-semibold text-muted-foreground">Entregas recentes</p>
      <ul className="divide-y divide-border/20 rounded-lg border border-border/30">
        {items.map((d) => {
          const delivered = !d.error_message
          const label = d.event_type === 'test'
            ? 'Evento de teste'
            : d.event_type === 'webhook.auto_disabled'
              ? 'Desativação automática'
              : WEBHOOK_EVENT_LABELS[d.event_type as WebhookEvent] ?? d.event_type
          return (
            <li key={d.id} className="flex flex-col gap-0.5 px-3 py-2 text-[11px] sm:flex-row sm:items-start sm:justify-between sm:gap-3">
              <div className="min-w-0">
                <span className="font-medium text-foreground">{label}</span>
                {d.error_message && <p className="break-words text-destructive">{d.error_message}</p>}
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2 text-muted-foreground">
                {d.event_type !== 'webhook.auto_disabled' && (
                  <Badge tone={delivered ? 'ok' : 'danger'}>
                    {delivered ? `Entregue (${d.response_status})` : d.response_status ? `Falhou (${d.response_status})` : 'Falhou'}
                  </Badge>
                )}
                {d.attempt_count > 1 && <span>{d.attempt_count} tentativas</span>}
                <span title={fmt.dateTime(d.delivered_at)}>{fmt.relative(d.delivered_at)}</span>
              </div>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function SectionHeader({ title, description, action }: { title: string; description: string; action: React.ReactNode }) {
  return (
    <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <h2 className="text-sm font-semibold text-foreground">{title}</h2>
        <p className="text-xs text-muted-foreground">{description}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">{action}</div>
    </div>
  )
}

function EmptyState({ icon: Icon, title, text }: { icon: React.ElementType; title: string; text: string }) {
  return (
    <div className="rounded-xl border border-dashed border-border/40 p-8 text-center">
      <Icon className="mx-auto mb-3 h-8 w-8 text-muted-foreground/30" aria-hidden="true" />
      <p className="text-sm font-medium text-muted-foreground">{title}</p>
      <p className="mt-1 text-xs text-muted-foreground/70">{text}</p>
    </div>
  )
}

export function DeveloperSettingsClient({
  initialTokens, initialInboundWebhooks, initialWebhooks, pipelines, members, loadError,
}: Props) {
  const fmt = useFormatters()
  const [activeTab, setActiveTab] = useState<Tab>('tokens')
  const [confirm, setConfirm] = useState<ConfirmState | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  // ── Tokens ──────────────────────────────────────────────────────
  const [tokens, setTokens] = useState<ApiTokenListItem[]>(initialTokens)
  const [tokenOpen, setTokenOpen] = useState(false)
  const [tokenSaving, setTokenSaving] = useState(false)
  const [newToken, setNewToken] = useState<string | null>(null)
  const [tokenName, setTokenName] = useState('')
  const [selectedScopes, setSelectedScopes] = useState<Scope[]>([])
  const [expiresOn, setExpiresOn] = useState('')
  const [showRevoked, setShowRevoked] = useState(false)
  const today = fmt.today()

  function tokenStatus(t: ApiTokenListItem): { label: string; tone: 'ok' | 'danger' | 'warn' } {
    if (t.revoked_at) return { label: 'Revogado', tone: 'danger' }
    if (t.expires_at && new Date(t.expires_at).getTime() <= Date.now()) return { label: 'Expirado', tone: 'warn' }
    return { label: 'Ativo', tone: 'ok' }
  }

  function resetTokenForm() {
    setNewToken(null)
    setTokenName('')
    setSelectedScopes([])
    setExpiresOn('')
  }

  async function handleCreateToken() {
    if (!tokenName.trim()) return toast.error('Informe o nome do token.')
    if (!selectedScopes.length) return toast.error('Selecione pelo menos um escopo.')
    if (expiresOn && expiresOn < today) return toast.error('A data de validade precisa ser hoje ou uma data futura.')

    setTokenSaving(true)
    try {
      const res = await createApiToken({ name: tokenName.trim(), scopes: selectedScopes, expires_on: expiresOn || null })
      if (res.error || !res.token || !res.data) {
        toast.error(res.error ?? 'Não foi possível criar o token.')
        return
      }
      const created = res.data
      setNewToken(res.token)
      setTokens((prev) => [created, ...prev])
      toast.success('Token criado.')
    } finally {
      setTokenSaving(false)
    }
  }

  function askRevoke(t: ApiTokenListItem) {
    setConfirm({
      title: 'Revogar token?',
      description: `O token "${t.name}" para de funcionar na hora. Integrações que o usam vão receber 401. Isso não pode ser desfeito.`,
      confirmLabel: 'Revogar',
      destructive: true,
      action: async () => {
        const res = await revokeApiToken(t.id)
        if (res.error) { toast.error(res.error); return }
        setTokens((prev) => prev.map((x) => (x.id === t.id ? { ...x, revoked_at: new Date().toISOString() } : x)))
        toast.success('Token revogado.')
      },
    })
  }

  function askDeleteToken(t: ApiTokenListItem) {
    setConfirm({
      title: 'Excluir token?',
      description: `O token "${t.name}" será apagado e deixará de funcionar. Isso não pode ser desfeito.`,
      confirmLabel: 'Excluir',
      destructive: true,
      action: async () => {
        const res = await deleteApiToken(t.id)
        if (res.error) { toast.error(res.error); return }
        setTokens((prev) => prev.filter((x) => x.id !== t.id))
        toast.success('Token excluído.')
      },
    })
  }

  const visibleTokens = showRevoked ? tokens : tokens.filter((t) => !t.revoked_at)
  const revokedCount = tokens.length - tokens.filter((t) => !t.revoked_at).length

  // ── Webhooks de saída ───────────────────────────────────────────
  const [webhooks, setWebhooks] = useState<WebhookSubscriptionListItem[]>(initialWebhooks)
  const [webhookOpen, setWebhookOpen] = useState(false)
  const [webhookSaving, setWebhookSaving] = useState(false)
  const [webhookName, setWebhookName] = useState('')
  const [webhookUrl, setWebhookUrl] = useState('')
  const [webhookEvents, setWebhookEvents] = useState<WebhookEvent[]>([])
  const [newWebhookSecret, setNewWebhookSecret] = useState<string | null>(null)
  const [editingWebhookId, setEditingWebhookId] = useState<string | null>(null)
  const [testResults, setTestResults] = useState<Record<string, { ok: boolean; text: string }>>({})
  const [deliveries, setDeliveries] = useState<Record<string, WebhookDeliveryItem[] | 'loading'>>({})

  function resetWebhookForm() {
    setNewWebhookSecret(null)
    setEditingWebhookId(null)
    setWebhookName('')
    setWebhookUrl('')
    setWebhookEvents([])
  }

  function openEditWebhook(wh: WebhookSubscriptionListItem) {
    resetWebhookForm()
    setEditingWebhookId(wh.id)
    setWebhookName(wh.name)
    setWebhookUrl(wh.url)
    setWebhookEvents(wh.events.filter((e): e is WebhookEvent => (ALL_WEBHOOK_EVENTS as string[]).includes(e)))
    setWebhookOpen(true)
  }

  async function loadDeliveries(id: string) {
    setDeliveries((prev) => ({ ...prev, [id]: 'loading' }))
    const res = await listWebhookDeliveries(id)
    if (res.error || !res.data) {
      toast.error(res.error ?? 'Não foi possível carregar as entregas.')
      setDeliveries((prev) => { const next = { ...prev }; delete next[id]; return next })
      return
    }
    const list = res.data
    setDeliveries((prev) => ({ ...prev, [id]: list }))
  }

  function toggleDeliveries(id: string) {
    if (deliveries[id]) {
      setDeliveries((prev) => { const next = { ...prev }; delete next[id]; return next })
      return
    }
    void loadDeliveries(id)
  }

  async function handleCreateWebhook() {
    if (!webhookName.trim()) return toast.error('Informe o nome do webhook.')
    const urlProblem = clientUrlProblem(webhookUrl)
    if (urlProblem) return toast.error(urlProblem)
    if (!webhookEvents.length) return toast.error('Selecione pelo menos um evento.')

    setWebhookSaving(true)
    try {
      if (editingWebhookId) {
        const res = await updateWebhookSubscription(editingWebhookId, { name: webhookName.trim(), url: webhookUrl.trim(), events: webhookEvents })
        if (res.error || !res.data) { toast.error(res.error ?? 'Não foi possível alterar o webhook.'); return }
        const updated = res.data
        setWebhooks((prev) => prev.map((w) => (w.id === updated.id ? updated : w)))
        setWebhookOpen(false)
        resetWebhookForm()
        toast.success('Webhook alterado.')
        return
      }
      const res = await createWebhookSubscription({ name: webhookName.trim(), url: webhookUrl.trim(), events: webhookEvents })
      if (res.error || !res.data) {
        toast.error(res.error ?? 'Não foi possível criar o webhook.')
        return
      }
      const created = res.data
      setWebhooks((prev) => [created, ...prev])
      setNewWebhookSecret(res.rawSecret ?? null)
      toast.success('Webhook criado.')
    } finally {
      setWebhookSaving(false)
    }
  }

  async function handleToggleWebhook(wh: WebhookSubscriptionListItem) {
    setBusyId(wh.id)
    try {
      const res = await updateWebhookSubscription(wh.id, { is_active: !wh.is_active })
      if (res.error || !res.data) { toast.error(res.error ?? 'Não foi possível alterar o webhook.'); return }
      const updated = res.data
      setWebhooks((prev) => prev.map((w) => (w.id === wh.id ? updated : w)))
      toast.success(updated.is_active ? 'Webhook ativado.' : 'Webhook desativado.')
    } finally {
      setBusyId(null)
    }
  }

  async function handleTestWebhook(wh: WebhookSubscriptionListItem) {
    setBusyId(wh.id)
    try {
      const res = await testWebhookSubscription(wh.id)
      if (res.error || !res.data) { toast.error(res.error ?? 'Não foi possível testar o webhook.'); return }
      const r = res.data
      const text = r.success
        ? `Teste entregue: resposta ${r.response_status} em ${fmt.number(r.duration_ms)} ms.`
        : `Teste falhou${r.response_status ? ` (resposta ${r.response_status})` : ''}: ${r.error ?? 'sem detalhes'}`
      setTestResults((prev) => ({ ...prev, [wh.id]: { ok: r.success, text } }))
      setWebhooks((prev) => prev.map((w) => (w.id === wh.id ? { ...w, last_triggered_at: new Date().toISOString(), last_status_code: r.response_status } : w)))
      if (deliveries[wh.id]) void loadDeliveries(wh.id)
      if (r.success) toast.success('Evento de teste entregue.')
      else toast.error('O evento de teste não foi entregue.')
    } finally {
      setBusyId(null)
    }
  }

  function askDeleteWebhook(wh: WebhookSubscriptionListItem) {
    setConfirm({
      title: 'Excluir webhook?',
      description: `O webhook "${wh.name}" para de receber eventos. Isso não pode ser desfeito.`,
      confirmLabel: 'Excluir',
      destructive: true,
      action: async () => {
        const res = await deleteWebhookSubscription(wh.id)
        if (res.error) { toast.error(res.error); return }
        setWebhooks((prev) => prev.filter((w) => w.id !== wh.id))
        toast.success('Webhook excluído.')
      },
    })
  }

  // ── Webhooks de entrada ─────────────────────────────────────────
  const [inbound, setInbound] = useState<InboundWebhookListItem[]>(initialInboundWebhooks)
  const [inboundOpen, setInboundOpen] = useState(false)
  const [inboundSaving, setInboundSaving] = useState(false)
  const [inboundName, setInboundName] = useState('')
  const [inboundPipelineId, setInboundPipelineId] = useState<string | null>(pipelines[0]?.id ?? null)
  const [inboundStageId, setInboundStageId] = useState<string>(NONE)
  const [inboundOwnerId, setInboundOwnerId] = useState<string>(NONE)
  const [inboundTags, setInboundTags] = useState('')
  const [editingInboundId, setEditingInboundId] = useState<string | null>(null)

  const appUrl = typeof window !== 'undefined' ? window.location.origin : (process.env.NEXT_PUBLIC_APP_URL ?? '')

  const pipelineItems = pipelines.map((p) => ({ value: p.id, label: p.name }))
  const selectedPipeline = pipelines.find((p) => p.id === inboundPipelineId)
  const stageItems = [
    { value: NONE, label: 'Primeira etapa do funil' },
    ...(selectedPipeline?.stages ?? []).map((s) => ({ value: s.id, label: s.name })),
  ]
  const ownerItems = [
    { value: NONE, label: 'Dono do workspace' },
    ...members.map((m) => ({ value: m.id, label: m.name })),
  ]

  function resetInboundForm() {
    setEditingInboundId(null)
    setInboundName('')
    setInboundPipelineId(pipelines[0]?.id ?? null)
    setInboundStageId(NONE)
    setInboundOwnerId(NONE)
    setInboundTags('')
  }

  function openEditInbound(wh: InboundWebhookListItem) {
    resetInboundForm()
    setEditingInboundId(wh.id)
    setInboundName(wh.name)
    setInboundPipelineId(wh.pipeline_id ?? pipelines[0]?.id ?? null)
    setInboundStageId(wh.default_stage_id ?? NONE)
    setInboundOwnerId(wh.default_owner_id && members.some((m) => m.id === wh.default_owner_id) ? wh.default_owner_id : NONE)
    setInboundTags(wh.default_tags.join(', '))
    setInboundOpen(true)
  }

  async function handleCreateInbound() {
    if (!inboundName.trim()) return toast.error('Informe o nome do webhook.')
    if (!inboundPipelineId) return toast.error('Selecione um funil.')
    const tags = Array.from(new Set(inboundTags.split(',').map((t) => t.trim()).filter(Boolean)))

    setInboundSaving(true)
    try {
      const fields = {
        name: inboundName.trim(),
        pipeline_id: inboundPipelineId,
        default_stage_id: inboundStageId === NONE ? null : inboundStageId,
        default_owner_id: inboundOwnerId === NONE ? null : inboundOwnerId,
        default_tags: tags,
      }
      if (editingInboundId) {
        const res = await updateInboundWebhook(editingInboundId, fields)
        if (res.error || !res.data) { toast.error(res.error ?? 'Não foi possível alterar o webhook.'); return }
        const updated = res.data
        setInbound((prev) => prev.map((w) => (w.id === updated.id ? updated : w)))
        setInboundOpen(false)
        resetInboundForm()
        toast.success('Webhook de entrada alterado.')
        return
      }
      const res = await createInboundWebhook(fields)
      if (res.error || !res.data) { toast.error(res.error ?? 'Não foi possível criar o webhook.'); return }
      const created = res.data
      setInbound((prev) => [created, ...prev])
      setInboundOpen(false)
      resetInboundForm()
      toast.success('Webhook de entrada criado.')
    } finally {
      setInboundSaving(false)
    }
  }

  async function handleToggleInbound(wh: InboundWebhookListItem) {
    setBusyId(wh.id)
    try {
      const res = await updateInboundWebhook(wh.id, { is_active: !wh.is_active })
      if (res.error || !res.data) { toast.error(res.error ?? 'Não foi possível alterar o webhook.'); return }
      const updated = res.data
      setInbound((prev) => prev.map((w) => (w.id === wh.id ? updated : w)))
      toast.success(updated.is_active ? 'Webhook ativado.' : 'Webhook desativado.')
    } finally {
      setBusyId(null)
    }
  }

  function askRegenerate(wh: InboundWebhookListItem) {
    setConfirm({
      title: 'Gerar nova chave?',
      description: `A URL atual de "${wh.name}" para de funcionar na hora. Atualize a nova URL em todos os formulários e automações que enviam leads para ela.`,
      confirmLabel: 'Gerar nova chave',
      destructive: true,
      action: async () => {
        const res = await regenerateInboundWebhookKey(wh.id)
        if (res.error || !res.data) { toast.error(res.error ?? 'Não foi possível gerar a chave.'); return }
        const key = res.data.webhook_key
        setInbound((prev) => prev.map((w) => (w.id === wh.id ? { ...w, webhook_key: key } : w)))
        toast.success('Nova chave gerada. Copie a nova URL.')
      },
    })
  }

  function askDeleteInbound(wh: InboundWebhookListItem) {
    setConfirm({
      title: 'Excluir webhook de entrada?',
      description: `A URL de "${wh.name}" deixa de receber leads. Isso não pode ser desfeito.`,
      confirmLabel: 'Excluir',
      destructive: true,
      action: async () => {
        const res = await deleteInboundWebhook(wh.id)
        if (res.error) { toast.error(res.error); return }
        setInbound((prev) => prev.filter((w) => w.id !== wh.id))
        toast.success('Webhook excluído.')
      },
    })
  }

  return (
    <div className="min-w-0">
      {loadError && (
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {loadError}
        </div>
      )}

      {/* Abas: rolam na horizontal em telas estreitas */}
      <div role="tablist" className="-mx-1 mb-6 flex gap-1 overflow-x-auto border-b border-border/30 px-1">
        {TABS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            role="tab"
            aria-selected={activeTab === id}
            onClick={() => setActiveTab(id)}
            className={`flex shrink-0 items-center gap-2 whitespace-nowrap border-b-2 px-3 pb-3 pt-2 text-sm font-medium transition-colors ${
              activeTab === id ? 'border-brand-light text-brand-light' : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            <Icon className="h-4 w-4" aria-hidden="true" />
            {label}
          </button>
        ))}
      </div>

      {/* ── Tokens ── */}
      {activeTab === 'tokens' && (
        <section>
          <SectionHeader
            title="Tokens de API"
            description="Autenticam as chamadas à API (cabeçalho Authorization: Bearer). O token aparece uma única vez, na criação."
            action={
              <>
                {revokedCount > 0 && (
                  <Button variant="ghost" size="sm" className="text-xs" onClick={() => setShowRevoked((v) => !v)}>
                    {showRevoked ? 'Ocultar revogados' : `Mostrar revogados (${revokedCount})`}
                  </Button>
                )}
                <Button size="sm" className="gap-1.5 text-xs" onClick={() => { resetTokenForm(); setTokenOpen(true) }}>
                  <Plus className="h-3.5 w-3.5" /> Criar token
                </Button>
              </>
            }
          />

          {visibleTokens.length === 0 ? (
            <EmptyState icon={Key} title="Nenhum token ativo" text="Crie um token para integrar sistemas externos ao seu workspace." />
          ) : (
            <ul className="divide-y divide-border/20 overflow-hidden rounded-xl border border-border/30">
              {visibleTokens.map((t) => {
                const status = tokenStatus(t)
                return (
                  <li key={t.id} className={`flex flex-col gap-2 p-4 sm:flex-row sm:items-start sm:justify-between ${t.revoked_at ? 'opacity-60' : ''}`}>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="break-words text-sm font-medium text-foreground">{t.name}</span>
                        <Badge tone={status.tone}>{status.label}</Badge>
                      </div>
                      <div className="mt-2 flex flex-wrap gap-1">
                        {t.scopes.map((s) => (
                          <span key={s} className="rounded-md bg-brand-light/10 px-1.5 py-0.5 font-mono text-[10px] text-brand-light">{s}</span>
                        ))}
                      </div>
                      <p className="mt-2 text-[11px] text-muted-foreground">
                        Criado em {fmt.date(t.created_at)} · Último uso: {t.last_used_at ? fmt.relative(t.last_used_at) : 'nunca'} ·{' '}
                        {t.expires_at
                          ? `${status.label === 'Expirado' ? 'Expirou em' : 'Expira em'} ${fmt.date(t.expires_at)}`
                          : 'Sem data de validade'}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 sm:justify-end">
                      {!t.revoked_at && (
                        <button
                          type="button"
                          onClick={() => askRevoke(t)}
                          title="Revogar token"
                          aria-label={`Revogar token ${t.name}`}
                          className={`${iconButton} hover:bg-amber-500/10 hover:text-amber-600`}
                        >
                          <RotateCcw className="h-4 w-4" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => askDeleteToken(t)}
                        title="Excluir token"
                        aria-label={`Excluir token ${t.name}`}
                        className={`${iconButton} hover:bg-destructive/10 hover:text-destructive`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      )}

      {/* ── Webhooks de saída ── */}
      {activeTab === 'webhooks' && (
        <section>
          <SectionHeader
            title="Webhooks de saída"
            description="O WeNorth CRM avisa o seu sistema (POST em HTTPS, assinado com HMAC-SHA256) quando algo acontece no CRM."
            action={
              <Button size="sm" className="gap-1.5 text-xs" onClick={() => { resetWebhookForm(); setWebhookOpen(true) }}>
                <Plus className="h-3.5 w-3.5" /> Criar webhook
              </Button>
            }
          />

          {webhooks.length === 0 ? (
            <EmptyState icon={Webhook} title="Nenhum webhook de saída" text="Crie um webhook para receber eventos do CRM em outro sistema." />
          ) : (
            <ul className="space-y-3">
              {webhooks.map((wh) => {
                const test = testResults[wh.id]
                const busy = busyId === wh.id
                return (
                  <li key={wh.id} className="rounded-xl border border-border/30 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <span className="break-words text-sm font-medium text-foreground">{wh.name}</span>
                        <Badge tone={wh.is_active ? 'ok' : 'muted'}>{wh.is_active ? 'Ativo' : 'Inativo'}</Badge>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <ToggleSwitch
                          checked={wh.is_active}
                          disabled={busy}
                          onChange={() => handleToggleWebhook(wh)}
                          label={wh.is_active ? `Desativar ${wh.name}` : `Ativar ${wh.name}`}
                        />
                        <button
                          type="button"
                          onClick={() => openEditWebhook(wh)}
                          disabled={busy}
                          title="Editar webhook"
                          aria-label={`Editar ${wh.name}`}
                          className={`${iconButton} ml-1 hover:bg-muted/10 hover:text-foreground`}
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleDeliveries(wh.id)}
                          title="Ver entregas recentes"
                          aria-label={`Entregas de ${wh.name}`}
                          aria-expanded={!!deliveries[wh.id]}
                          className={`${iconButton} hover:bg-muted/10 hover:text-foreground ${deliveries[wh.id] ? 'text-foreground' : ''}`}
                        >
                          <History className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleTestWebhook(wh)}
                          disabled={busy}
                          title="Enviar evento de teste"
                          aria-label={`Testar ${wh.name}`}
                          className={`${iconButton} hover:bg-muted/10 hover:text-foreground`}
                        >
                          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => askDeleteWebhook(wh)}
                          disabled={busy}
                          title="Excluir webhook"
                          aria-label={`Excluir ${wh.name}`}
                          className={`${iconButton} hover:bg-destructive/10 hover:text-destructive`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                    <p className="mt-1 break-all font-mono text-xs text-muted-foreground">{wh.url}</p>
                    <div className="mt-2 flex flex-wrap gap-1">
                      {wh.events.map((ev) => (
                        <span key={ev} className="rounded-md bg-brand-light/10 px-1.5 py-0.5 text-[10px] font-medium text-brand-light">
                          {WEBHOOK_EVENT_LABELS[ev as WebhookEvent] ?? ev}
                        </span>
                      ))}
                    </div>
                    {wh.auto_disabled_reason && !wh.is_active && (
                      <p className="mt-2 flex items-start gap-1.5 rounded-lg bg-amber-500/5 p-2 text-[11px] text-amber-600">
                        <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
                        {wh.auto_disabled_reason}
                      </p>
                    )}
                    {test && (
                      <p className={`mt-2 text-[11px] ${test.ok ? 'text-green-600' : 'text-destructive'}`} role="status">{test.text}</p>
                    )}
                    {wh.last_triggered_at && (
                      <p className="mt-2 text-[11px] text-muted-foreground">
                        Último envio: {fmt.relative(wh.last_triggered_at)}
                        {wh.last_status_code ? ` · resposta ${wh.last_status_code}` : ' · sem resposta'}
                      </p>
                    )}
                    {deliveries[wh.id] && <DeliveryList items={deliveries[wh.id]} />}
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      )}

      {/* ── Webhooks de entrada ── */}
      {activeTab === 'inbound' && (
        <section>
          <SectionHeader
            title="Webhooks de entrada"
            description="Uma URL que recebe as respostas de qualquer formulário, guarda tudo e cria o lead no funil escolhido."
            action={
              <Button
                size="sm"
                className="gap-1.5 text-xs"
                disabled={pipelines.length === 0}
                onClick={() => { resetInboundForm(); setInboundOpen(true) }}
              >
                <Plus className="h-3.5 w-3.5" /> Criar webhook
              </Button>
            }
          />

          {pipelines.length === 0 && (
            <p className="mb-3 text-xs text-muted-foreground">Crie um funil antes de configurar um webhook de entrada.</p>
          )}

          {inbound.length === 0 ? (
            <EmptyState icon={ArrowUpRight} title="Nenhum webhook de entrada" text="Crie uma URL para receber leads de formulários ou plataformas externas." />
          ) : (
            <ul className="space-y-3">
              {inbound.map((wh) => {
                const url = `${appUrl}/api/v1/inbound/webhooks/${wh.webhook_key}`
                const pipeline = pipelines.find((p) => p.id === wh.pipeline_id)
                const stage = pipeline?.stages.find((s) => s.id === wh.default_stage_id)
                const owner = members.find((m) => m.id === wh.default_owner_id)
                const busy = busyId === wh.id
                return (
                  <li key={wh.id} className="rounded-xl border border-border/30 p-4">
                    <div className="mb-3 flex items-start justify-between gap-3">
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <span className="break-words text-sm font-medium text-foreground">{wh.name}</span>
                        <Badge tone={wh.is_active ? 'ok' : 'muted'}>{wh.is_active ? 'Ativo' : 'Inativo'}</Badge>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <ToggleSwitch
                          checked={wh.is_active}
                          disabled={busy}
                          onChange={() => handleToggleInbound(wh)}
                          label={wh.is_active ? `Desativar ${wh.name}` : `Ativar ${wh.name}`}
                        />
                        <button
                          type="button"
                          onClick={() => openEditInbound(wh)}
                          disabled={busy}
                          title="Editar webhook"
                          aria-label={`Editar ${wh.name}`}
                          className={`${iconButton} ml-1 hover:bg-muted/10 hover:text-foreground`}
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => askRegenerate(wh)}
                          disabled={busy}
                          title="Gerar nova chave"
                          aria-label={`Gerar nova chave para ${wh.name}`}
                          className={`${iconButton} hover:bg-amber-500/10 hover:text-amber-600`}
                        >
                          <RefreshCw className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => askDeleteInbound(wh)}
                          disabled={busy}
                          title="Excluir webhook"
                          aria-label={`Excluir ${wh.name}`}
                          className={`${iconButton} hover:bg-destructive/10 hover:text-destructive`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <code className="min-w-0 flex-1 break-all rounded-lg border border-border/20 bg-muted/10 px-3 py-2 font-mono text-xs text-foreground/80">
                        POST {url}
                      </code>
                      <CopyButton text={url} label="Copiar URL" />
                      <a
                        href="/developers/docs/inbound-leads"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="shrink-0 rounded-lg border border-border/40 p-2 hover:bg-muted/10"
                        title="Ver documentação"
                        aria-label="Ver documentação"
                      >
                        <ExternalLink className="h-4 w-4 text-muted-foreground" />
                      </a>
                    </div>
                    <p className="mt-2 text-[11px] text-muted-foreground">
                      Funil: {pipeline?.name ?? 'removido'} · Etapa: {stage?.name ?? 'primeira etapa'} · Responsável:{' '}
                      {owner?.name ?? 'dono do workspace'}
                      {wh.default_tags.length > 0 && ` · Etiquetas: ${wh.default_tags.join(', ')}`}
                    </p>
                    <InboundWebhookExtras
                      webhook={wh}
                      url={url}
                      onSaved={(updated) => setInbound((prev) => prev.map((w) => (w.id === updated.id ? updated : w)))}
                    />
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      )}

      {/* ── Criar token ── */}
      <Dialog open={tokenOpen} onOpenChange={(open) => { if (!open && !tokenSaving) { setTokenOpen(false); resetTokenForm() } }}>
        <DialogContent className="max-h-[90dvh] max-w-lg overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{newToken ? 'Token criado' : 'Criar token de API'}</DialogTitle>
          </DialogHeader>

          {newToken ? (
            <div className="space-y-4">
              <SecretBox value={newToken} warning="Copie agora: este token não será mostrado de novo." />
              <DialogFooter>
                <Button onClick={() => { setTokenOpen(false); resetTokenForm() }}>Fechar</Button>
              </DialogFooter>
            </div>
          ) : (
            <form
              className="space-y-5"
              onSubmit={(e) => { e.preventDefault(); void handleCreateToken() }}
            >
              <div>
                <label htmlFor="token-name" className={labelClass}>Nome do token</label>
                <input
                  id="token-name"
                  autoFocus
                  maxLength={100}
                  value={tokenName}
                  onChange={(e) => setTokenName(e.target.value)}
                  placeholder="Ex.: Integração do site"
                  className={inputClass}
                />
              </div>

              <fieldset>
                <div className="mb-1.5 flex items-center justify-between">
                  <legend className="text-xs font-semibold text-muted-foreground">Permissões (escopos)</legend>
                  <div className="flex gap-2 text-[11px]">
                    <button type="button" onClick={() => setSelectedScopes([...ALL_SCOPES])} className="text-brand-light hover:underline">
                      Selecionar todos
                    </button>
                    <span className="text-muted-foreground/60">·</span>
                    <button type="button" onClick={() => setSelectedScopes([])} className="text-muted-foreground hover:underline">
                      Limpar
                    </button>
                  </div>
                </div>
                <div className="grid max-h-56 grid-cols-1 gap-1 overflow-y-auto rounded-xl border border-border/30 p-2 sm:grid-cols-2">
                  {ALL_SCOPES.map((scope) => (
                    <label key={scope} className="flex cursor-pointer items-start gap-2 rounded-md px-2 py-1.5 hover:bg-muted/10">
                      <input
                        type="checkbox"
                        checked={selectedScopes.includes(scope)}
                        onChange={() =>
                          setSelectedScopes((prev) => (prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope]))
                        }
                        className="mt-0.5 h-3.5 w-3.5 accent-primary"
                      />
                      <span className="text-xs text-foreground">
                        {SCOPE_LABELS[scope]}
                        <span className="block font-mono text-[10px] text-muted-foreground">{scope}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>

              <div>
                <label htmlFor="token-expires" className={labelClass}>Válido até (opcional)</label>
                <input
                  id="token-expires"
                  type="date"
                  min={today}
                  value={expiresOn}
                  onChange={(e) => setExpiresOn(e.target.value)}
                  className={inputClass}
                />
                <p className="mt-1 text-[11px] text-muted-foreground">
                  Vale até o fim do dia escolhido, no fuso do workspace ({fmt.timezone}). Em branco, não vence.
                </p>
              </div>

              {(!tokenName.trim() || !selectedScopes.length) && (
                <p className="text-xs text-muted-foreground">
                  {!tokenName.trim() ? 'Dê um nome ao token' : 'Marque pelo menos uma permissão'} para poder criar.
                </p>
              )}

              <DialogFooter>
                <Button type="button" variant="outline" disabled={tokenSaving} onClick={() => { setTokenOpen(false); resetTokenForm() }}>
                  Cancelar
                </Button>
                <Button type="submit" disabled={tokenSaving || !tokenName.trim() || !selectedScopes.length}>
                  {tokenSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Criar token
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* ── Criar webhook de saída ── */}
      <Dialog open={webhookOpen} onOpenChange={(open) => { if (!open && !webhookSaving) { setWebhookOpen(false); resetWebhookForm() } }}>
        <DialogContent className="max-h-[90dvh] max-w-lg overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{newWebhookSecret ? 'Webhook criado' : editingWebhookId ? 'Editar webhook de saída' : 'Criar webhook de saída'}</DialogTitle>
          </DialogHeader>

          {newWebhookSecret ? (
            <div className="space-y-4">
              <SecretBox
                value={newWebhookSecret}
                warning="Copie o segredo agora: ele não será mostrado de novo."
                hint={<>Use-o para conferir a assinatura HMAC-SHA256 do cabeçalho <code>X-CRM-Signature</code>.</>}
              />
              <DialogFooter>
                <Button onClick={() => { setWebhookOpen(false); resetWebhookForm() }}>Fechar</Button>
              </DialogFooter>
            </div>
          ) : (
            <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void handleCreateWebhook() }}>
              <div>
                <label htmlFor="wh-name" className={labelClass}>Nome</label>
                <input
                  id="wh-name"
                  autoFocus
                  maxLength={100}
                  value={webhookName}
                  onChange={(e) => setWebhookName(e.target.value)}
                  placeholder="Ex.: Integração Zapier"
                  className={inputClass}
                />
              </div>
              <div>
                <label htmlFor="wh-url" className={labelClass}>URL (HTTPS)</label>
                <input
                  id="wh-url"
                  type="url"
                  inputMode="url"
                  value={webhookUrl}
                  onChange={(e) => setWebhookUrl(e.target.value)}
                  placeholder="https://hooks.exemplo.com/crm"
                  className={inputClass}
                />
                <p className="mt-1 text-[11px] text-muted-foreground">
                  Só endereços públicos com https. Redes internas e redirecionamentos são recusados.
                </p>
              </div>
              <fieldset>
                <div className="mb-1.5 flex items-center justify-between">
                  <legend className="text-xs font-semibold text-muted-foreground">Eventos</legend>
                  <button
                    type="button"
                    onClick={() => setWebhookEvents([...ALL_WEBHOOK_EVENTS])}
                    className="text-[11px] text-brand-light hover:underline"
                  >
                    Selecionar todos
                  </button>
                </div>
                <div className="grid max-h-56 grid-cols-1 gap-1 overflow-y-auto rounded-xl border border-border/30 p-2 sm:grid-cols-2">
                  {ALL_WEBHOOK_EVENTS.map((event) => (
                    <label key={event} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1 hover:bg-muted/10">
                      <input
                        type="checkbox"
                        checked={webhookEvents.includes(event)}
                        onChange={() =>
                          setWebhookEvents((prev) => (prev.includes(event) ? prev.filter((x) => x !== event) : [...prev, event]))
                        }
                        className="h-3.5 w-3.5 accent-primary"
                      />
                      <span className="text-[11px] text-foreground">{WEBHOOK_EVENT_LABELS[event]}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <DialogFooter>
                <Button type="button" variant="outline" disabled={webhookSaving} onClick={() => { setWebhookOpen(false); resetWebhookForm() }}>
                  Cancelar
                </Button>
                <Button type="submit" disabled={webhookSaving || !webhookName.trim() || !webhookUrl.trim() || !webhookEvents.length}>
                  {webhookSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {editingWebhookId ? 'Salvar' : 'Criar webhook'}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* ── Criar webhook de entrada ── */}
      <Dialog open={inboundOpen} onOpenChange={(open) => { if (!open && !inboundSaving) { setInboundOpen(false); resetInboundForm() } }}>
        <DialogContent className="max-h-[90dvh] max-w-md overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingInboundId ? 'Editar webhook de entrada' : 'Criar webhook de entrada'}</DialogTitle>
          </DialogHeader>
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void handleCreateInbound() }}>
            <div>
              <label htmlFor="in-name" className={labelClass}>Nome do webhook</label>
              <input
                id="in-name"
                autoFocus
                maxLength={100}
                value={inboundName}
                onChange={(e) => setInboundName(e.target.value)}
                placeholder="Ex.: Formulário do site"
                className={inputClass}
              />
            </div>
            <div>
              <span className={labelClass}>Funil de destino</span>
              <Select
                items={pipelineItems}
                value={inboundPipelineId}
                onValueChange={(value) => {
                  if (typeof value === 'string') {
                    setInboundPipelineId(value)
                    setInboundStageId(NONE)
                  }
                }}
              >
                <SelectTrigger size="sm" aria-label="Funil de destino" className="w-full">
                  <SelectValue placeholder="Selecione um funil" />
                </SelectTrigger>
                <SelectContent>
                  {pipelineItems.map((p) => <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <span className={labelClass}>Etapa inicial</span>
              <Select items={stageItems} value={inboundStageId} onValueChange={(value) => { if (typeof value === 'string') setInboundStageId(value) }}>
                <SelectTrigger size="sm" aria-label="Etapa inicial" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {stageItems.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <span className={labelClass}>Responsável pelos leads</span>
              <Select items={ownerItems} value={inboundOwnerId} onValueChange={(value) => { if (typeof value === 'string') setInboundOwnerId(value) }}>
                <SelectTrigger size="sm" aria-label="Responsável pelos leads" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ownerItems.map((m) => <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>)}
                </SelectContent>
              </Select>
              <p className="mt-1 text-[11px] text-muted-foreground">
                Se essa pessoa sair do workspace, os leads passam para o dono do workspace.
              </p>
            </div>
            <div>
              <label htmlFor="in-tags" className={labelClass}>Etiquetas (opcional)</label>
              <input
                id="in-tags"
                value={inboundTags}
                onChange={(e) => setInboundTags(e.target.value)}
                placeholder="Ex.: site, campanha-dezembro"
                className={inputClass}
              />
              <p className="mt-1 text-[11px] text-muted-foreground">Separe por vírgula. Etiquetas que não existem são criadas.</p>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" disabled={inboundSaving} onClick={() => { setInboundOpen(false); resetInboundForm() }}>
                Cancelar
              </Button>
              <Button type="submit" disabled={inboundSaving || !inboundName.trim() || !inboundPipelineId}>
                {inboundSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {editingInboundId ? 'Salvar' : 'Criar webhook'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog state={confirm} onClose={() => setConfirm(null)} />
    </div>
  )
}
