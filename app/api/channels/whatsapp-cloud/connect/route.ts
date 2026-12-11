import { NextResponse } from 'next/server'
import { getAppUrl } from '@/lib/app-url'
import { getSessionContext, NOT_AUTHENTICATED } from '@/lib/auth/guards'
import { canConnectChannel } from '@/lib/channels/limits'
import {
  buildWhatsappCloudOnboardingUrl,
  createWhatsappCloudOnboardingCookie,
  getWhatsappCloudEnv,
} from '@/lib/channels/whatsapp-cloud'

export const dynamic = 'force-dynamic'

const COOKIE_NAME = 'pf_wa_cloud_onboarding'

/**
 * Fluxo alternativo por redirecionamento (a tela usa o Embedded Signup via /session).
 * Navegação do usuário: erros voltam para a tela de canais com um código.
 */
export async function GET() {
  const appUrl = getAppUrl()
  const back = (error: string) => NextResponse.redirect(`${appUrl}/settings/channels?error=${error}`)

  const ctx = await getSessionContext()
  if ('error' in ctx) {
    return ctx.error === NOT_AUTHENTICATED ? NextResponse.redirect(`${appUrl}/login`) : back('no_active_workspace')
  }
  if (!ctx.isAdmin) return back('workspace_admin_required')

  const env = getWhatsappCloudEnv()
  if (!env.data) return back('whatsapp_cloud_not_configured')

  if (!(await canConnectChannel(ctx.workspaceId, { ignoreProvider: 'whatsapp_cloud' }))) {
    return back('channel_limit_reached')
  }

  const response = NextResponse.redirect(buildWhatsappCloudOnboardingUrl())
  response.cookies.set({
    httpOnly: true,
    maxAge: 60 * 15,
    name: COOKIE_NAME,
    path: '/',
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    value: createWhatsappCloudOnboardingCookie({
      issuedAt: Date.now(),
      userId: ctx.userId,
      workspaceId: ctx.workspaceId,
    }),
  })
  return response
}
