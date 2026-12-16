import { Skeleton } from '@/components/ui/skeleton'

const CARD_STYLE = { background: 'rgb(var(--pf-surface))', border: '1px solid rgb(var(--pf-line)/0.09)' }

/** Carregamento com o mesmo desenho da tela real (cabeçalho, filtros, 6 cartões e funil). */
export function DashboardSkeleton() {
  return (
    <div
      className="-m-5 min-h-[calc(100vh-4rem)] space-y-6 bg-bunker px-4 py-6 sm:px-5 lg:-m-8 lg:px-8"
      role="status"
      aria-live="polite"
    >
      <span className="sr-only">Carregando o dashboard...</span>

      <div className="space-y-2">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-4 w-72 max-w-full" />
      </div>

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-2">
          <Skeleton className="h-6 w-36" />
          <Skeleton className="h-4 w-52" />
        </div>
        <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
          <Skeleton className="h-11 w-full sm:w-[210px]" />
          <Skeleton className="h-11 w-full sm:w-[220px]" />
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="min-h-[144px] space-y-3 rounded-[20px] p-5" style={CARD_STYLE}>
            <Skeleton className="h-3.5 w-32" />
            <Skeleton className="h-9 w-28" />
            <Skeleton className="h-3 w-40" />
          </div>
        ))}
      </div>

      <div className="space-y-3 rounded-[20px] p-5" style={CARD_STYLE}>
        <Skeleton className="h-4 w-40" />
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="grid gap-2 lg:grid-cols-[200px_1fr_200px] lg:items-center">
            <Skeleton className="h-4 w-28" />
            <div style={{ width: `${90 - i * 15}%` }}>
              <Skeleton className="h-8 w-full" />
            </div>
            <Skeleton className="h-4 w-24 lg:ml-auto" />
          </div>
        ))}
      </div>
    </div>
  )
}
