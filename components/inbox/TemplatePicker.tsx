'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, FileText, Loader2, Send } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { listWhatsappTemplates, sendWhatsappTemplate, type WhatsappTemplate } from '@/lib/actions/inbox'
import { toast } from 'sonner'

// Keep this inline: importing whatsapp-cloud.ts in a client component would pull Node crypto.
function renderTemplateBody(bodyText: string, params: string[]) {
  return bodyText.replace(/\{\{\s*(\d+)\s*\}\}/g, (_match, n: string) => params[Number(n) - 1] ?? `{{${n}}}`)
}

function getCategoryLabel(category: string | null) {
  switch (category) {
    case 'UTILITY':
      return 'Utilidade'
    case 'MARKETING':
      return 'Marketing'
    case 'AUTHENTICATION':
      return 'Autenticação'
    default:
      return category ?? 'Modelo'
  }
}

interface TemplatePickerProps {
  conversationId: string
  open: boolean
  onOpenChange: (open: boolean) => void
  onSent?: () => void
}

export function TemplatePicker({ conversationId, open, onOpenChange, onSent }: TemplatePickerProps) {
  const [loading, setLoading] = useState(true)
  const [templates, setTemplates] = useState<WhatsappTemplate[]>([])
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState<WhatsappTemplate | null>(null)
  const [params, setParams] = useState<string[]>([])
  const [sending, setSending] = useState(false)
  const [sendingTemplateKey, setSendingTemplateKey] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setSelected(null)
    setParams([])
    setError(null)
    setLoading(true)
    listWhatsappTemplates(conversationId)
      .then((res) => {
        if (res.error) setError(res.error)
        else setTemplates(res.data ?? [])
      })
      .catch(() => setError('Não foi possível carregar os modelos. Tente de novo.'))
      .finally(() => setLoading(false))
  }, [open, conversationId])

  const sendTemplate = async (template: WhatsappTemplate, templateParams: string[]) => {
    const templatePreview = renderTemplateBody(template.bodyText, templateParams)
    const templateKey = `${template.name}-${template.language}`

    setSending(true)
    setSendingTemplateKey(templateKey)
    try {
      const res = await sendWhatsappTemplate(
        conversationId,
        template.name,
        template.language,
        templateParams,
        templatePreview
      )
      if (res.error) {
        toast.error(res.error)
        return
      }
      if (res.warning) toast.warning(res.warning)
      else toast.success('Modelo enviado. A conversa reabre quando o contato responder.')
      onSent?.()
      onOpenChange(false)
    } catch {
      toast.error('Não foi possível enviar o modelo. Tente de novo.')
    } finally {
      setSending(false)
      setSendingTemplateKey(null)
    }
  }

  // Sempre mostra a pré-visualização antes de enviar (um clique não dispara mensagem paga).
  const selectTemplate = (template: WhatsappTemplate) => {
    setSelected(template)
    setParams(Array.from({ length: template.paramCount }, () => ''))
  }

  const preview = selected ? renderTemplateBody(selected.bodyText, params) : ''
  const canSend = !!selected && params.every((p) => p.trim().length > 0) && !sending

  const handleSend = async () => {
    if (!selected || !canSend) return
    await sendTemplate(selected, params)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{selected ? 'Preencher modelo' : 'Enviar modelo aprovado'}</DialogTitle>
          <DialogDescription>
            {selected
              ? 'Confira a mensagem e preencha as variáveis, se houver. Quando o contato responder, a janela de 24h reabre.'
              : 'Fora da janela de 24h, só modelos aprovados pela Meta podem ser enviados.'}
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="flex h-40 items-center justify-center">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : error ? (
          <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-700 dark:text-red-300">
            {error}
          </div>
        ) : selected ? (
          <div className="space-y-4">
            <button
              type="button"
              onClick={() => setSelected(null)}
              className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Voltar aos modelos
            </button>

            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full border border-border/60 bg-muted/20 px-2.5 py-1 text-xs font-semibold text-muted-foreground">
                {selected.language}
              </span>
              <span className="rounded-full border border-border/60 bg-muted/20 px-2.5 py-1 text-xs font-semibold text-muted-foreground">
                {getCategoryLabel(selected.category)}
              </span>
            </div>

            {selected.category === 'MARKETING' && (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs leading-5 text-amber-700 dark:text-amber-100">
                Este modelo é de Marketing. A Meta pode aceitar o envio e ainda assim bloquear a entrega para alguns contatos. Para reabrir conversas de atendimento, prefira um modelo de Utilidade.
              </div>
            )}

            {params.map((value, idx) => (
              <div key={idx} className="space-y-1.5">
                <Label htmlFor={`param-${idx}`} className="text-xs">
                  Variável {`{{${idx + 1}}}`}
                </Label>
                <Input
                  id={`param-${idx}`}
                  value={value}
                  onChange={(e) =>
                    setParams((prev) => prev.map((p, i) => (i === idx ? e.target.value : p)))
                  }
                  placeholder={`Valor da variável ${idx + 1}`}
                />
              </div>
            ))}

            <div className="rounded-lg border border-border/50 bg-muted/20 p-3">
              <p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Pré-visualização
              </p>
              <p className="whitespace-pre-wrap text-sm text-foreground">{preview}</p>
            </div>

            <Button onClick={handleSend} disabled={!canSend} className="w-full font-bold">
              {sending ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Send className="mr-2 h-4 w-4" />
              )}
              Enviar modelo
            </Button>
          </div>
        ) : templates.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border/50 p-6 text-center">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-light/10 text-brand-light">
              <FileText className="h-6 w-6" />
            </div>
            <p className="text-sm font-semibold text-foreground">Nenhum modelo aprovado encontrado.</p>
            <p className="mx-auto mt-1 max-w-xs text-sm leading-6 text-muted-foreground">
              Um administrador pode criar um modelo e enviar para análise da Meta, em Configurações → Canais → Modelos.
            </p>
            <Button className="mt-4 w-full" render={<Link href="/settings/channels/templates" />}>
              Criar modelo
            </Button>
          </div>
        ) : (
          <div className="max-h-[360px] space-y-2 overflow-y-auto">
            {templates.map((template) => (
              <button
                type="button"
                key={`${template.name}-${template.language}`}
                onClick={() => selectTemplate(template)}
                disabled={sending}
                className="flex w-full items-start gap-3 rounded-lg border border-border/50 bg-card/40 p-3 text-left transition-colors hover:border-border hover:bg-card"
              >
                {sendingTemplateKey === `${template.name}-${template.language}` ? (
                  <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-brand-light" />
                ) : (
                  <FileText className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="truncate text-sm font-semibold text-foreground">{template.name}</p>
                    <span className="shrink-0 rounded bg-muted/40 px-1.5 py-0.5 text-[10px] uppercase text-muted-foreground">
                      {template.language}
                    </span>
                    <span className="shrink-0 rounded bg-muted/40 px-1.5 py-0.5 text-[10px] uppercase text-muted-foreground">
                      {getCategoryLabel(template.category)}
                    </span>
                  </div>
                  <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
                    {template.bodyText}
                  </p>
                  {template.category === 'MARKETING' && (
                    <p className="mt-1 text-[10px] leading-4 text-amber-700 dark:text-amber-300">
                      Marketing pode ser limitado pela Meta para alguns contatos.
                    </p>
                  )}
                </div>
              </button>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
