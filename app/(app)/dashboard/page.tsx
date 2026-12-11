import { AttendanceDashboard } from '@/components/dashboard/AttendanceDashboard'
import { DashboardBuilder, type DashboardTab } from '@/components/dashboard/DashboardBuilder'
import { SalesInsightsSection } from '@/components/dashboard/SalesInsightsSection'
import { MetaAdsDashboard, MetaAdsNotConnected } from '@/components/dashboard/MetaAdsDashboard'
import { getDashboardBuilderData } from '@/lib/actions/dashboard'
import { getAttendanceDashboard } from '@/lib/actions/dashboard-attendance'
import { getSalesInsights } from '@/lib/actions/dashboard-sales'
import { getMetaAdsDashboard } from '@/lib/actions/dashboard-meta'
import { parseOverviewQuery } from '@/lib/actions/dashboard-period'

interface DashboardPageProps {
  searchParams?: Record<string, string | string[] | undefined>
}

function parseTab(value: string | string[] | undefined): DashboardTab {
  return value === 'atendimento' || value === 'meta' ? value : 'comercial'
}

export default async function DashboardPage({ searchParams }: DashboardPageProps) {
  // Filtros escolhidos na tela vivem na URL (cada pessoa vê o seu); valor inválido cai no padrão.
  const query = parseOverviewQuery(searchParams)
  const tab = parseTab(searchParams?.aba)
  const data = await getDashboardBuilderData(undefined, { query })

  let tabContent: React.ReactNode = null
  let salesInsights: React.ReactNode = null
  if (tab === 'comercial') {
    salesInsights = <SalesInsightsSection data={await getSalesInsights(data.query)} />
  } else if (tab === 'atendimento') {
    tabContent = <AttendanceDashboard data={await getAttendanceDashboard(data.query)} />
  } else if (tab === 'meta') {
    const meta = await getMetaAdsDashboard(data.query)
    tabContent = meta.state === 'connected' ? <MetaAdsDashboard data={meta} /> : <MetaAdsNotConnected isAdmin={data.viewer.isAdmin} />
  }

  return <DashboardBuilder data={data} tab={tab} tabContent={tabContent} salesInsights={salesInsights} />
}
