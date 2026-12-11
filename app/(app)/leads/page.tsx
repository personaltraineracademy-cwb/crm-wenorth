import { Suspense } from 'react'
import { LeadsView } from '@/components/leads/LeadsView'
import { LeadListSkeleton } from '@/components/leads/LeadListSkeleton'
import { getLeadOwnerOptions, getLeadsPage, type LeadFilters } from '@/lib/actions/leads'
import { getCompanies, type CompanyWithStats } from '@/lib/actions/companies'
import { getSessionContext } from '@/lib/auth/guards'
import { getLeadQuota, type Quota } from '@/lib/limits'
import { isLeadStatus, isRealDay, isUuid, normalizeSearchTerm } from '@/components/leads/lead-rules'

type RawParams = {
  search?: string | string[]
  status?: string | string[]
  owner?: string | string[]
  from?: string | string[]
  to?: string | string[]
  page?: string | string[]
  tab?: string | string[]
}

interface LeadsPageProps {
  searchParams: Promise<RawParams> | RawParams
}

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value
}

async function LeadsContent({ searchParams }: LeadsPageProps) {
  const params = await searchParams

  // Parâmetros da URL fora do esperado são ignorados (nada de tela de erro).
  const statusParam = first(params.status)
  const ownerParam = first(params.owner)
  const fromParam = first(params.from)
  const toParam = first(params.to)
  const pageParam = Number.parseInt(first(params.page) ?? '1', 10)

  const filters: LeadFilters = {
    search: normalizeSearchTerm(first(params.search)) || undefined,
    status: isLeadStatus(statusParam) ? statusParam : 'all',
    ownerId: isUuid(ownerParam) ? ownerParam : undefined,
    createdFrom: isRealDay(fromParam) ? fromParam : undefined,
    createdTo: isRealDay(toParam) ? toParam : undefined,
  }
  const page = Number.isFinite(pageParam) && pageParam > 0 ? pageParam : 1

  const session = await getSessionContext()
  const isAdmin = !('error' in session) && session.isAdmin

  const [result, companies, quota, owners] = await Promise.all([
    getLeadsPage({ ...filters, page }),
    getCompanies().catch((): CompanyWithStats[] => []),
    getLeadQuota().catch((): Quota | null => null),
    isAdmin ? getLeadOwnerOptions() : Promise.resolve([]),
  ])

  return (
    <LeadsView
      result={result}
      companies={companies}
      quota={quota}
      isAdmin={isAdmin}
      owners={owners}
      filters={filters}
      initialTab={first(params.tab) === 'companies' ? 'companies' : 'leads'}
    />
  )
}

export default function LeadsPage(props: LeadsPageProps) {
  return (
    <Suspense fallback={<LeadListSkeleton />}>
      <LeadsContent {...props} />
    </Suspense>
  )
}
