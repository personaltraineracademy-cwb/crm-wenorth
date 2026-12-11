'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertCircle, CheckCircle2, Loader2, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'

type ChannelState = 'not_configured' | 'unreachable' | 'idle' | 'starting' | 'qr' | 'passkey' | 'connected' | 'failed'

type ChannelView = {
  state: ChannelState
  phone: string | null
  name: string | null
  message: string | null
  qr: { mimetype: string; data: string } | null
}

interface Props {
  open: boolean
  onClose: () => void
  /** Chamado uma vez, quando o WhatsApp termina de conectar. */
  onConnected: (phone: string | null) => void
}

const POLL_INTERVAL_MS = 2500
/** Depois de conectar, a confirmação fica um instante na tela antes de fechar. */
const SUCCESS_CLOSE_MS = 1800

const STATES: ReadonlySet<string> = new Set(['not_configured', 'unreachable', 'idle', 'starting', 'qr', 'passkey', 'connected', 'failed'])

function readView(body: unknown): ChannelView | null {
  if (!body || typeof body !== 'object') return null
  const raw = body as Record<string, unknown>
  if (typeof raw.state !== 'string' || !STATES.has(raw.state)) return null
  const qr = raw.qr && typeof raw.qr === 'object' ? (raw.qr as Record<string, unknown>) : null
  return {
    state: raw.state as ChannelState,
    phone: typeof raw.phone === 'string' ? raw.phone : null,
    name: typeof raw.name === 'string' ? raw.name : null,
    message: typeof raw.message === 'string' ? raw.message : typeof raw.error === 'string' ? raw.error : null,
    qr: qr && typeof qr.data === 'string' && typeof qr.mimetype === 'string' ? { mimetype: qr.mimetype, data: qr.data } : null,
  }
}

/**
 * Janela de conexão do WhatsApp por QR code.
 * Ao abrir, pede ao servidor para começar a conexão e passa a consultar o
 * estado a cada poucos segundos, até o WhatsApp conectar ou a janela fechar.
 */
export function WahaConnectModal({ open, onClose, onConnected }: Props) {
  const [view, setView] = useState<ChannelView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  // Guardam o estado mais recente para os temporizadores, sem recriar o ciclo de consulta.
  const connectedRef = useRef(false)
  const onConnectedRef = useRef(onConnected)
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onConnectedRef.current = onConnected
    onCloseRef.current = onClose
  }, [onConnected, onClose])

  const start = useCallback(async (fresh: boolean, isCurrent: () => boolean = () => true) => {
    setBusy(true)
    setError(null)
    try {
      const response = await fetch('/api/channels/waha/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(fresh ? { fresh: true } : {}),
      })
      const body: unknown = await response.json().catch(() => null)
      if (!isCurrent()) return
      const next = readView(body)

      if (response.status === 401) {
        setError('Sua sessão expirou. Entre novamente.')
      } else if (!response.ok) {
        const message = body && typeof body === 'object' && typeof (body as { error?: unknown }).error === 'string'
          ? (body as { error: string }).error
          : 'Não foi possível iniciar a conexão com o WhatsApp. Tente de novo.'
        setError(message)
        setView(null)
      } else if (next) {
        setView(next)
      } else {
        setError('Não foi possível iniciar a conexão com o WhatsApp. Tente de novo.')
      }
    } catch {
      if (isCurrent()) setError('Sem conexão com o servidor. Confira a internet e tente de novo.')
    } finally {
      if (isCurrent()) setBusy(false)
    }
  }, [])

  // Abrir: começa a conexão. Fechar sem conectar: cancela o QR code pendente.
  useEffect(() => {
    if (!open) return
    let current = true
    connectedRef.current = false
    setView(null)
    setError(null)
    void start(false, () => current)

    return () => {
      current = false
      if (!connectedRef.current) {
        void fetch('/api/channels/waha/connect', { method: 'DELETE', keepalive: true }).catch(() => {})
      }
    }
  }, [open, start])

  // Consulta o estado enquanto houver algo em andamento.
  const state = view?.state ?? null
  const waiting = open && !error && !busy && (state === 'starting' || state === 'qr' || state === 'unreachable')
  useEffect(() => {
    if (!waiting) return
    let current = true
    let timer: number | undefined

    const tick = async () => {
      try {
        const response = await fetch('/api/channels/waha/status', { cache: 'no-store' })
        const next = readView(await response.json().catch(() => null))
        if (!current) return
        if (response.status === 401) setError('Sua sessão expirou. Entre novamente.')
        else if (next) setView(next)
      } catch {
        // Falha passageira de rede: a próxima consulta tenta de novo.
      }
      if (current) timer = window.setTimeout(tick, POLL_INTERVAL_MS)
    }
    timer = window.setTimeout(tick, POLL_INTERVAL_MS)

    return () => {
      current = false
      if (timer) window.clearTimeout(timer)
    }
  }, [waiting])

  // Conectou: avisa a tela uma vez e fecha sozinho.
  const connectedPhone = state === 'connected' ? (view?.phone ?? null) : null
  useEffect(() => {
    if (state !== 'connected' || connectedRef.current) return
    connectedRef.current = true
    onConnectedRef.current(connectedPhone)
    const timer = window.setTimeout(() => onCloseRef.current(), SUCCESS_CLOSE_MS)
    return () => window.clearTimeout(timer)
  }, [state, connectedPhone])

  const showSpinner = !error && (busy || state === null || state === 'starting')
  const expired = !error && !busy && state === 'idle'
  const failed = !error && !busy && state === 'failed'
  const unavailable = !error && !busy && state === 'not_configured'

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Conectar WhatsApp por QR code</DialogTitle>
          <DialogDescription>
            Funciona como o WhatsApp Web: o seu celular continua funcionando normalmente e o WeNorth CRM passa a receber e
            enviar mensagens pelo mesmo número.
          </DialogDescription>
        </DialogHeader>

        <div className="flex min-h-[320px] flex-col items-center justify-center gap-5" aria-live="polite">
          {error && (
            <div className="flex flex-col items-center gap-4 text-center">
              <AlertCircle className="h-10 w-10 text-red-400" />
              <p className="text-sm leading-6 text-geyser">{error}</p>
              <Button size="sm" onClick={() => void start(false)} disabled={busy}>
                <RefreshCw className="h-3.5 w-3.5" />
                Tentar de novo
              </Button>
            </div>
          )}

          {showSpinner && (
            <div className="flex flex-col items-center gap-3 text-center">
              <Loader2 className="h-8 w-8 animate-spin text-brand-light" />
              <p className="text-sm text-slate">Preparando a conexão…</p>
              <p className="text-xs text-slate">Pode levar alguns segundos.</p>
            </div>
          )}

          {!error && !busy && state === 'qr' && view?.qr && (
            <>
              <div className="rounded-2xl bg-white p-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`data:${view.qr.mimetype};base64,${view.qr.data}`}
                  alt="QR code para conectar o WhatsApp"
                  className="h-60 w-60 object-contain"
                />
              </div>
              <ol className="w-full list-decimal space-y-1.5 pl-5 text-xs leading-5 text-slate">
                <li>Abra o WhatsApp no celular.</li>
                <li>
                  Toque em <strong className="text-geyser">Configurações</strong> (iPhone) ou no menu{' '}
                  <strong className="text-geyser">⋮</strong> (Android) e depois em{' '}
                  <strong className="text-geyser">Dispositivos conectados</strong>.
                </li>
                <li>
                  Toque em <strong className="text-geyser">Conectar dispositivo</strong> e aponte a câmera para este código.
                </li>
              </ol>
              <div className="flex items-center gap-2 text-xs text-slate">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Aguardando a leitura. O código se renova sozinho.
              </div>
            </>
          )}

          {/* O WhatsApp pediu chave de acesso: não dá para concluir por aqui. Fechar cancela o pedido. */}
          {!error && !busy && state === 'passkey' && (
            <div className="flex flex-col items-center gap-4 text-center">
              <AlertCircle className="h-10 w-10 text-amber-400" />
              <p className="text-sm font-semibold text-geyser">Esta conta não pode ser conectada por QR code</p>
              <p className="text-sm leading-6 text-slate">
                {view?.message ?? 'O WhatsApp pediu uma chave de acesso que só funciona no site do próprio WhatsApp.'}
              </p>
              <Button size="sm" variant="outline" onClick={onClose}>
                Fechar
              </Button>
            </div>
          )}

          {!error && !busy && state === 'unreachable' && (
            <div className="flex flex-col items-center gap-3 text-center">
              <Loader2 className="h-8 w-8 animate-spin text-slate" />
              <p className="text-sm leading-6 text-slate">
                {view?.message ?? 'Não foi possível consultar o WhatsApp agora. Tentando de novo…'}
              </p>
            </div>
          )}

          {!error && !busy && state === 'connected' && (
            <div className="flex flex-col items-center gap-3 text-center">
              <CheckCircle2 className="h-14 w-14 text-emerald-400" />
              <p className="text-base font-semibold text-geyser">WhatsApp conectado</p>
              {view?.phone && <p className="text-sm text-slate">{view.phone}</p>}
              <p className="text-xs leading-5 text-slate">As próximas mensagens já chegam na caixa de entrada.</p>
            </div>
          )}

          {(failed || expired) && (
            <div className="flex flex-col items-center gap-4 text-center">
              <AlertCircle className="h-10 w-10 text-amber-400" />
              <p className="text-sm leading-6 text-geyser">
                {failed
                  ? (view?.message ?? 'Não foi possível conectar o WhatsApp.')
                  : 'O QR code expirou antes de ser lido.'}
              </p>
              <Button size="sm" onClick={() => void start(true)} disabled={busy}>
                <RefreshCw className="h-3.5 w-3.5" />
                Gerar novo QR code
              </Button>
            </div>
          )}

          {unavailable && (
            <div className="flex flex-col items-center gap-3 text-center">
              <AlertCircle className="h-10 w-10 text-slate" />
              <p className="text-sm leading-6 text-slate">O WhatsApp por QR code ainda não está disponível neste ambiente.</p>
            </div>
          )}
        </div>

        <p className="text-xs leading-5 text-slate">
          Só as mensagens novas entram no CRM; as conversas antigas do celular não são importadas. Grupos e status são
          ignorados.
        </p>
      </DialogContent>
    </Dialog>
  )
}
