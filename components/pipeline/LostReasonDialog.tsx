'use client'

import { useEffect, useState } from 'react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'

interface LostReasonDialogProps {
  open: boolean
  dealTitle: string
  stageName: string
  pending?: boolean
  /** Motivo digitado (texto já sem espaços nas pontas; vazio = sem motivo). */
  onConfirm: (reason: string | null) => void
  onCancel: () => void
}

/**
 * Pergunta o motivo da perda (opcional) antes de mover um negócio para a
 * etapa de perda. Cancelar não move o negócio.
 */
export function LostReasonDialog({ open, dealTitle, stageName, pending = false, onConfirm, onCancel }: LostReasonDialogProps) {
  const [reason, setReason] = useState('')

  useEffect(() => {
    if (open) setReason('')
  }, [open])

  function confirm() {
    const text = reason.trim()
    onConfirm(text || null)
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next && !pending) onCancel() }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Marcar como perdido</DialogTitle>
          <DialogDescription>
            O negócio &quot;{dealTitle}&quot; vai para a etapa &quot;{stageName}&quot;. Conte por que ele foi perdido (opcional).
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-1.5">
          <Label htmlFor="lost-reason">Motivo da perda</Label>
          <Textarea
            id="lost-reason"
            autoFocus
            value={reason}
            maxLength={500}
            onChange={(event) => setReason(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) confirm()
            }}
            placeholder="Ex.: preço acima do orçamento, escolheu um concorrente..."
            className="min-h-[90px] resize-none"
          />
        </div>

        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={onCancel} disabled={pending}>
            Cancelar
          </Button>
          <Button type="button" variant="destructive" onClick={confirm} disabled={pending}>
            {pending ? 'Movendo...' : 'Marcar como perdido'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
