'use client'

import { useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'

interface CollapsibleSectionProps {
  title: string
  children: React.ReactNode
  defaultOpen?: boolean
  className?: string
  headerActions?: React.ReactNode
}

export function CollapsibleSection({
  title,
  children,
  defaultOpen = true,
  className,
  headerActions,
}: CollapsibleSectionProps) {
  const [isOpen, setIsOpen] = useState(defaultOpen)

  return (
    <div className={cn('border-b border-border/5', className)}>
      <div className="flex items-center justify-between bg-muted/5 px-4 transition-colors hover:bg-muted/10 sm:px-5">
        <button
          type="button"
          onClick={() => setIsOpen(!isOpen)}
          aria-expanded={isOpen}
          className="flex flex-1 items-center gap-2 py-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-light/40"
        >
          {isOpen ? <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" /> : <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />}
          <h4 className="text-[11px] font-black uppercase tracking-wider text-muted-foreground">{title}</h4>
        </button>
        {headerActions && <div>{headerActions}</div>}
      </div>

      {isOpen && (
        <div className="p-1">
          {children}
        </div>
      )}
    </div>
  )
}
