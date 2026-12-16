"use client"

import * as React from "react"

import { cn } from "@/lib/utils"

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>(
  ({ className, type, ...props }, ref) => {
    return (
      <input
        type={type}
        data-slot="input"
        className={cn(
          // Base
          "h-11 w-full min-w-0 rounded-xl px-3.5 py-2.5",
          "text-sm text-[rgb(var(--pf-heading))] outline-none",
          "bg-[rgb(var(--pf-bg-soft))] border border-[rgb(var(--pf-line)/0.12)]",
          "transition-[color,border-color,box-shadow] duration-200",
          // Placeholder
          "placeholder:text-slate",
          // Hover (Tailwind emite focus depois de hover → foco vence quando ambos ativos)
          "hover:border-[rgb(var(--pf-line)/0.20)]",
          // Focus — anel canary, mesmo padrão do Button
          "focus:border-brand-light focus:ring-4 focus:ring-brand-light/[0.20]",
          // File input
          "file:inline-flex file:h-6 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-geyser",
          // Disabled
          "disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-60",
          // Invalid (Tailwind 3 só conhece aria-invalid via aria-[invalid=true])
          "aria-[invalid=true]:border-danger aria-[invalid=true]:ring-4 aria-[invalid=true]:ring-danger/20",
          className
        )}
        ref={ref}
        {...props}
      />
    )
  }
)
Input.displayName = "Input"

export { Input }
