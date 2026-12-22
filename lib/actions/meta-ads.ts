'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireAdmin, requireMember } from '@/lib/auth/guards'
import { encryptToken, looksLikeMetaToken, tokenHint } from '@/lib/meta-ads/core'
import { createMetaServiceClient } from '@/lib/meta-ads/db'
import { MetaApiError, fetchAdAccounts, fetchGrantedPermissions, fetchMe, type MetaAdAccount } from '@/lib/meta-ads/graph'
import { syncMetaWorkspace, tokenKey } from '@/lib/meta-ads/sync'

/**
 * Conexão do Meta Ads por token colado pelo administrador.
 * O token nunca volta para o navegador, nunca vai para log e só é guardado cifrado.
 */

export interface MetaAdsSettings {
  configured: boolean
  connection: {
    metaUserName: string | null
    tokenHint: string | null
    status: 'connected' | 'error'
    lastError: string | null
    lastSyncAt: string | null
    connectedAt: string
  } | null
  accounts: { accountId: string; name: string; currency: string | null; selected: boolean; accountStatus: number | null }[]
}

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string }

const TokenSchema = z.string().trim().min(1, 'Cole o token gerado na Meta.').max(1200)
const AccountIdsSchema = z.array(z.string().regex(/^act_\d{1,30}$/)).min(1, 'Escolha pelo menos uma conta de anúncios.').max(50)

const FIRST_SYNC_DAYS = 90

function metaFailure(error: unknown): { ok: false; error: string } {
  if (error instanceof MetaApiError) return { ok: false, error: error.message }
  return { ok: false, error: 'Não foi possível falar com a Meta agora. Tente de novo em alguns minutos.' }
}

async function validateToken(token: string): Promise<Result<{ userId: string; userName: string | null; accounts: MetaAdAccount[] }>> {
  if (!looksLikeMetaToken(token)) {
    return { ok: false, error: 'Isso não parece um token da Meta. Ele começa com "EAA" e é bem longo; copie de novo, sem espaços.' }
  }
  try {
    const me = await fetchMe(token)
    const permissions = await fetchGrantedPermissions(token).catch(() => null)
    if (permissions && !permissions.includes('ads_read') && !permissions.includes('ads_management')) {
      return { ok: false, error: 'Este token não tem a permissão ads_read. Gere outro marcando ads_read.' }
    }
    const accounts = await fetchAdAccounts(token)
    if (!accounts.length) {
      return { ok: false, error: 'O token é válido, mas não enxerga nenhuma conta de anúncios. Dê acesso à conta para o usuário do token.' }
    }
    return { ok: true, userId: me.id, userName: me.name, accounts }
  } catch (error) {
    return metaFailure(error)
  }
}

/** Passo 1: confere o token e lista as contas de anúncios, sem guardar nada. */
export async function verifyMetaAdsToken(rawToken: unknown): Promise<Result<{ userName: string | null; accounts: MetaAdAccount[] }>> {
  const guard = await requireAdmin()
  if (!guard.ok) return { ok: false, error: guard.error }
  const parsed = TokenSchema.safeParse(rawToken)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Token inválido.' }
  const result = await validateToken(parsed.data)
  if (!result.ok) return result
  return { ok: true, userName: result.userName, accounts: result.accounts }
}

/** Passo 2: guarda o token cifrado, as contas escolhidas e puxa os últimos 90 dias. */
export async function connectMetaAds(input: unknown): Promise<Result<{ rows: number; syncError?: string }>> {
  const guard = await requireAdmin()
  if (!guard.ok) return { ok: false, error: guard.error }
  const key = tokenKey()
  if (!key) return { ok: false, error: 'O servidor ainda não tem a chave para guardar o token com segurança (META_ADS_TOKEN_KEY).' }

  const parsed = z.object({ token: TokenSchema, accountIds: AccountIdsSchema }).safeParse(input)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Dados inválidos.' }
  const { token, accountIds } = parsed.data

  const check = await validateToken(token)
  if (!check.ok) return check
  const allowed = new Map(check.accounts.map((a) => [a.accountId, a]))
  if (accountIds.some((id) => !allowed.has(id))) {
    return { ok: false, error: 'Uma das contas escolhidas não está disponível para este token.' }
  }

  const { workspaceId, defaultOwnerId } = guard.ctx
  const db = createMetaServiceClient()
  const now = new Date().toISOString()

  const { data: conn, error: connError } = await db
    .from('meta_ads_connections')
    .upsert(
      {
        workspace_id: workspaceId,
        meta_user_id: check.userId,
        meta_user_name: check.userName,
        token_hint: tokenHint(token),
        status: 'connected',
        last_error: null,
        last_sync_started_at: null,
        connected_by: defaultOwnerId,
        updated_at: now,
      },
      { onConflict: 'workspace_id' },
    )
    .select('id')
    .single()
  if (connError || !conn) return { ok: false, error: 'Não foi possível salvar a conexão. Tente de novo.' }

  const { error: secretError } = await db
    .from('meta_ads_secrets')
    .upsert({ connection_id: conn.id, token_ciphertext: encryptToken(token, key), updated_at: now }, { onConflict: 'connection_id' })
  if (secretError) return { ok: false, error: 'Não foi possível guardar o token. Tente de novo.' }

  // Contas: todas as que o token enxerga ficam salvas; só as escolhidas entram no painel.
  await db.from('meta_ads_accounts').delete().eq('workspace_id', workspaceId)
  const { error: accError } = await db.from('meta_ads_accounts').insert(
    check.accounts.map((a) => ({
      workspace_id: workspaceId,
      account_id: a.accountId,
      name: a.name,
      currency: a.currency,
      timezone_name: a.timezoneName,
      account_status: a.accountStatus,
      selected: accountIds.includes(a.accountId),
      updated_at: now,
    })),
  )
  if (accError) return { ok: false, error: 'Não foi possível salvar as contas de anúncios.' }
  // Campanhas e números de contas que não estão mais escolhidas (ou de um token
  // antigo) saem: senão vendas do CRM seriam atribuídas a elas.
  await removeUnselectedAccountData(db, workspaceId, accountIds)

  const sync = await syncMetaWorkspace(db, workspaceId, FIRST_SYNC_DAYS, true)
  revalidatePath('/settings/meta-ads')
  revalidatePath('/dashboard')
  return { ok: true, rows: sync.rows, ...(sync.ok ? {} : { syncError: sync.error }) }
}

/** Apaga números diários e campanhas das contas fora da lista (ids já validados: act_<dígitos>). */
async function removeUnselectedAccountData(db: ReturnType<typeof createMetaServiceClient>, workspaceId: string, keep: string[]) {
  const list = `(${keep.join(',')})`
  await Promise.all([
    db.from('meta_ads_insights_daily').delete().eq('workspace_id', workspaceId).not('account_id', 'in', list),
    db.from('meta_ads_campaigns').delete().eq('workspace_id', workspaceId).not('account_id', 'in', list),
  ])
}

export async function updateMetaAdsAccounts(input: unknown): Promise<Result> {
  const guard = await requireAdmin()
  if (!guard.ok) return { ok: false, error: guard.error }
  const parsed = AccountIdsSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Escolha as contas.' }
  const db = createMetaServiceClient()
  const { workspaceId } = guard.ctx
  const { data: existing } = await db.from('meta_ads_accounts').select('account_id').eq('workspace_id', workspaceId)
  const known = new Set((existing ?? []).map((a) => a.account_id))
  if (parsed.data.some((id) => !known.has(id))) return { ok: false, error: 'Conta de anúncios desconhecida.' }

  for (const id of Array.from(known)) {
    await db.from('meta_ads_accounts').update({ selected: parsed.data.includes(id) }).eq('workspace_id', workspaceId).eq('account_id', id)
  }
  // Conta desmarcada sai do painel (números e campanhas); conta nova entra com os últimos 90 dias.
  await removeUnselectedAccountData(db, workspaceId, parsed.data)
  await syncMetaWorkspace(db, workspaceId, FIRST_SYNC_DAYS, true)
  revalidatePath('/settings/meta-ads')
  revalidatePath('/dashboard')
  return { ok: true }
}

/** Qualquer membro pode pedir atualização; a rotina ignora pedidos seguidos (2 min). */
export async function refreshMetaAds(): Promise<Result<{ rows: number; skipped: boolean }>> {
  const guard = await requireMember()
  if (!guard.ok) return { ok: false, error: guard.error }
  const result = await syncMetaWorkspace(createMetaServiceClient(), guard.ctx.workspaceId, 7)
  revalidatePath('/dashboard')
  if (!result.ok) return { ok: false, error: result.error ?? 'Não foi possível atualizar.' }
  return { ok: true, rows: result.rows, skipped: result.skipped === true }
}

/** Apaga token, contas e números deste workspace. */
export async function disconnectMetaAds(): Promise<Result> {
  const guard = await requireAdmin()
  if (!guard.ok) return { ok: false, error: guard.error }
  const db = createMetaServiceClient()
  const { workspaceId } = guard.ctx
  const steps = await Promise.all([
    db.from('meta_ads_insights_daily').delete().eq('workspace_id', workspaceId),
    db.from('meta_ads_campaigns').delete().eq('workspace_id', workspaceId),
    db.from('meta_ads_accounts').delete().eq('workspace_id', workspaceId),
  ])
  // A conexão por último: apagar ela apaga o token junto (on delete cascade).
  const { error } = await db.from('meta_ads_connections').delete().eq('workspace_id', workspaceId)
  if (error || steps.some((s) => s.error)) return { ok: false, error: 'Não foi possível desconectar por completo. Tente de novo.' }
  revalidatePath('/settings/meta-ads')
  revalidatePath('/dashboard')
  return { ok: true }
}

export async function getMetaAdsSettings(): Promise<MetaAdsSettings> {
  const guard = await requireMember()
  if (!guard.ok) return { configured: !!tokenKey(), connection: null, accounts: [] }
  const db = createMetaServiceClient()
  const { workspaceId } = guard.ctx
  const [{ data: conn }, { data: accounts }] = await Promise.all([
    db
      .from('meta_ads_connections')
      .select('meta_user_name, token_hint, status, last_error, last_sync_at, created_at')
      .eq('workspace_id', workspaceId)
      .maybeSingle(),
    db.from('meta_ads_accounts').select('account_id, name, currency, selected, account_status').eq('workspace_id', workspaceId).order('name'),
  ])
  return {
    configured: !!tokenKey(),
    connection: conn
      ? {
          metaUserName: conn.meta_user_name,
          tokenHint: conn.token_hint,
          status: conn.status,
          lastError: conn.last_error,
          lastSyncAt: conn.last_sync_at,
          connectedAt: conn.created_at,
        }
      : null,
    accounts: (accounts ?? []).map((a) => ({
      accountId: a.account_id,
      name: a.name,
      currency: a.currency,
      selected: a.selected,
      accountStatus: a.account_status,
    })),
  }
}
