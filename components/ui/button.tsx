import * as React from "react"
import { Button as ButtonPrimitive } from "@base-ui/react/button"
import { cva, type VariantProps } from "class-variance-authority"
import { Loader2Icon } from "lucide-react"

import { cn } from "@/lib/utils"

const buttonVariants = cva(
  [
    "group/button inline-flex shrink-0 items-center justify-center whitespace-nowrap",
    "border border-transparent bg-clip-padding text-sm font-semibold",
    "transition-all duration-200 ease-out outline-none select-none",
    // Foco visível pelo teclado: borda e anel no verde claro da marca (9,2:1 sobre rgb(var(--pf-bunker))).
    "focus-visible:ring-4 focus-visible:ring-brand-light/[0.25] focus-visible:border-brand-light",
    "active:translate-y-px",
    // Desabilitado: 60 % mantém o texto acima de 4,5:1 (50 % ficava em ~3:1).
    "disabled:pointer-events-none disabled:opacity-60 data-[disabled]:pointer-events-none data-[disabled]:opacity-60",
    // Inválido: o Tailwind 3 só conhece aria-invalid via aria-[invalid=true].
    "aria-[invalid=true]:border-destructive aria-[invalid=true]:ring-4 aria-[invalid=true]:ring-destructive/20",
    "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  ].join(" "),
  {
    variants: {
      variant: {
        /* Primary — canary CTA */
        default:
          "bg-canary text-white font-bold hover:bg-canary-hover hover:-translate-y-px active:bg-canary-active active:translate-y-0",
        /* Outline */
        outline:
          "border-geyser/20 bg-transparent text-geyser hover:bg-surface hover:border-geyser/30 aria-expanded:bg-surface",
        /* Secondary / surface */
        secondary:
          "bg-surface text-geyser border-[rgb(var(--pf-line)/0.10)] hover:bg-surface-elevated hover:border-[rgb(var(--pf-line)/0.18)] aria-expanded:bg-surface-elevated",
        /* Ghost */
        ghost:
          "text-slate hover:bg-surface hover:text-geyser aria-expanded:bg-surface aria-expanded:text-geyser",
        /* Destructive */
        destructive:
          "bg-[rgba(255,107,107,0.12)] text-danger border-[rgba(255,107,107,0.22)] hover:bg-[rgba(255,107,107,0.20)] focus-visible:border-danger focus-visible:ring-danger/20",
        /* Link */
        link: "text-geyser underline-offset-4 hover:text-brand-light hover:underline",
      },
      size: {
        default: "h-11 gap-2 rounded-xl px-[18px] has-[[data-icon=inline-end]]:pr-3 has-[[data-icon=inline-start]]:pl-3",
        xs: "h-7 gap-1 rounded-lg px-2 text-xs [&_svg:not([class*='size-'])]:size-3",
        sm: "h-9 gap-1.5 rounded-xl px-3 text-xs [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-12 gap-2 rounded-xl px-5 text-base",
        icon:    "size-11 rounded-xl",
        "icon-xs": "size-7 rounded-lg [&_svg:not([class*='size-'])]:size-3",
        "icon-sm": "size-9 rounded-xl [&_svg:not([class*='size-'])]:size-3.5",
        "icon-lg": "size-12 rounded-xl",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

type ButtonProps = Omit<ButtonPrimitive.Props, "ref"> &
  VariantProps<typeof buttonVariants> & {
    /**
     * Opcional. Mostra um indicador girando, desabilita o botão e marca
     * aria-busy enquanto uma ação está em andamento.
     */
    loading?: boolean
  }

// forwardRef: gatilhos de menu e o DialogClose passam `ref` ao botão (sem isso o React avisa no console).
const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    className,
    variant = "default",
    size = "default",
    loading = false,
    disabled,
    children,
    ...props
  },
  ref
) {
  return (
    <ButtonPrimitive
      ref={ref}
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading && <Loader2Icon className="animate-spin" aria-hidden="true" />}
      {children}
    </ButtonPrimitive>
  )
})
Button.displayName = "Button"

export { Button, buttonVariants }
export type { ButtonProps }
