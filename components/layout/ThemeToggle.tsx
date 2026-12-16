'use client'

import { useEffect, useState } from 'react'
import { Moon, Sun } from 'lucide-react'
import { useTheme } from 'next-themes'
import { cn } from '@/lib/utils/cn'

/** Alterna entre o tema claro e o escuro. A escolha fica guardada neste navegador. */
export function ThemeToggle({ compact = false }: { compact?: boolean }) {
  const { resolvedTheme, setTheme } = useTheme()
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])

  const isLight = mounted && resolvedTheme === 'light'
  const label = isLight ? 'Usar tema escuro' : 'Usar tema claro'
  const Icon = isLight ? Moon : Sun

  return (
    <button
      type="button"
      onClick={() => setTheme(isLight ? 'dark' : 'light')}
      aria-label={label}
      title={label}
      className={cn(
        'flex items-center gap-2.5 rounded-xl text-slate transition-all duration-200 hover:bg-surface-strong/60 hover:text-geyser focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-light/60',
        compact ? 'h-9 w-9 justify-center' : 'w-full px-3 py-2 text-left'
      )}
    >
      <Icon className="h-[18px] w-[18px] flex-shrink-0" />
      {!compact && <span className="flex-1 text-[13px] font-medium">{isLight ? 'Tema escuro' : 'Tema claro'}</span>}
    </button>
  )
}
