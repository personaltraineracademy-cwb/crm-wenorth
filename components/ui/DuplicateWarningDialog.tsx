'use client'

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { AlertTriangle } from 'lucide-react'

export interface DuplicateItem {
  id: string
  label: string
  sublabel?: string
}

interface DuplicateWarningDialogProps {
  open: boolean
  /** Nome do tipo de registro no singular: "Lead", "Empresa", "Negócio". */
  entityLabel: string
  /** Plural do tipo (padrão: acrescenta "s"). */
  entityPlural?: string
  /** Palavra feminina? (padrão: termina em "a", como "Empresa"). */
  feminine?: boolean
  duplicates: DuplicateItem[]
  onUpdate: (id: string) => void
  onCreateAnyway: () => void
  onCancel: () => void
  /** Desabilita os botões enquanto algo é salvo. */
  pending?: boolean
  /** Texto do botão de cada item (padrão: "Usar este"/"Usar esta"). */
  useLabel?: string
  /** Explica o que acontece ao usar o existente. */
  hint?: string
}

export function DuplicateWarningDialog({
  open,
  entityLabel,
  entityPlural,
  feminine,
  duplicates,
  onUpdate,
  onCreateAnyway,
  onCancel,
  pending = false,
  useLabel,
  hint,
}: DuplicateWarningDialogProps) {
  const noun = entityLabel.toLowerCase()
  const isFeminine = feminine ?? /a$/.test(noun)
  const plural = (entityPlural ?? `${entityLabel}s`).toLowerCase()
  const single = duplicates.length === 1
  const intro = single
    ? `Já existe ${isFeminine ? 'uma' : 'um'} ${noun} parecid${isFeminine ? 'a' : 'o'}:`
    : `Já existem ${isFeminine ? 'algumas' : 'alguns'} ${plural} parecid${isFeminine ? 'as' : 'os'}:`
  const buttonLabel = useLabel ?? (isFeminine ? 'Usar esta' : 'Usar este')

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v && !pending) onCancel() }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <AlertTriangle className="h-5 w-5 shrink-0 text-warning" />
            Possível duplicado
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-3 py-1">
          <p className="text-sm text-muted-foreground">{intro}</p>

          <div className="space-y-1.5 rounded-xl border border-border/40 bg-muted/20 p-3">
            {duplicates.map((item) => (
              <div key={item.id} className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-foreground" title={item.label}>{item.label}</p>
                  {item.sublabel && (
                    <p className="truncate text-xs text-muted-foreground" title={item.sublabel}>{item.sublabel}</p>
                  )}
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  className="shrink-0 text-xs"
                  disabled={pending}
                  onClick={() => onUpdate(item.id)}
                >
                  {buttonLabel}
                </Button>
              </div>
            ))}
          </div>

          <p className="text-xs text-muted-foreground">
            {hint ?? `Deseja usar ${isFeminine ? 'a existente' : 'o existente'}, criar mesmo assim ou cancelar?`}
          </p>
        </div>

        <DialogFooter className="gap-2 sm:justify-between">
          <Button variant="ghost" size="sm" onClick={onCancel} disabled={pending}>
            Cancelar
          </Button>
          <Button variant="outline" onClick={onCreateAnyway} disabled={pending}>
            Criar mesmo assim
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
