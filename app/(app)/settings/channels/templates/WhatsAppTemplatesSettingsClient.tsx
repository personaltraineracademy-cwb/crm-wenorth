'use client'

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from 'react'
import Link from 'next/link'
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Languages,
  Loader2,
  MessageSquareText,
  RefreshCw,
  Send,
  Sparkles,
  XCircle,
} from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import {
  createWhatsappTemplate,
  listWhatsappTemplateManagerItems,
  type WhatsappTemplateErrorReason,
  type WhatsappTemplateManagerItem,
} from '@/lib/actions/whatsapp-templates'
import { cn } from '@/lib/utils'
import { useFormatters } from '@/components/providers/workspace-locale-provider'

type TemplateCategory = 'UTILITY' | 'MARKETING' | 'AUTHENTICATION'

type Props = {
  initialError: string | null
  initialReason?: WhatsappTemplateErrorReason | null
  initialTemplates: WhatsappTemplateManagerItem[]
}

const ERROR_TITLES: Record<WhatsappTemplateErrorReason, string> = {
  forbidden: 'Acesso restrito',
  load_failed: 'Não foi possível carregar os modelos',
  not_connected: 'Conecte o WhatsApp oficial primeiro',
}

const CATEGORY_OPTIONS: Array<{ description: string; label: string; value: TemplateCategory }> = [
  {
    description: 'Para suporte, propostas, atualizações de pedido e atendimento já esperado pelo cliente.',
    label: 'Utilidade',
    value: 'UTILITY',
  },
  {
    description: 'Para campanhas, ofertas, novidades e mensagens comerciais proativas.',
    label: 'Marketing',
    value: 'MARKETING',
  },
  {
    description: 'Para códigos de acesso e verificação de identidade.',
    label: 'Autenticação',
    value: 'AUTHENTICATION',
  },
]

const LANGUAGE_OPTIONS = [
  { label: 'Português (Brasil)', value: 'pt_BR' },
  { label: 'Inglês (EUA)', value: 'en_US' },
  { label: 'Espanhol (Espanha)', value: 'es_ES' },
]

const CATEGORY_ITEMS = CATEGORY_OPTIONS.map(({ label, value }) => ({ label, value }))

function isTemplateCategory(value: unknown): value is TemplateCategory {
  return value === 'UTILITY' || value === 'MARKETING' || value === 'AUTHENTICATION'
}

const TEMPLATE_STATUS_POLL_INTERVAL_MS = 30_000

function toTemplateName(value: string) {
  return value
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 512)
}

function getPlaceholderIndexes(text: string) {
  const matches = Array.from(text.matchAll(/\{\{\s*(\d+)\s*\}\}/g))
  return Array.from(new Set(matches.map((match) => Number(match[1])))).sort((a, b) => a - b)
}

function renderWithSamples(text: string, samples: string[]) {
  return text.replace(/\{\{\s*(\d+)\s*\}\}/g, (_match, n: string) => {
    const value = samples[Number(n) - 1]?.trim()
    return value || `{{${n}}}`
  })
}

function isTemplateInReview(status: string | null) {
  return status === 'PENDING' || status === 'IN_APPEAL'
}

function statusMeta(status: string | null) {
  switch (status) {
    case 'APPROVED':
      return { icon: CheckCircle2, label: 'Aprovado', tone: 'success' as const }
    case 'PENDING':
    case 'IN_APPEAL':
      return { icon: Clock, label: 'Em análise', tone: 'warning' as const }
    case 'REJECTED':
    case 'PAUSED':
    case 'DISABLED':
      return { icon: XCircle, label: 'Precisa revisar', tone: 'destructive' as const }
    default:
      return { icon: AlertCircle, label: status ? 'Outro status' : 'Sem status', tone: 'secondary' as const }
  }
}

function TemplateStatusBadge({ status }: { status: string | null }) {
  const meta = statusMeta(status)
  const Icon = meta.icon
  return (
    <Badge variant={meta.tone} className="h-6">
      <Icon className="h-3 w-3" />
      {meta.label}
    </Badge>
  )
}

function StatCard({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-2xl border border-[rgb(var(--pf-line)/0.10)] bg-[rgb(var(--pf-line)/0.04)] px-4 py-3 shadow-[0_12px_32px_rgba(0,0,0,0.14)]">
      <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate">{label}</p>
      <p className="mt-1 text-2xl font-bold text-geyser">{value}</p>
    </div>
  )
}

export function WhatsAppTemplatesSettingsClient({ initialError, initialReason, initialTemplates }: Props) {
  const fmt = useFormatters()
  const [templates, setTemplates] = useState(initialTemplates)
  const [error, setError] = useState(initialError)
  const [errorReason, setErrorReason] = useState<WhatsappTemplateErrorReason | null>(initialReason ?? null)
  const [isPending, startTransition] = useTransition()
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null)
  const refreshInFlightRef = useRef(false)

  const [name, setName] = useState('follow_up_cliente')
  const [category, setCategory] = useState<TemplateCategory>('UTILITY')
  const [language, setLanguage] = useState('pt_BR')
  const [headerText, setHeaderText] = useState('')
  const [bodyText, setBodyText] = useState('Olá, {{1}}! Tudo bem? Posso ajudar com a sua solicitação?')
  const [footerText, setFooterText] = useState('Equipe WeNorth CRM')
  const [buttonText, setButtonText] = useState('Responder')
  const [bodySamples, setBodySamples] = useState<string[]>(['Maria'])
  const [headerSamples, setHeaderSamples] = useState<string[]>([])

  const bodyPlaceholders = useMemo(() => getPlaceholderIndexes(bodyText), [bodyText])
  const headerPlaceholders = useMemo(() => getPlaceholderIndexes(headerText), [headerText])
  const selectedCategory = CATEGORY_OPTIONS.find((option) => option.value === category) ?? CATEGORY_OPTIONS[0]
  const selectedLanguage = LANGUAGE_OPTIONS.find((option) => option.value === language) ?? LANGUAGE_OPTIONS[0]

  const counts = useMemo(() => {
    return {
      approved: templates.filter((template) => template.status === 'APPROVED').length,
      pending: templates.filter((template) => isTemplateInReview(template.status)).length,
      total: templates.length,
    }
  }, [templates])

  const hasTemplatesInReview = useMemo(() => templates.some((template) => isTemplateInReview(template.status)), [templates])

  useEffect(() => {
    setBodySamples((prev) => bodyPlaceholders.map((index) => prev[index - 1] ?? ''))
  }, [bodyPlaceholders])

  useEffect(() => {
    setHeaderSamples((prev) => headerPlaceholders.map((index) => prev[index - 1] ?? ''))
  }, [headerPlaceholders])

  const refreshTemplates = useCallback(async (showToast = true) => {
    if (refreshInFlightRef.current) return

    refreshInFlightRef.current = true
    setIsRefreshing(true)

    try {
      const result = await listWhatsappTemplateManagerItems()

      if (result.error) {
        setError(result.error)
        setErrorReason(result.reason ?? 'load_failed')
        if (showToast) toast.error(result.error)
        return
      }

      setError(null)
      setErrorReason(null)
      setTemplates(result.data ?? [])
      setLastSyncedAt(new Date())
      if (showToast) toast.success('Modelos atualizados')
    } catch {
      if (showToast) toast.error('Não foi possível atualizar os modelos agora.')
    } finally {
      refreshInFlightRef.current = false
      setIsRefreshing(false)
    }
  }, [])

  useEffect(() => {
    if (!hasTemplatesInReview) return

    const pollTemplateStatus = () => {
      if (document.visibilityState === 'visible') {
        void refreshTemplates(false)
      }
    }

    const intervalId = window.setInterval(pollTemplateStatus, TEMPLATE_STATUS_POLL_INTERVAL_MS)
    return () => window.clearInterval(intervalId)
  }, [hasTemplatesInReview, refreshTemplates])

  function handleNameChange(value: string) {
    setName(toTemplateName(value))
  }

  function handleSubmit() {
    startTransition(async () => {
      const result = await createWhatsappTemplate({
        bodySamples,
        bodyText,
        buttonText,
        category,
        footerText,
        headerSamples,
        headerText,
        language,
        name,
      })

      if (result.error) {
        toast.error(result.error)
        return
      }

      toast.success('Modelo enviado para análise da Meta.')
      await refreshTemplates(false)
    })
  }

  const previewHeader = renderWithSamples(headerText, headerSamples)
  const previewBody = renderWithSamples(bodyText, bodySamples)

  if (error && templates.length === 0) {
    return (
      <div className="space-y-6">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="sm" render={<Link href="/settings/channels" />}>
            <ArrowLeft className="h-4 w-4" /> Voltar
          </Button>
        </div>
        <div className="rounded-[28px] border border-amber-500/20 bg-amber-500/10 p-8">
          <div className="flex max-w-2xl items-start gap-4">
            <AlertCircle className="mt-1 h-6 w-6 shrink-0 text-amber-700 dark:text-amber-300" />
            <div>
              <h1 className="text-2xl font-bold text-geyser">{ERROR_TITLES[errorReason ?? 'load_failed']}</h1>
              <p className="mt-2 text-sm leading-6 text-slate">{error}</p>
              {errorReason === 'load_failed' ? (
                <Button className="mt-5" onClick={() => void refreshTemplates()} disabled={isRefreshing}>
                  {isRefreshing && <Loader2 className="h-4 w-4 animate-spin" />}
                  Tentar de novo
                </Button>
              ) : errorReason === 'not_connected' ? (
                <Button className="mt-5" render={<Link href="/settings/channels" />}>
                  Ir para canais
                </Button>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <Button variant="ghost" size="sm" className="mb-3" render={<Link href="/settings/channels" />}>
            <ArrowLeft className="h-4 w-4" /> Canais
          </Button>
          <h1 className="text-2xl font-bold tracking-[-0.02em] text-geyser">Modelos do WhatsApp</h1>
          <p className="mt-1 max-w-2xl text-sm leading-6 text-slate">
            Crie modelos aprovados para reabrir conversas fora da janela de 24h sem sair do WeNorth CRM.
          </p>
        </div>
        <div className="flex flex-col items-start gap-2 sm:items-end">
          <Button variant="outline" onClick={() => refreshTemplates()} disabled={isRefreshing}>
            {isRefreshing ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            Atualizar status
          </Button>
          {hasTemplatesInReview ? (
            <p className="max-w-xs text-xs leading-5 text-slate sm:text-right">
              Acompanhando a aprovação automaticamente a cada 30 segundos.
            </p>
          ) : lastSyncedAt ? (
            <p className="max-w-xs text-xs leading-5 text-slate sm:text-right">
              Última atualização: {fmt.time(lastSyncedAt)}
            </p>
          ) : null}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <StatCard label="Total" value={counts.total} />
        <StatCard label="Aprovados" value={counts.approved} />
        <StatCard label="Em análise" value={counts.pending} />
      </div>

      <section className="overflow-hidden rounded-[28px] border border-[rgb(var(--pf-line)/0.10)] bg-[rgb(var(--pf-bg-soft))] shadow-2xl shadow-black/20">
        <div className="border-b border-[rgb(var(--pf-line)/0.08)] bg-[rgb(var(--pf-line)/0.03)] px-6 py-4">
          <div className="flex items-center gap-2 text-sm text-slate">
            <span>Modelos de mensagem</span>
            <span>/</span>
            <strong className="text-geyser">Criar modelo</strong>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:min-h-[680px] lg:grid-cols-[260px_minmax(0,1fr)_330px]">
          <aside className="border-b border-[rgb(var(--pf-line)/0.08)] bg-[rgb(var(--pf-surface))] p-5 lg:border-b-0 lg:border-r">
            <div className="space-y-4">
              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-geyser">Nome do modelo</Label>
                <Input
                  value={name}
                  onChange={(event) => handleNameChange(event.target.value)}
                  placeholder="follow_up_cliente"
                />
                <p className="text-[11px] leading-4 text-slate">Use letras minúsculas, números e _ (sublinhado).</p>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-geyser">Categoria do modelo</Label>
                <Select
                  items={CATEGORY_ITEMS}
                  value={category}
                  onValueChange={(value) => {
                    if (isTemplateCategory(value)) setCategory(value)
                  }}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CATEGORY_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-[11px] leading-4 text-slate">{selectedCategory.description}</p>
              </div>

              <div className="space-y-2">
                <Label className="text-xs font-bold text-geyser">Idioma</Label>
                <div className="rounded-xl border border-brand-light/20 bg-brand-light/10 px-3 py-2 text-sm font-semibold text-brand-light">
                  {selectedLanguage.label}
                </div>
                <Select
                  items={LANGUAGE_OPTIONS}
                  value={language}
                  onValueChange={(value) => {
                    if (typeof value === 'string' && value) setLanguage(value)
                  }}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {LANGUAGE_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-[11px] leading-4 text-slate">
                  Para outro idioma, escolha o idioma acima e envie uma versão separada.
                </p>
              </div>

              <div className="rounded-2xl border border-brand-light/15 bg-brand-light/5 p-3">
                <div className="flex items-start gap-2">
                  <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-brand-light" />
                  <p className="text-xs leading-5 text-slate">
                    Dica: comece com modelos curtos. A Meta aprova melhor mensagens claras,
                    sem promessas exageradas e com contexto de atendimento.
                  </p>
                </div>
              </div>
            </div>
          </aside>

          <div className="bg-[rgb(var(--pf-bg-soft))] p-4 sm:p-6">
            <div className="mb-5 flex flex-col gap-3 border-b border-[rgb(var(--pf-line)/0.08)] pb-5 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <h2 className="break-all text-xl font-bold tracking-[-0.03em] text-geyser sm:text-2xl">
                  {name || 'novo_modelo'} · {selectedLanguage.label}
                </h2>
                <p className="mt-1 text-sm text-slate">
                  A aprovação da Meta pode levar de alguns minutos a 24 horas.
                </p>
              </div>
              <Button
                onClick={handleSubmit}
                disabled={isPending || !name || !bodyText.trim()}
              >
                {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                Enviar para análise
              </Button>
            </div>

            <div className="space-y-5">
              <div className="space-y-1.5">
                <Label className="text-sm font-bold text-geyser">
                  Cabeçalho <span className="font-medium text-slate">(opcional)</span>
                </Label>
                <div className="relative">
                  <Input
                    value={headerText}
                    onChange={(event) => setHeaderText(event.target.value.slice(0, 60))}
                    className="pr-16"
                    placeholder="Digite o cabeçalho do modelo"
                  />
                  <span className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md bg-surface-strong px-2 py-1 text-xs font-bold text-geyser">
                    {headerText.length}/60
                  </span>
                </div>
              </div>

              {headerPlaceholders.map((placeholder, index) => (
                <div key={placeholder} className="space-y-1.5">
                  <Label className="text-xs font-bold text-geyser">Exemplo do cabeçalho {`{{${placeholder}}}`}</Label>
                  <Input
                    value={headerSamples[index] ?? ''}
                    onChange={(event) =>
                      setHeaderSamples((prev) => prev.map((item, itemIndex) => (itemIndex === index ? event.target.value : item)))
                    }
                    placeholder="Ex.: Maria"
                  />
                </div>
              ))}

              <div className="space-y-1.5">
                <Label className="text-sm font-bold text-geyser">Mensagem</Label>
                <Textarea
                  value={bodyText}
                  onChange={(event) => setBodyText(event.target.value.slice(0, 1024))}
                  className="min-h-[190px]"
                  placeholder="Mensagem de texto"
                />
                <div className="flex justify-between text-[11px] text-slate">
                  <span>Use variáveis como {'{{1}}'} para personalizar.</span>
                  <span>{bodyText.length}/1024</span>
                </div>
              </div>

              {bodyPlaceholders.map((placeholder, index) => (
                <div key={placeholder} className="space-y-1.5">
                  <Label className="text-xs font-bold text-geyser">Exemplo da variável {`{{${placeholder}}}`}</Label>
                  <Input
                    value={bodySamples[index] ?? ''}
                    onChange={(event) =>
                      setBodySamples((prev) => prev.map((item, itemIndex) => (itemIndex === index ? event.target.value : item)))
                    }
                    placeholder={placeholder === 1 ? 'Ex.: Maria' : 'Ex.: proposta comercial'}
                  />
                </div>
              ))}

              <div className="space-y-1.5">
                <Label className="text-sm font-bold text-geyser">
                  Rodapé <span className="font-medium text-slate">(opcional)</span>
                </Label>
                <Input
                  value={footerText}
                  onChange={(event) => setFooterText(event.target.value.slice(0, 60))}
                  placeholder="Texto do rodapé"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-sm font-bold text-geyser">
                  Botão <span className="font-medium text-slate">(opcional)</span>
                </Label>
                <Input
                  value={buttonText}
                  onChange={(event) => setButtonText(event.target.value.slice(0, 25))}
                  placeholder="Ex.: Responder"
                />
                <p className="text-xs leading-5 text-slate">
                  Por enquanto, o WeNorth CRM cria um botão de resposta rápida.
                </p>
              </div>
            </div>
          </div>

          <aside className="border-t border-[rgb(var(--pf-line)/0.08)] bg-[rgb(var(--pf-surface))] p-5 lg:border-l lg:border-t-0">
            <div className="sticky top-4 space-y-4">
              <div className="flex items-center justify-between">
                <p className="text-sm font-bold text-geyser">Pré-visualização</p>
                <Badge variant="secondary">
                  <MessageSquareText className="h-3 w-3" />
                  WhatsApp
                </Badge>
              </div>

              <div className="rounded-[28px] border border-[rgb(var(--pf-line)/0.10)] bg-[rgb(var(--pf-bunker))] p-4 shadow-inner">
                <div className="rounded-[22px] bg-[#075e54] px-4 py-3 text-white">
                  <div className="flex items-center gap-2">
                    <img src="/brand/wenorth-icon.svg" alt="WeNorth CRM" className="h-8 w-8 rounded-full object-cover" />
                    <div>
                      <p className="text-sm font-bold">WeNorth CRM</p>
                      <p className="text-[11px] text-ink/70">online</p>
                    </div>
                  </div>
                </div>

                <div className="min-h-[300px] bg-[radial-gradient(circle_at_1px_1px,rgb(var(--pf-line)/0.10)_1px,transparent_0)] p-4 [background-size:18px_18px]">
                  <div className="max-w-[92%] rounded-2xl rounded-tl-sm border border-[rgb(var(--pf-line)/0.08)] bg-[rgb(var(--pf-surface-elevated))] p-3 shadow-sm">
                    {previewHeader && <p className="mb-1 text-sm font-bold text-geyser">{previewHeader}</p>}
                    <p className="whitespace-pre-wrap text-sm leading-5 text-geyser">
                      {previewBody || 'Digite sua mensagem para visualizar o modelo.'}
                    </p>
                    {footerText && <p className="mt-2 text-xs text-slate">{footerText}</p>}
                    <p className="mt-1 text-right text-[10px] text-slate">agora</p>
                  </div>

                  {buttonText && (
                    <div className="mt-2 max-w-[92%] rounded-xl border border-brand-light/15 bg-[rgb(var(--pf-surface-elevated))] px-3 py-2 text-center text-sm font-semibold text-brand-light shadow-sm">
                      {buttonText}
                    </div>
                  )}
                </div>
              </div>

              <div className="rounded-2xl border border-[rgb(var(--pf-line)/0.10)] bg-[rgb(var(--pf-line)/0.04)] p-4">
                <div className="mb-3 flex items-center gap-2">
                  <Languages className="h-4 w-4 text-slate" />
                  <p className="text-sm font-bold text-geyser">Modelos existentes</p>
                </div>
                {templates.length === 0 ? (
                  <p className="text-xs leading-5 text-slate">
                    Nenhum modelo criado ainda. Envie o primeiro para análise da Meta.
                  </p>
                ) : (
                  <div className="max-h-[240px] space-y-2 overflow-y-auto pr-1">
                    {templates.map((template) => (
                      <div
                        key={`${template.name}-${template.language}`}
                        className={cn(
                          'rounded-xl border border-[rgb(var(--pf-line)/0.08)] bg-[rgb(var(--pf-bg-soft))] p-3',
                          template.status === 'APPROVED' && 'border-emerald-500/20 bg-emerald-500/5'
                        )}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-bold text-geyser">{template.name}</p>
                            <p className="text-xs text-slate">{template.language}</p>
                          </div>
                          <TemplateStatusBadge status={template.status} />
                        </div>
                        {template.bodyText && (
                          <p className="mt-2 line-clamp-2 text-xs leading-5 text-slate">{template.bodyText}</p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </aside>
        </div>
      </section>
    </div>
  )
}
