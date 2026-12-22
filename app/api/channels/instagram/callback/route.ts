import { NextRequest, NextResponse } from 'next/server'
import { getAppUrl } from '@/lib/app-url'
import { getDefaultOwnerId, isWorkspaceAdmin } from '@/lib/auth/guards'
import { canConnectChannel, isConnectedElsewhere } from '@/lib/channels/limits'
import { INSTAGRAM_STATE_COOKIE, verifyOAuthState } from '@/lib/channels/oauth-state'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'

export const dynamic = 'force-dynamic'

const GRAPH = 'https://graph.instagram.com/v19.0'
const TIMEOUT_MS = 15_000
const DEFAULT_EXPIRES_IN = 60 * 24 * 60 * 60

function done(appUrl: string, query: string) {
  const response = NextResponse.redirect(`${appUrl}/settings/channels?${query}`)
  // O cookie de state vale para uma tentativa só.
  response.cookies.set(INSTAGRAM_STATE_COOKIE, '', { path: '/api/channels/instagram', maxAge: 0 })
  return response
}

function str(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

/**
 * Retorno do login do Instagram. Ordem: erro da Meta → state/cookie → sessão e
 * papel de admin → (só então) troca do código → conta em outro workspace e limite
 * do plano → gravação. Nenhum token vai para log ou URL de retorno.
 */
export async function GET(req: NextRequest) {
  const appUrl = getAppUrl()
  const { searchParams } = req.nextUrl

  // 1. A pessoa cancelou ou a Meta devolveu erro.
  const oauthError = searchParams.get('error')
  if (oauthError) {
    const denied = oauthError === 'access_denied' || searchParams.get('error_reason') === 'user_denied'
    return done(appUrl, `error=${denied ? 'instagram_denied' : 'invalid_callback_params'}`)
  }

  const code = searchParams.get('code')
  const appId = process.env.INSTAGRAM_APP_ID
  const appSecret = process.env.INSTAGRAM_APP_SECRET
  if (!appId || !appSecret) return done(appUrl, 'error=instagram_not_configured')
  if (!code) return done(appUrl, 'error=invalid_callback_params')

  // 2. O state precisa ser o que este navegador recebeu ao iniciar.
  const statePayload = verifyOAuthState(
    req.cookies.get(INSTAGRAM_STATE_COOKIE)?.value,
    searchParams.get('state'),
    appSecret
  )
  if (!statePayload) return done(appUrl, 'error=instagram_state_invalid')

  // 3. Mesmo usuário que iniciou, ainda admin daquele workspace.
  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  const userId = typeof claimsData?.claims?.sub === 'string' ? claimsData.claims.sub : null
  if (!userId) return done(appUrl, 'error=session_expired')
  if (userId !== statePayload.userId) return done(appUrl, 'error=instagram_state_invalid')
  const workspaceId = statePayload.workspaceId
  if (!(await isWorkspaceAdmin(workspaceId, userId))) return done(appUrl, 'error=workspace_admin_required')

  try {
    // 4. Código → token curto → token longo (60 dias).
    const tokenRes = await fetch('https://api.instagram.com/oauth/access_token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: appId,
        client_secret: appSecret,
        grant_type: 'authorization_code',
        redirect_uri: `${appUrl}/api/channels/instagram/callback`,
        code,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (!tokenRes.ok) {
      console.error('[Instagram OAuth] A troca do código falhou', tokenRes.status)
      return done(appUrl, 'error=oauth_code_exchange_failed')
    }
    const tokenData = (await tokenRes.json().catch(() => ({}))) as { access_token?: unknown; user_id?: unknown }
    const shortLivedToken = str(tokenData.access_token)
    if (!shortLivedToken) return done(appUrl, 'error=oauth_no_token')

    const longUrl = new URL('https://graph.instagram.com/access_token')
    longUrl.searchParams.set('grant_type', 'ig_exchange_token')
    longUrl.searchParams.set('client_secret', appSecret)
    longUrl.searchParams.set('access_token', shortLivedToken)
    const longRes = await fetch(longUrl, { signal: AbortSignal.timeout(TIMEOUT_MS) })
    if (!longRes.ok) {
      console.error('[Instagram OAuth] A troca pelo token longo falhou', longRes.status)
      return done(appUrl, 'error=long_lived_token_failed')
    }
    const longData = (await longRes.json().catch(() => ({}))) as { access_token?: unknown; expires_in?: unknown }
    const accessToken = str(longData.access_token)
    if (!accessToken) return done(appUrl, 'error=long_lived_token_failed')
    const expiresIn =
      typeof longData.expires_in === 'number' && longData.expires_in > 0 ? longData.expires_in : DEFAULT_EXPIRES_IN

    // 5. Perfil.
    const profileUrl = new URL(`${GRAPH}/me`)
    profileUrl.searchParams.set('fields', 'user_id,username,name,profile_picture_url')
    profileUrl.searchParams.set('access_token', accessToken)
    const profileRes = await fetch(profileUrl, { signal: AbortSignal.timeout(TIMEOUT_MS) })
    if (!profileRes.ok) {
      console.error('[Instagram OAuth] Não foi possível ler o perfil', profileRes.status)
      return done(appUrl, 'error=callback_internal_error')
    }
    const profile = (await profileRes.json().catch(() => ({}))) as Record<string, unknown>
    const igUserId = str(profile.user_id) ?? (typeof profile.user_id === 'number' ? String(profile.user_id) : null) ?? str(tokenData.user_id) ?? (typeof tokenData.user_id === 'number' ? String(tokenData.user_id) : null)
    if (!igUserId || !/^\d{1,40}$/.test(igUserId)) return done(appUrl, 'error=callback_internal_error')
    const username = str(profile.username)
    const avatar = str(profile.profile_picture_url)

    // 6. A mesma conta em dois workspaces faria um deles parar de receber.
    if (await isConnectedElsewhere(workspaceId, 'instagram', igUserId)) {
      return done(appUrl, 'error=account_connected_elsewhere')
    }

    const service = createServiceClient()
    const { data: existing } = await service
      .from('channel_connections')
      .select('id')
      .eq('workspace_id', workspaceId)
      .eq('provider', 'instagram')
      .filter('external_config->>instagramUserId', 'eq', igUserId)
      .order('connected_at', { ascending: false })
      .limit(1)
      .maybeSingle()

    if (!(await canConnectChannel(workspaceId, { ignoreConnectionId: existing?.id ?? null }))) {
      return done(appUrl, 'error=channel_limit_reached')
    }

    // 7. Recebimento de mensagens. Sem isso o canal não recebe nada: fica com erro visível.
    const subscribeUrl = new URL(`${GRAPH}/me/subscribed_apps`)
    subscribeUrl.searchParams.set('subscribed_fields', 'messages,message_reactions')
    subscribeUrl.searchParams.set('access_token', accessToken)
    const subscribeRes = await fetch(subscribeUrl, { method: 'POST', signal: AbortSignal.timeout(TIMEOUT_MS) }).catch(() => null)
    const subscribed = Boolean(subscribeRes?.ok)
    if (!subscribed) console.error('[Instagram OAuth] Falha ao ativar o recebimento', subscribeRes?.status ?? 'sem resposta')

    const fields = {
      status: subscribed ? ('connected' as const) : ('error' as const),
      error_message: subscribed
        ? null
        : 'A conta foi conectada, mas a Meta não ativou o recebimento de mensagens. Conecte de novo; se continuar, confira as permissões do app.',
      account_handle: username,
      account_name: str(profile.name) ?? username,
      account_avatar: avatar && avatar.startsWith('https://') ? avatar : null,
      access_token: accessToken,
      token_expires_at: new Date(Date.now() + expiresIn * 1000).toISOString(),
      external_config: { instagramUserId: igUserId, instagramBusinessAccountId: igUserId },
    }

    const { error: saveError } = existing
      ? await service.from('channel_connections').update(fields).eq('id', existing.id).eq('workspace_id', workspaceId)
      : await service
          .from('channel_connections')
          .insert({
            ...fields,
            workspace_id: workspaceId,
            provider: 'instagram',
            connected_by: await getDefaultOwnerId(workspaceId, userId),
          })

    // 23505: o índice único do banco recusou (a conta foi conectada em outro workspace ao mesmo tempo).
    if (saveError?.code === '23505') return done(appUrl, 'error=account_connected_elsewhere')
    // PF004: o banco recusou porque o plano Free já tem um canal conectado (dois cliques ao mesmo tempo).
    if (saveError?.code === 'PF004') return done(appUrl, 'error=channel_limit_reached')
    if (saveError) {
      console.error('[Instagram OAuth] Não foi possível salvar a conexão', saveError.code)
      return done(appUrl, 'error=callback_internal_error')
    }

    return done(appUrl, subscribed ? 'success=instagram_connected' : 'error=callback_internal_error')
  } catch {
    console.error('[Instagram OAuth] Erro inesperado no retorno')
    return done(appUrl, 'error=callback_internal_error')
  }
}
