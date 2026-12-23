import { AccessHistory, type AccessRow } from '@/components/platform/AccessHistory'
import { AccountsPanel, type AccountItem } from '@/components/platform/AccountsPanel'
import { summarizeAccounts } from '@/components/platform/accounts-view'
import { LoadError } from '@/components/platform/LoadError'
import { requireMaster } from '@/components/platform/master-access'
import { PANEL_STYLE, Panel, StatTile } from '@/components/dashboard/dashboard-ui'
import { fetchAllRows } from '@/lib/supabase/fetch-all'
import { formatDate } from '@/lib/utils/formatters'
import { createFormatters } from '@/lib/utils/locale'

export default async function MasterPage() {
  const { supabase } = await requireMaster()

  const [accounts, history] = await Promise.all([
    fetchAllRows((from, to) => supabase.rpc('platform_accounts').order('id').range(from, to)),
    supabase.rpc('platform_access_history', { p_limit: 30 }),
  ])
  if (accounts.error) console.error('[platform] platform_accounts', accounts.error)
  if (history.error) console.error('[platform] platform_access_history', history.error.message)

  // Um só "agora" para a tela inteira. Os textos de data saem prontos do servidor,
  // então o navegador não recalcula nada (sem divergência na hidratação).
  const now = new Date()
  const format = createFormatters()

  const items: AccountItem[] = accounts.data.map((account) => ({
    ...account,
    lastActivity: account.last_activity_at
      ? { relative: format.relative(account.last_activity_at, now), full: format.dateTime(account.last_activity_at) }
      : null,
    createdText: formatDate(account.created_at),
    leadsText: format.number(account.leads),
    leads30dText: format.number(account.leads_30d),
    openValueText: createFormatters({ currency: account.currency }).currencyValue(Number(account.open_value), { cents: 'always' }),
  }))
  const summary = summarizeAccounts(items, now.getTime())

  return (
    <>
      {accounts.error ? (
        <div className="rounded-[20px]" style={PANEL_STYLE}>
          <LoadError message="Não foi possível carregar as contas." />
        </div>
      ) : (
        <>
          <section aria-label="Resumo das contas de clientes" className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
            <StatTile title="Contas" value={format.number(summary.accounts)} hint="Contas de clientes" />
            <StatTile title="Contas ativas" value={format.number(summary.active7d)} hint="Com movimento nos últimos 7 dias" />
            <StatTile title="Leads recebidos" value={format.number(summary.leads30d)} hint="Nos últimos 30 dias" />
            <StatTile title="Plano Pro" value={format.number(summary.pro)} hint="Contas no plano Pro" />
          </section>
          <AccountsPanel accounts={items} />
        </>
      )}

      <Panel title="Últimos acessos" subtitle="Quem entrou em qual conta (os 30 mais recentes)">
        {history.error ? (
          <LoadError message="Não foi possível carregar os últimos acessos." />
        ) : (
          <AccessHistory rows={(history.data ?? []) satisfies AccessRow[]} nowMs={now.getTime()} />
        )}
      </Panel>
    </>
  )
}
