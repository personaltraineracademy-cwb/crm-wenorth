import { Skeleton } from '@/components/ui/skeleton'

export default function AccountLoading() {
  return (
    <div role="status" className="flex flex-col gap-5">
      <span className="sr-only">Carregando a ficha da conta…</span>
      <Skeleton className="h-5 w-36" />
      <Skeleton className="h-14 w-full max-w-md" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[132px] rounded-[20px]" />)}
      </div>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
        <Skeleton className="h-96 rounded-[20px]" />
        <Skeleton className="h-96 rounded-[20px]" />
      </div>
    </div>
  )
}
