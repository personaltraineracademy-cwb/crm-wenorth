import { createServiceClient } from '@/lib/supabase/service'

/**
 * Renova os tokens do Instagram (login do Instagram, não do Facebook).
 * Documentação da Meta: GET graph.instagram.com/refresh_access_token
 *   ?grant_type=ig_refresh_token&access_token=<token longo>
 * O token precisa ter mais de 24h e não pode estar vencido; o novo vale 60 dias
 * e a resposta traz expires_in (segundos).
 *
 * Regras:
 * - Renova quem vence em até 10 dias ou não tem data de validade gravada.
 * - Token já vencido: não há como renovar; o canal fica com erro "reconecte".
 * - Recusa de autenticação da Meta (190 / OAuthException): canal com erro visível.
 * - Falha de rede ou 5xx: não mexe no status (tenta de novo na próxima execução).
 * Nada de token em log nem no retorno.
 */

const DAY_MS = 24 * 60 * 60 * 1000
const REFRESH_WINDOW_MS = 10 * DAY_MS
const DEFAULT_EXPIRES_IN = 60 * 24 * 60 * 60
const TIMEOUT_MS = 15_000

const RECONNECT_MESSAGE =
  'O acesso ao Instagram expirou ou foi revogado. Conecte o Instagram de novo em Configurações → Canais.'

export type RefreshInstagramTokensResult = {
  success: boolean
  checked: number
  refreshed: number
  markedError: number
  failed: number
}

type GraphErrorBody = { error?: { code?: unknown; type?: unknown } }

function isAuthError(status: number, body: GraphErrorBody | null) {
  const code = body?.error?.code
  return code === 190 || code === 102 || body?.error?.type === 'OAuthException' || status === 401
}

export async function refreshInstagramTokens(now: Date = new Date()): Promise<RefreshInstagramTokensResult> {
  const supabase = createServiceClient()
  const result: RefreshInstagramTokensResult = { success: true, checked: 0, refreshed: 0, markedError: 0, failed: 0 }
  const limit = new Date(now.getTime() + REFRESH_WINDOW_MS).toISOString()

  const { data: connections, error } = await supabase
    .from('channel_connections')
    .select('id, workspace_id, access_token, token_expires_at, connected_at, updated_at')
    .eq('provider', 'instagram')
    .eq('status', 'connected')
    .or(`token_expires_at.is.null,token_expires_at.lte.${limit}`)

  if (error) {
    console.error('[cron/refresh-instagram-tokens] Não foi possível listar as conexões', error.code)
    return { ...result, success: false }
  }

  const markError = async (id: string, workspaceId: string) => {
    const { error: updateError } = await supabase
      .from('channel_connections')
      .update({ status: 'error', error_message: RECONNECT_MESSAGE })
      .eq('id', id)
      .eq('workspace_id', workspaceId)
      .eq('status', 'connected')
    if (updateError) {
      result.failed++
      result.success = false
    } else {
      result.markedError++
    }
  }

  for (const conn of connections ?? []) {
    result.checked++
    const token = conn.access_token
    const expiresAt = conn.token_expires_at ? new Date(conn.token_expires_at).getTime() : null

    if (!token || (expiresAt !== null && expiresAt <= now.getTime())) {
      await markError(conn.id, conn.workspace_id)
      continue
    }

    // A Meta só renova tokens com mais de 24h. Usa a última atualização da conexão como referência.
    const issuedAt = new Date(conn.updated_at || conn.connected_at).getTime()
    if (Number.isFinite(issuedAt) && now.getTime() - issuedAt < DAY_MS) continue

    try {
      const url = new URL('https://graph.instagram.com/refresh_access_token')
      url.searchParams.set('grant_type', 'ig_refresh_token')
      url.searchParams.set('access_token', token)
      // no-store: nesta rota o Next guardaria a resposta e devolveria o mesmo token para sempre.
      const res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) })
      const body = (await res.json().catch(() => null)) as (GraphErrorBody & { access_token?: unknown; expires_in?: unknown }) | null

      if (!res.ok) {
        if (isAuthError(res.status, body)) {
          await markError(conn.id, conn.workspace_id)
        } else {
          // Instabilidade da Meta: tenta de novo na próxima execução, sem derrubar o canal.
          console.warn('[cron/refresh-instagram-tokens] A Meta não renovou agora', res.status)
          result.failed++
          result.success = false
        }
        continue
      }

      const newToken = typeof body?.access_token === 'string' && body.access_token ? body.access_token : null
      if (!newToken) {
        result.failed++
        result.success = false
        continue
      }
      const expiresIn = typeof body?.expires_in === 'number' && body.expires_in > 0 ? body.expires_in : DEFAULT_EXPIRES_IN

      const { error: updateError } = await supabase
        .from('channel_connections')
        .update({
          access_token: newToken,
          token_expires_at: new Date(now.getTime() + expiresIn * 1000).toISOString(),
          error_message: null,
        })
        .eq('id', conn.id)
        .eq('workspace_id', conn.workspace_id)

      if (updateError) {
        console.error('[cron/refresh-instagram-tokens] Token renovado, mas não gravado', updateError.code)
        result.failed++
        result.success = false
      } else {
        result.refreshed++
      }
    } catch {
      console.warn('[cron/refresh-instagram-tokens] Sem resposta da Meta')
      result.failed++
      result.success = false
    }
  }

  return result
}
