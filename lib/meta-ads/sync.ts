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
  /** Não atualizou porque outra atualização começou há menos de 2 minutos. */
  skipped?: boolean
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
    return { ok: true, rows: 0, skipped: true }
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

  // Cada conta é independente: uma conta sem permissão não impede as outras.
  // Token vencido vale para todas (para tudo); limite de consultas também
  // (tenta de novo depois).
  const stamp = new Date().toISOString()
  let total = 0
  const failures: Array<{ accountId: string; error: unknown }> = []
  for (const account of accounts ?? []) {
    try {
      total += await syncAccount(db, token, workspaceId, account, days, stamp)
    } catch (error) {
      if (error instanceof MetaApiError && error.kind === 'rate_limit') return { ok: false, rows: total, error: error.message }
      if (error instanceof MetaApiError && error.kind === 'token') return markError(db, conn.id, error.message)
      if (!(error instanceof MetaApiError)) {
        console.error('[meta-ads] falha ao gravar os números', error instanceof Error ? error.message : 'erro')
      }
      failures.push({ accountId: account.account_id, error })
    }
  }

  if (failures.length > 0) {
    const first = failures[0].error
    const base = first instanceof MetaApiError ? first.message : 'Não foi possível gravar os números do Meta Ads.'
    const allFailed = failures.length === (accounts ?? []).length
    if (allFailed && first instanceof MetaApiError) return markError(db, conn.id, base)
    const message = allFailed ? base : `${base} Conta(s) com problema: ${failures.map((f) => f.accountId).join(', ')}. As outras foram atualizadas.`
    await db
      .from('meta_ads_connections')
      .update({ last_error: message, last_sync_at: allFailed ? undefined : new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq('id', conn.id)
    return { ok: false, rows: total, error: message }
  }

  await db
    .from('meta_ads_connections')
    .update({ status: 'connected', last_error: null, last_sync_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq('id', conn.id)
  return { ok: true, rows: total }
}

interface SyncAccount {
  account_id: string
  timezone_name: string | null
}

/** Copia campanhas e números de uma conta. Devolve quantas linhas de números gravou. */
async function syncAccount(db: MetaDb, token: string, workspaceId: string, account: SyncAccount, days: number, stamp: string): Promise<number> {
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
        updated_at: stamp,
      })),
      { onConflict: 'workspace_id,campaign_id' },
    )
    if (error) throw new Error('campanhas')
  }

  const rows = await fetchDailyInsights(token, account.account_id, since, until)
  // Grava primeiro e só depois tira da janela o que a Meta não devolveu mais
  // (dia zerado). Se a gravação falhar no meio, os números antigos continuam.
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
      updated_at: stamp,
    }))
    const { error } = await db.from('meta_ads_insights_daily').upsert(chunk, { onConflict: 'workspace_id,account_id,campaign_id,day' })
    if (error) throw new Error('números')
  }
  // Tira da janela só os pares campanha + dia que a Meta não devolveu desta
  // vez. Comparar pelo par (e não pela hora da gravação) não apaga números de
  // outra atualização que rodou ao mesmo tempo.
  const returned = new Set(rows.map((r) => `${r.campaignId}|${r.day}`))
  const { data: existing, error: readError } = await db
    .from('meta_ads_insights_daily')
    .select('campaign_id, day')
    .eq('workspace_id', workspaceId)
    .eq('account_id', account.account_id)
    .gte('day', since)
    .lte('day', until)
  if (readError) throw new Error('limpeza')
  const staleByCampaign = new Map<string, string[]>()
  for (const row of existing ?? []) {
    if (returned.has(`${row.campaign_id}|${row.day}`)) continue
    staleByCampaign.set(row.campaign_id, [...(staleByCampaign.get(row.campaign_id) ?? []), row.day])
  }
  for (const [campaignId, days] of Array.from(staleByCampaign)) {
    const { error: delError } = await db
      .from('meta_ads_insights_daily')
      .delete()
      .eq('workspace_id', workspaceId)
      .eq('account_id', account.account_id)
      .eq('campaign_id', campaignId)
      .in('day', days)
    if (delError) throw new Error('limpeza')
  }
  return rows.length
}

async function markError(db: MetaDb, connectionId: string, message: string): Promise<SyncResult> {
  await db
    .from('meta_ads_connections')
    .update({ status: 'error', last_error: message, updated_at: new Date().toISOString() })
    .eq('id', connectionId)
  return { ok: false, rows: 0, error: message }
}
