'use client'

import { useState } from 'react'
import { cn } from '@/lib/utils'
import { useFormatters } from '@/components/providers/workspace-locale-provider'
import {
  AlertCircle,
  Ban,
  Check,
  CheckCheck,
  Download,
  FileText,
  Headphones,
  Image as ImageIcon,
} from 'lucide-react'
import type { Message } from '@/lib/actions/inbox'

interface MessageBubbleProps {
  message: Message
  /** Canal da conversa: muda a explicação quando o envio falha. */
  provider?: string | null
}

const MEDIA_FALLBACK_LABELS = new Set(['[imagem]', '[audio]', '[video]', '[documento]'])

function getMediaUrl(message: Message) {
  return message.media_url ? `/api/messages/${message.id}/media` : null
}

function getDownloadUrl(message: Message) {
  return message.media_url ? `/api/messages/${message.id}/media?download=1` : null
}

/**
 * Documento: a 1ª linha do conteúdo é o nome do arquivo e o resto, a legenda
 * (gravados assim desde 15/12; antes era só um dos dois).
 */
function documentParts(content: string | null): { title: string | null; caption: string | null } {
  const text = content?.trim()
  if (!text || MEDIA_FALLBACK_LABELS.has(text.toLowerCase())) return { title: null, caption: null }
  const [first, ...rest] = text.split('\n')
  return { title: first.trim() || null, caption: rest.join('\n').trim() || null }
}

function shouldShowText(message: Message) {
  const content = message.content?.trim()
  if (!content) return false
  // No documento o nome já aparece no quadro do arquivo: embaixo, só a legenda.
  if (message.content_type === 'document') return Boolean(documentParts(content).caption)

  if (message.content_type !== 'text' && MEDIA_FALLBACK_LABELS.has(content.toLowerCase())) {
    return false
  }

  return true
}

function mediaLabel(type: Message['content_type']) {
  switch (type) {
    case 'image':
      return 'Imagem'
    case 'audio':
      return 'Áudio'
    case 'video':
      return 'Vídeo'
    case 'document':
      return 'Documento'
    default:
      return 'Mídia'
  }
}

const FAILED_HINT =
  'Não entregue pela Meta. Se era texto livre, a conversa pode estar fora da janela de 24h. Se era um modelo, a Meta pode ter recusado a entrega para este contato; tente um modelo de Utilidade ou aguarde o cliente responder.'

const TRUSTED_LINK_HOSTS = ['facebook.com', 'meta.com', 'whatsapp.com']

/** Link de ajuda que veio no erro da Meta. Só https e só domínios da Meta. */
function extractFirstUrl(value: string | null | undefined) {
  const raw = value?.match(/https:\/\/\S+/)?.[0]?.replace(/[),.;]+$/, '')
  if (!raw) return null
  try {
    const url = new URL(raw)
    const host = url.hostname.toLowerCase()
    const trusted = TRUSTED_LINK_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))
    return url.protocol === 'https:' && trusted ? url.toString() : null
  } catch {
    return null
  }
}

const FAILED_HINT_OTHER_CHANNELS =
  'Mensagem não enviada. Confira se o canal está conectado em Configurações → Canais e tente de novo.'

function getFailedHint(message: Message, provider: string | null | undefined) {
  const code = message.status_error_code?.trim()
  const detail = message.status_error_message?.trim()

  // As explicações abaixo (janela de 24h, modelos, códigos) são do WhatsApp oficial da Meta.
  if (provider && provider !== 'whatsapp_cloud') return detail || FAILED_HINT_OTHER_CHANNELS

  if (!code && !detail) return FAILED_HINT

  if (code === '131042') {
    return 'Meta 131042: a conta de pagamento do WhatsApp Business está restrita. Regularize a cobrança da conta do WhatsApp Business no Meta Business para voltar a enviar mensagens.'
  }

  if (code === '131047') {
    return 'Meta 131047: fora da janela de 24h. Use um modelo aprovado para reabrir a conversa.'
  }

  if (code === '131049') {
    return 'Meta 131049: a Meta bloqueou a entrega para manter o engajamento saudável. Evite reenviar agora; tente um modelo de Utilidade ou aguarde o cliente responder.'
  }

  if (code === '131026') {
    return 'Meta 131026: mensagem não entregue ao contato. Confirme se o número usa WhatsApp e aguarde antes de tentar novamente.'
  }

  return `Meta${code ? ` ${code}` : ''}: ${detail ?? 'mensagem não entregue.'}`
}

function StatusIcon({ failedHint, status }: { failedHint: string; status: Message['status'] }) {
  if (status === 'failed') {
    return <AlertCircle className="h-3 w-3 text-red-300" aria-label={failedHint} />
  }

  if (status === 'read') {
    return <CheckCheck className="h-3.5 w-3.5 text-sky-300" />
  }

  if (status === 'delivered') {
    return <CheckCheck className="h-3.5 w-3.5" />
  }

  return <Check className="h-3.5 w-3.5" />
}

function UnsupportedMedia({ type }: { type: Message['content_type'] }) {
  return (
    <div className="mb-2 flex items-center gap-2 rounded-xl border border-ink/10 bg-black/20 px-3 py-2 text-sm text-geyser">
      <AlertCircle className="h-4 w-4 text-amber-300" />
      <span>{mediaLabel(type)} não disponível</span>
    </div>
  )
}

function MediaPreview({ message }: { message: Message }) {
  const [failed, setFailed] = useState(false)
  const mediaUrl = getMediaUrl(message)
  const downloadUrl = getDownloadUrl(message)

  if (!mediaUrl || failed) {
    return <UnsupportedMedia type={message.content_type} />
  }

  if (message.content_type === 'image') {
    return (
      <a
        href={mediaUrl}
        target="_blank"
        rel="noreferrer"
        className="mb-2 block overflow-hidden rounded-2xl border border-ink/10 bg-black/20"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={mediaUrl}
          alt={message.content && !MEDIA_FALLBACK_LABELS.has(message.content.toLowerCase()) ? message.content : 'Imagem recebida'}
          className="max-h-[360px] w-full max-w-[340px] object-cover"
          loading="lazy"
          onError={() => setFailed(true)}
        />
      </a>
    )
  }

  if (message.content_type === 'video') {
    return (
      <div className="mb-2 overflow-hidden rounded-2xl border border-ink/10 bg-black/20">
        <video
          src={mediaUrl}
          controls
          preload="metadata"
          className="max-h-[360px] w-full max-w-[360px] bg-black"
          onError={() => setFailed(true)}
        />
      </div>
    )
  }

  if (message.content_type === 'audio') {
    return (
      <div className="mb-2 flex min-w-[220px] items-center gap-3 rounded-2xl border border-ink/10 bg-black/20 px-3 py-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-ink/10">
          <Headphones className="h-4 w-4" />
        </div>
        <audio
          src={mediaUrl}
          controls
          preload="metadata"
          className="h-9 w-full min-w-0"
          onError={() => setFailed(true)}
        />
      </div>
    )
  }

  if (message.content_type === 'document') {
    return (
      <a
        href={downloadUrl ?? mediaUrl}
        className="mb-2 flex min-w-[200px] items-center gap-3 rounded-2xl border border-ink/10 bg-black/20 px-3 py-3 transition hover:bg-ink/10"
      >
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-ink/10">
          <FileText className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-current">
            {documentParts(message.content).title ?? 'Documento recebido'}
          </p>
          <p className="text-[11px] opacity-60">Toque para baixar</p>
        </div>
        <Download className="h-4 w-4 shrink-0 opacity-70" />
      </a>
    )
  }

  return (
    <div className="mb-2 flex items-center gap-2 rounded-xl border border-ink/10 bg-black/20 px-3 py-2 text-sm">
      <ImageIcon className="h-4 w-4" />
      <span>{mediaLabel(message.content_type)}</span>
    </div>
  )
}

export function MessageBubble({ message, provider }: MessageBubbleProps) {
  const isInbound = message.direction === 'inbound'
  // Mensagem apagada "para todos" no WhatsApp: fica só o registro, sem conteúdo.
  const isDeleted = Boolean(message.deleted_at)
  const isMedia = !isDeleted && message.content_type !== 'text'
  const failedHint = getFailedHint(message, provider)
  const failureUrl = extractFirstUrl(message.status_error_message)
  const fmt = useFormatters()

  return (
    <div className={cn('flex w-full mb-3', isInbound ? 'justify-start' : 'justify-end')}>
      <div
        className={cn(
          'relative max-w-[88%] rounded-2xl px-3 py-2 text-[15px] leading-relaxed shadow-sm sm:max-w-[72%]',
          isMedia ? 'min-w-[150px]' : '',
          isInbound
            ? 'rounded-tl-sm border border-line/10 bg-[rgb(var(--pf-surface-elevated))] text-geyser'
            : 'dark-hues rounded-tr-sm border border-[#214D44] bg-[#1A3D36] text-emerald-50'
        )}
      >
        {isMedia && <MediaPreview message={message} />}

        {isDeleted ? (
          <div className="flex items-center gap-1.5 px-1 text-[13px] italic opacity-70">
            <Ban className="h-3.5 w-3.5 shrink-0" />
            Mensagem apagada
          </div>
        ) : (
          shouldShowText(message) && (
            <div className="whitespace-pre-wrap break-words px-1">
              {message.content_type === 'document' ? documentParts(message.content).caption : message.content}
            </div>
          )
        )}

        <div
          className={cn(
            'mt-1.5 flex items-center gap-1 px-1 text-[10px] opacity-60',
            isInbound ? 'justify-start' : 'justify-end'
          )}
          title={fmt.dateTime(message.provider_timestamp)}
        >
          {fmt.isToday(message.provider_timestamp)
            ? fmt.time(message.provider_timestamp)
            : `${fmt.dateShort(message.provider_timestamp)} ${fmt.time(message.provider_timestamp)}`}
          {message.edited_at && !isDeleted && <span>· editada</span>}
          {!isInbound && <StatusIcon failedHint={failedHint} status={message.status} />}
        </div>

        {!isInbound && message.status === 'failed' && (
          <div className="mt-1.5 flex items-start gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 px-2 py-1.5 text-[11px] leading-snug text-red-200">
            <AlertCircle className="mt-0.5 h-3 w-3 shrink-0" />
            <span>
              {failedHint}
              {failureUrl && (
                <a
                  href={failureUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-1 block font-bold text-red-100 underline underline-offset-2"
                >
                  Resolver a cobrança na Meta
                </a>
              )}
            </span>
          </div>
        )}
      </div>
    </div>
  )
}
