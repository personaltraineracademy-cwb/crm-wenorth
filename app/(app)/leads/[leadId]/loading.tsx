import { Skeleton } from '@/components/ui/skeleton'
import { Card, CardContent, CardHeader } from '@/components/ui/card'

function LeadProfileSkeleton() {
  return (
    <Card className="overflow-hidden rounded-2xl">
      {/* Avatar header */}
      <div className="flex flex-col items-center gap-3 px-6 py-8">
        <Skeleton className="h-20 w-20 rounded-full" />
        <div className="space-y-2 text-center">
          <Skeleton className="mx-auto h-5 w-36" />
          <Skeleton className="mx-auto h-4 w-24" />
        </div>
        <Skeleton className="h-5 w-16 rounded-full" />
      </div>

      {/* Info rows */}
      <div className="divide-y divide-border border-t">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="flex items-center gap-3 px-5 py-3">
            <Skeleton className="h-4 w-4 flex-shrink-0 rounded" />
            <div className="space-y-1 flex-1">
              <Skeleton className="h-3 w-16" />
              <Skeleton className="h-4 w-28" />
            </div>
          </div>
        ))}
      </div>
    </Card>
  )
}

function ActivityTimelineSkeleton() {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between border-b px-6 py-4">
        <Skeleton className="h-5 w-32" />
        <Skeleton className="h-9 w-36" />
      </CardHeader>
      <CardContent className="p-0">
        <div className="divide-y divide-border">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="flex gap-3 px-6 py-4">
              <Skeleton className="mt-0.5 h-8 w-8 flex-shrink-0 rounded-full" />
              <div className="flex-1 space-y-2">
                <div className="flex items-center justify-between">
                  <Skeleton className="h-4 w-40" />
                  <Skeleton className="h-3 w-20" />
                </div>
                <Skeleton className="h-3 w-full" />
                <Skeleton className="h-3 w-3/4" />
              </div>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  )
}

export default function LeadDetailLoading() {
  return (
    <div className="space-y-5">
      <Skeleton className="h-9 w-20" />
      <div className="grid items-start gap-5 lg:grid-cols-[288px_1fr]">
        <LeadProfileSkeleton />
        <ActivityTimelineSkeleton />
      </div>
    </div>
  )
}
