import { NextResponse } from 'next/server'
import { getAppUrl } from '@/lib/app-url'
import { getSessionContext, NOT_AUTHENTICATED } from '@/lib/auth/guards'
import { canConnectChannel } from '@/lib/channels/limits'
import { INSTAGRAM_STATE_COOKIE, OAUTH_STATE_TTL_SECONDS, createOAuthState } from '@/lib/channels/oauth-state'

export const dynamic = 'force-dynamic'

function back(appUrl: string, error: string) {
  return NextResponse.redirect(`${appUrl}/settings/channels?error=${error}`)
}

/** Início do login do Instagram. Navegação do usuário: erros voltam para a tela de canais com um código. */
export async function GET() {
  const appUrl = getAppUrl()

  const ctx = await getSessionContext()
  if ('error' in ctx) {
    return NextResponse.redirect(ctx.error === NOT_AUTHENTICATED ? `${appUrl}/login` : `${appUrl}/settings/channels?error=no_active_workspace`)
  }
  if (!ctx.isAdmin) return back(appUrl, 'workspace_admin_required')

  const appId = process.env.INSTAGRAM_APP_ID
  const appSecret = process.env.INSTAGRAM_APP_SECRET
  if (!appId || !appSecret) {
    console.error('[Instagram OAuth] INSTAGRAM_APP_ID ou INSTAGRAM_APP_SECRET não configurado')
    return back(appUrl, 'instagram_not_configured')
  }

  // Reconectar o Instagram não conta contra o limite; outro canal conectado conta.
  if (!(await canConnectChannel(ctx.workspaceId, { ignoreProvider: 'instagram' }))) {
    return back(appUrl, 'channel_limit_reached')
  }

  const { state, cookieValue } = createOAuthState({ workspaceId: ctx.workspaceId, userId: ctx.userId }, appSecret)

  const authorizeUrl = new URL('https://www.instagram.com/oauth/authorize')
  authorizeUrl.searchParams.set('client_id', appId)
  authorizeUrl.searchParams.set('redirect_uri', `${appUrl}/api/channels/instagram/callback`)
  authorizeUrl.searchParams.set('scope', ['instagram_business_basic', 'instagram_business_manage_messages'].join(','))
  authorizeUrl.searchParams.set('response_type', 'code')
  authorizeUrl.searchParams.set('state', state)

  const response = NextResponse.redirect(authorizeUrl.toString())
  response.cookies.set(INSTAGRAM_STATE_COOKIE, cookieValue, {
    httpOnly: true,
    secure: appUrl.startsWith('https://'),
    sameSite: 'lax',
    path: '/api/channels/instagram',
    maxAge: OAUTH_STATE_TTL_SECONDS,
  })
  return response
}
