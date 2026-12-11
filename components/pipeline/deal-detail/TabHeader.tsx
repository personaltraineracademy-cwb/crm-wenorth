'use client'

import { Settings, EyeOff, Eye } from 'lucide-react'
import { cn } from '@/lib/utils'

interface TabHeaderProps {
  title: string
  hideEmpty: boolean
  onToggleHideEmpty: () => void
  /** Sem esta função o botão "Gerenciar campos" não aparece (só admin gerencia campos). */
  onManageFields?: () => void
  className?: string
}

export function TabHeader({
  title,
  hideEmpty,
  onToggleHideEmpty,
  onManageFields,
  className
}: TabHeaderProps) {
  return (
    <div className={cn('flex flex-wrap items-center justify-between gap-2 border-b border-border/10 bg-brand-light/5 px-4 py-3 sm:px-6', className)}>
      <h3 className="text-[13px] font-bold uppercase tracking-widest text-brand-light">{title}</h3>

      <div className="flex items-center gap-4">
        <button
          type="button"
          onClick={onToggleHideEmpty}
          aria-pressed={hideEmpty}
          className="flex items-center gap-1.5 text-[11px] font-semibold text-muted-foreground transition-colors hover:text-brand-light"
        >
          {hideEmpty ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
          {hideEmpty ? 'Mostrar vazios' : 'Ocultar vazios'}
        </button>

        {onManageFields && (
          <button
            type="button"
            onClick={onManageFields}
            className="flex items-center gap-1.5 text-[11px] font-semibold text-muted-foreground transition-colors hover:text-brand-light"
          >
            <Settings className="h-3.5 w-3.5" />
            Gerenciar campos
          </button>
        )}
      </div>
    </div>
  )
}
