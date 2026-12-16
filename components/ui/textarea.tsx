"use client"

import * as React from 'react'
import { cn } from '@/lib/utils'

export type TextareaProps = React.TextareaHTMLAttributes<HTMLTextAreaElement>

/**
 * Mesmo visual e mesmos estados do Input. O foco e o estado inválido são feitos
 * só com CSS: assim o onFocus/onBlur/style de quem usa não desliga o anel.
 */
const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, ...props }, ref) => {
    return (
      <textarea
        data-slot="textarea"
        className={cn(
          'flex min-h-[96px] w-full rounded-xl px-3.5 py-3 text-sm text-[rgb(var(--pf-heading))]',
          'bg-[rgb(var(--pf-bg-soft))] border border-[rgb(var(--pf-line)/0.12)]',
          'placeholder:text-slate transition-[color,border-color,box-shadow] duration-200 outline-none resize-y',
          'hover:border-[rgb(var(--pf-line)/0.20)]',
          'focus:border-brand-light focus:ring-4 focus:ring-brand-light/[0.20]',
          'disabled:cursor-not-allowed disabled:opacity-60',
          'aria-[invalid=true]:border-danger aria-[invalid=true]:ring-4 aria-[invalid=true]:ring-danger/20',
          className,
        )}
        ref={ref}
        {...props}
      />
    )
  },
)
Textarea.displayName = 'Textarea'

export { Textarea }
