'use client'

import { useState, useEffect } from 'react'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Loader2, CheckCircle2 } from 'lucide-react'

interface WhatsAppConnectModalProps {
  isOpen: boolean
  onClose: () => void
  onSuccess: () => void
}

export function WhatsAppConnectModal({ isOpen, onClose, onSuccess }: WhatsAppConnectModalProps) {
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [qrCodeUrl, setQrCodeUrl] = useState<string | null>(null)
  const [connectionId, setConnectionId] = useState<string | null>(null)
  const [isConnected, setIsConnected] = useState(false)

  useEffect(() => {
    if (!isOpen) {
      setLoading(true)
      setError(null)
      setQrCodeUrl(null)
      setConnectionId(null)
      setIsConnected(false)
      return
    }

    let isMounted = true

    async function initConnection() {
      try {
        setLoading(true)
        setError(null)
        const res = await fetch('/api/channels/whatsapp/create-instance', { method: 'POST' })
        const data = await res.json()

        if (!res.ok) throw new Error(data.error || 'Erro ao inicializar conexão')
        
        if (isMounted) {
          setQrCodeUrl(data.qrCodeUrl)
          setConnectionId(data.connectionId)
          setLoading(false)
        }
      } catch (err: unknown) {
        if (isMounted) {
          const errMsg = err instanceof Error ? err.message : String(err)
          setError(errMsg)
          setLoading(false)
        }
      }
    }

    initConnection()

    return () => { isMounted = false }
  }, [isOpen])

  // Polling para status da conexão
  useEffect(() => {
    if (!isOpen || !connectionId || isConnected) return

    async function checkStatus() {
      try {
        const res = await fetch(`/api/channels/whatsapp/status/${connectionId}`)
        const data = await res.json()
        if (data.connected) {
          setIsConnected(true)
          setTimeout(() => {
            onSuccess()
            onClose()
          }, 2000)
        }
      } catch (err) {
        console.error('Erro no polling de status:', err)
      }
    }

    const intervalId = setInterval(checkStatus, 3000)

    return () => clearInterval(intervalId)
  }, [isOpen, connectionId, isConnected, onSuccess, onClose])

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md bg-[rgb(var(--pf-bg-soft))] border-line/10 text-geyser">
        <DialogHeader>
          <DialogTitle>Conectar WhatsApp</DialogTitle>
          <DialogDescription className="text-slate">
            Escaneie o QR Code abaixo para sincronizar seu WhatsApp via Z-API.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col items-center justify-center py-6 min-h-[300px]">
          {loading && (
            <div className="flex flex-col items-center gap-4">
              <Loader2 className="w-8 h-8 animate-spin text-brand-light" />
              <p className="text-sm text-slate">Iniciando instância Z-API...</p>
            </div>
          )}

          {error && (
            <div className="flex flex-col items-center gap-4 text-center">
              <p className="text-red-400">{error}</p>
              <Button onClick={() => onClose()} variant="outline" className="mt-2 border-line/15 bg-surface-strong hover:bg-surface-strong">
                Fechar
              </Button>
            </div>
          )}

          {!loading && !error && !isConnected && qrCodeUrl && (
            <div className="flex flex-col items-center gap-6">
              <div className="p-4 bg-white rounded-xl">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={qrCodeUrl} alt="WhatsApp QR Code" className="w-64 h-64 object-contain" />
              </div>
              <div className="flex items-center gap-2 text-sm text-slate">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Aguardando leitura do QR Code...</span>
              </div>
            </div>
          )}

          {isConnected && (
            <div className="flex flex-col items-center gap-4 text-emerald-400">
              <CheckCircle2 className="w-16 h-16" />
              <p className="font-semibold text-lg text-emerald-400">WhatsApp Conectado!</p>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
