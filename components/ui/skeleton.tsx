import { cn } from "@/lib/utils"

function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      className={cn(
        "animate-pulse rounded-xl",
        className
      )}
      style={{ background: 'linear-gradient(90deg, rgb(var(--pf-surface)) 0%, rgb(var(--pf-surface-strong)) 50%, rgb(var(--pf-surface)) 100%)', backgroundSize: '200% 100%', animation: 'skeleton-shimmer 1.6s ease-in-out infinite' }}
      {...props}
    />
  )
}

export { Skeleton }
