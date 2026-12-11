import { decryptToken } from './core'
import { MetaApiError, fetchCampaigns, fetchDailyInsights } from './graph'
import type { MetaDb } from './db'

/**
 * Copia os números das contas escolhidas para meta_ads_insights_daily.
 * A Meta ainda ajusta números de até 28 dias atrás, por isso a rotina de hora
 * em hora relê os últimos dias e, uma vez por dia, o mês inteiro.
 */

export interface SyncResult {
  ok: boolean
  rows: number
  error?: string
}

/** Uma atualização por vez: outra pedida dentro desse intervalo é ignorada. */
const MIN_INTERVAL_MS = 2 * 60_000

export function tokenKey(): string | null {
  const key = process.env.META_ADS_TOKEN_KEY
  return key && key.length >= 40 ? key : null
}

/** Dia (AAAA-MM-DD) no fuso da conta de anúncios. */
export function dayInZone(date: Date, timeZone: string | null): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: timeZone || 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date)
  } catch {
    return date.toISOString().slice(0, 10)
  }
}

export async function syncMetaWorkspace(db: MetaDb, workspaceId: string, days: number, force = false): Promise<SyncResult> {
  const key = tokenKey()
  if (!key) return { ok: false, rows: 0, error: 'A chave de cifragem do Meta Ads não está configurada no servidor.' }

  const { data: conn, error: connError } = await db
    .from('meta_ads_connections')
    .select('id, last_sync_started_at')
    .eq('workspace_id', workspaceId)
    .maybeSingle()
  if (connError) return { ok: false, rows: 0, error: 'Não foi possível ler a conexão do Meta Ads.' }
  if (!conn) return { ok: false, rows: 0, error: 'O Meta Ads não está conectado.' }

  const startedAt = conn.last_sync_started_at ? Date.parse(conn.last_sync_started_at) : 0
  if (!force && Date.now() - startedAt < MIN_INTERVAL_MS) {
    return { ok: true, rows: 0 }
  }
  await db.from('meta_ads_connections').update({ last_sync_started_at: new Date().toISOString() }).eq('id', conn.id)

  const { data: secret } = await db.from('meta_ads_secrets').select('token_ciphertext').eq('connection_id', conn.id).maybeSingle()
  if (!secret) return markError(db, conn.id, 'O token do Meta Ads não foi encontrado. Conecte de novo.')

  let token: string
  try {
    token = decryptToken(secret.token_ciphertext, key)
  } catch {
    return markError(db, conn.id, 'Não foi possível abrir o token guardado. Conecte o Meta Ads de novo.')
  }

  const { data: accounts } = await db
    .from('meta_ads_accounts')
    .select('account_id, timezone_name')
    .eq('workspace_id', workspaceId)
    .eq('selected', true)

  let total = 0
  try {
    for (const account of accounts ?? []) {
      const now = new Date()
      const until = dayInZone(now, account.timezone_name)
      const since = dayInZone(new Date(now.getTime() - (days - 1) * 86_400_000), account.timezone_name)

      const campaigns = await fetchCampaigns(token, account.account_id)
      if (campaigns.length) {
        const { error } = await db.from('meta_ads_campaigns').upsert(
          campaigns.map((c) => ({
            workspace_id: workspaceId,
            account_id: account.account_id,
            campaign_id: c.campaignId,
            name: c.name,
            objective: c.objective,
            effective_status: c.effectiveStatus,
            daily_budget: c.dailyBudget,
            lifetime_budget: c.lifetimeBudget,
            updated_at: new Date().toISOString(),
          })),
          { onConflict: 'workspace_id,campaign_id' },
        )
        if (error) throw new Error('campanhas')
      }

      const rows = await fetchDailyInsights(token, account.account_id, since, until)
      // Troca a janela inteira: um dia que a Meta zerou não pode ficar com o número antigo.
      const { error: delError } = await db
        .from('meta_ads_insights_daily')
        .delete()
        .eq('workspace_id', workspaceId)
        .eq('account_id', account.account_id)
        .gte('day', since)
        .lte('day', until)
      if (delError) throw new Error('limpeza')
      for (let i = 0; i < rows.length; i += 500) {
        const chunk = rows.slice(i, i + 500).map((r) => ({
          workspace_id: workspaceId,
          account_id: account.account_id,
          campaign_id: r.campaignId,
          campaign_name: r.campaignName,
          objective: r.objective,
          day: r.day,
          spend: r.spend,
          impressions: r.impressions,
          reach: r.reach,
          clicks: r.clicks,
          link_clicks: r.linkClicks,
          leads: r.leads,
          conversations: r.conversations,
          purchases: r.purchases,
          purchase_value: r.purchaseValue,
          updated_at: new Date().toISOString(),
        }))
        const { error } = await db.from('meta_ads_insights_daily').upsert(chunk, { onConflict: 'workspace_id,account_id,campaign_id,day' })
        if (error) throw new Error('números')
      }
      total += rows.length
    }
  } catch (error) {
    if (error instanceof MetaApiError) {
      // Limite de consultas não é defeito da conexão: só tenta de novo depois.
      if (error.kind === 'rate_limit') return { ok: false, rows: total, error: error.message }
      return markError(db, conn.id, error.message)
    }
    console.error('[meta-ads] falha ao gravar os números', error instanceof Error ? error.message : 'erro')
    return { ok: false, rows: total, error: 'Não foi possível gravar os números do Meta Ads.' }
  }

  await db
    .from('meta_ads_connections')
    .update({ status: 'connected', last_error: null, last_sync_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq('id', conn.id)
  return { ok: true, rows: total }
}

async function markError(db: MetaDb, connectionId: string, message: string): Promise<SyncResult> {
  await db
    .from('meta_ads_connections')
    .update({ status: 'error', last_error: message, updated_at: new Date().toISOString() })
    .eq('id', connectionId)
  return { ok: false, rows: 0, error: message }
}
