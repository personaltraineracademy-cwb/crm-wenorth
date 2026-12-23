import type { Metadata } from 'next'
import { cache, type ReactNode } from 'react'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { z } from 'zod'
import { ArrowLeft } from 'lucide-react'
import { ActivityChart, type ChartWeek } from '@/components/platform/account/ActivityChart'
import { ChangePlanDialog, type ChangePlanProps } from '@/components/platform/account/ChangePlanDialog'
import { EnterButton } from '@/components/platform/account/EnterButton'
import { AttentionPanel, IntegrationsPanel, SalesPanel, TeamPanel, TimelinePanel } from '@/components/platform/account/MainPanels'
import { AccessPanel, FeaturesPanel, PlanPanel, ProfilePanel, StepsPanel } from '@/components/platform/account/SidePanels'
import { PlanBadge, type PanelContext } from '@/components/platform/account/ui'
import { attentionSignals, compareText, firstSteps, lastActivityAt, planSource, timelineOf, usageOf } from '@/components/platform/account-view'
import { LoadError } from '@/components/platform/LoadError'
import { getMasterViewer, requireMaster } from '@/components/platform/master-access'
import { PANEL_STYLE, StatTile } from '@/components/dashboard/dashboard-ui'
import { Badge } from '@/components/ui/badge'
import { FREE_CHANNEL_LIMIT } from '@/lib/channels/limits'
import { FREE_LEAD_LIMIT, FREE_MEMBER_LIMIT } from '@/lib/limits'
import { accountDetailSchema } from '@/lib/platform/account-detail'
import { reasonLabel, type PlanLimits } from '@/lib/platform/plan-rules'
import { cn } from '@/lib/utils/cn'
import { addDays, createFormatters } from '@/lib/utils/locale'

type Props = { params: Promise<{ accountId: string }> }

const LIMITS: PlanLimits = { leads: FREE_LEAD_LIMIT, people: FREE_MEMBER_LIMIT, channels: FREE_CHANNEL_LIMIT }

/** Memoizado por requisição: o título e a página usam a mesma leitura. */
const loadAccount = cache(async (accountId: string) => {
  const viewer = await getMasterViewer()
  if (!viewer.isMaster || !z.guid().safeParse(accountId).success) return { status: 'missing' as const }
  const { data, error } = await viewer.supabase.rpc('platform_account_detail', { p_workspace_id: accountId })
  if (error) {
    console.error('[platform] platform_account_detail', error.code, error.message)
    return { status: 'failed' as const }
  }
  if (data === null) return { status: 'missing' as const }
  const parsed = accountDetailSchema.safeParse(data)
  if (!parsed.success) {
    console.error('[platform] ficha fora do formato', parsed.error.issues.slice(0, 5).map((i) => `${i.path.join('.')}: ${i.message}`))
    return { status: 'failed' as const }
  }
  return { status: 'ok' as const, detail: parsed.data }
})

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const account = await loadAccount((await params).accountId)
  return account.status === 'ok' ? { title: account.detail.account.name, robots: { index: false } } : {}
}

/** Cliente no painel do Stripe (com chave de teste, o painel de teste). */
function stripeCustomerUrl(customerId: string | null): string | null {
  if (!customerId) return null
  const test = process.env.STRIPE_SECRET_KEY?.startsWith('sk_test_') ? 'test/' : ''
  return `https://dashboard.stripe.com/${test}customers/${encodeURIComponent(customerId)}`
}

const DAY_MS = 86_400_000

function BackLink() {
  return (
    <Link href="/master" className="inline-flex w-fit items-center gap-1.5 rounded-md py-1 text-sm text-slate hover:text-geyser">
      <ArrowLeft className="h-4 w-4" aria-hidden /> Todas as contas
    </Link>
  )
}

function Block({ order, wide = false, children }: { order: string; wide?: boolean; children: ReactNode }) {
  return <div className={cn('min-w-0 xl:order-none', wide && 'md:col-span-2', order)}>{children}</div>
}

export default async function AccountPage({ params }: Props) {
  await requireMaster()
  const loaded = await loadAccount((await params).accountId)
  if (loaded.status === 'missing') notFound()
  if (loaded.status === 'failed') {
    return (
      <>
        <BackLink />
        <div className="rounded-[20px]" style={PANEL_STYLE}>
          <LoadError message="Não foi possível carregar a ficha desta conta." />
        </div>
      </>
    )
  }

  const { detail } = loaded
  const { account, owner, leads, messages, deals } = detail
  // Um só "agora" para a tela inteira, no horário de Brasília, como no painel.
  const now = new Date()
  // Datas em Brasília, como no painel; valores na moeda da conta.
  const format = createFormatters({ currency: account.currency })
  const ctx: PanelContext = { format, now }
  const today = format.today(now)
  const usage = usageOf(detail)
  const source = planSource(detail)
  const ageDays = Math.floor((now.getTime() - Date.parse(account.created_at)) / DAY_MS)
  const lastActivity = lastActivityAt(detail)
  const idleDays = lastActivity ? Math.floor((now.getTime() - Date.parse(lastActivity)) / DAY_MS) : 0
  const stripeUrl = stripeCustomerUrl(account.stripe_customer_id)
  const isTest = (owner?.is_test ?? false) || detail.members.length === 0

  const change: ChangePlanProps = {
    accountId: account.id,
    accountName: account.name,
    plan: account.plan,
    isPaid: source === 'paid',
    stripeUrl,
    grant: source !== 'free' && detail.grant ? { reason: detail.grant.reason, note: detail.grant.note, expiresOn: detail.grant.expires_on } : null,
    usage,
    limits: LIMITS,
    today,
    lastEventId: detail.plan_events[0]?.id ?? null,
  }

  const weeks: ChartWeek[] = detail.weeks.map((w) => ({
    start: w.start,
    label: `${format.dateShort(w.start)} a ${format.dateShort(addDays(w.start, 6))}`,
    short: format.dateShort(w.start),
    leads: w.leads,
    messages: w.messages,
    won: w.won,
    wonValueText: format.currencyValue(w.won_value),
  }))

  const messages30 = messages.received_last30 + messages.sent_last30

  return (
    <>
      <div className="flex flex-col gap-4">
        <BackLink />
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <h2 className="min-w-0 text-[26px] font-bold leading-8 tracking-[-0.03em] text-heading [overflow-wrap:anywhere]">{account.name}</h2>
              <PlanBadge plan={account.plan} />
              {isTest && <Badge variant="outline">Conta de teste</Badge>}
            </div>
            <p className="mt-1.5 text-sm text-slate [overflow-wrap:anywhere]">
              {owner ? [owner.name, owner.email].filter(Boolean).join(' · ') : 'Sem dono'} · cliente desde {format.date(account.created_at)}
            </p>
          </div>
          <div className="flex gap-2">
            <ChangePlanDialog {...change} className="flex-1 sm:flex-none" />
            <EnterButton accountId={account.id} accountName={account.name} />
          </div>
        </div>
      </div>

      <section aria-label="Resumo da conta" className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        <StatTile title="Última atividade" value={lastActivity ? (idleDays >= 30 ? `há ${format.number(idleDays)} dias` : format.relative(lastActivity, now)) : 'Nenhuma'} hint={lastActivity ? format.dateTime(lastActivity) : 'A conta ainda não foi usada'} />
        <StatTile
          title="Leads em 30 dias"
          value={format.number(leads.last30)}
          hint={compareText(leads.last30, leads.prev30, ageDays) ?? `${format.number(leads.total)} no total`}
        />
        <StatTile
          title="Mensagens em 30 dias"
          value={format.number(messages30)}
          hint={`${format.number(messages.received_last30)} recebidas e ${format.number(messages.sent_last30)} enviadas`}
        />
        <StatTile
          title="Vendas em 30 dias"
          value={format.currencyValue(deals.won_value_last30)}
          hint={[deals.won_last30 === 1 ? '1 negócio ganho' : `${format.number(deals.won_last30)} negócios ganhos`, compareText(deals.won_last30, deals.won_prev30, ageDays)].filter(Boolean).join(', ')}
        />
      </section>

      {/* Tela larga: duas colunas soltas. Telas menores: uma lista só, com o plano logo depois do resumo de uso. */}
      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_360px] xl:items-start">
        <div className="contents xl:flex xl:min-w-0 xl:flex-col xl:gap-5">
          <Block wide order="order-1">
            <AttentionPanel signals={attentionSignals(detail, { nowMs: now.getTime(), today, limits: LIMITS, date: format.date })} />
          </Block>
          <Block wide order="order-2">
            <ActivityChart weeks={weeks} emptyText={ageDays < 7 ? 'Conta nova: o gráfico aparece quando houver movimento.' : 'Nenhum movimento nas últimas 12 semanas.'} />
          </Block>
          <Block wide order="order-4"><SalesPanel detail={detail} ctx={ctx} /></Block>
          <Block wide order="order-5"><TeamPanel detail={detail} ctx={ctx} /></Block>
          <Block wide order="order-6"><IntegrationsPanel detail={detail} ctx={ctx} /></Block>
          <Block wide order="order-8"><TimelinePanel events={timelineOf(detail, { reason: reasonLabel, date: format.date })} ctx={ctx} /></Block>
        </div>
        <div className="contents xl:flex xl:min-w-0 xl:flex-col xl:gap-5">
          <Block order="order-3"><PlanPanel detail={detail} source={source} usage={usage} limits={LIMITS} change={change} ctx={ctx} /></Block>
          <Block order="order-3"><StepsPanel steps={firstSteps(detail)} ctx={ctx} /></Block>
          <Block order="order-7"><ProfilePanel detail={detail} stripeUrl={stripeUrl} ctx={ctx} /></Block>
          <Block order="order-7"><FeaturesPanel detail={detail} ctx={ctx} /></Block>
          <Block wide order="order-9"><AccessPanel detail={detail} ctx={ctx} /></Block>
        </div>
      </div>
    </>
  )
}
