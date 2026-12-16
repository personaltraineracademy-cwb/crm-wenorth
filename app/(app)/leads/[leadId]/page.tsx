import { notFound } from 'next/navigation'
import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { LeadProfile } from '@/components/leads/LeadProfile'
import { LeadContentTabs } from '@/components/leads/LeadContentTabs'
import { LeadDetailClient } from '@/components/leads/LeadDetailClient'
import { isUuid } from '@/components/leads/lead-rules'
import { getLead, getLeadOwnerOptions } from '@/lib/actions/leads'
import { getActivities, getLeadDealActivities } from '@/lib/actions/activities'
import { getCompanies, type CompanyWithStats } from '@/lib/actions/companies'
import { getSessionContext } from '@/lib/auth/guards'

interface LeadDetailPageProps {
  params: Promise<{ leadId: string }> | { leadId: string }
}

export default async function LeadDetailPage({ params }: LeadDetailPageProps) {
  const { leadId } = await params
  // Id que não é UUID nunca existe: "não encontrado" antes de consultar o banco.
  if (!isUuid(leadId)) notFound()

  const lead = await getLead(leadId)
  if (!lead) notFound()

  const session = await getSessionContext()
  const isAdmin = !('error' in session) && session.isAdmin

  const [activities, dealActivities, companies, members] = await Promise.all([
    getActivities(leadId),
    getLeadDealActivities(leadId),
    getCompanies().catch((): CompanyWithStats[] => []),
    getLeadOwnerOptions(),
  ])

  return (
    <div className="space-y-5">
      <Link
        href="/leads"
        className={cn(
          buttonVariants({ variant: 'ghost', size: 'sm' }),
          '-ml-2 text-muted-foreground hover:text-foreground',
        )}
      >
        <ArrowLeft className="h-4 w-4" />
        Leads
      </Link>

      <div className="grid min-w-0 items-start gap-5 lg:grid-cols-[288px_minmax(0,1fr)]">
        <LeadDetailClient lead={lead} companies={companies}>
          <LeadProfile lead={lead} companies={companies} isAdmin={isAdmin} members={isAdmin ? members : []} />
        </LeadDetailClient>

        <LeadContentTabs
          activities={activities}
          dealActivities={dealActivities}
          members={members}
          leadId={leadId}
          workspaceId={lead.workspace_id}
        />
      </div>
    </div>
  )
}
