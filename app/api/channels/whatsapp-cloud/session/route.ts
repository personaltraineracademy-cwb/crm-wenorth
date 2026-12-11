import { randomBytes } from 'crypto'
import { NextResponse } from 'next/server'
import { getSessionContext, NOT_AUTHENTICATED } from '@/lib/auth/guards'
import { CHANNEL_LIMIT_MESSAGE, canConnectChannel } from '@/lib/channels/limits'
import {
  createWhatsappCloudOnboardingCookie,
  getMetaGraphVersion,
  getWhatsappCloudEnv,
} from '@/lib/channels/whatsapp-cloud'

export const dynamic = 'force-dynamic'

const COOKIE_NAME = 'pf_wa_cloud_onboarding'

function json(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
}

/** Dados para abrir o cadastro do WhatsApp oficial (Embedded Signup) no navegador. Só admin. */
export async function GET() {
  const ctx = await getSessionContext()
  if ('error' in ctx) return json({ error: ctx.error }, ctx.error === NOT_AUTHENTICATED ? 401 : 403)
  if (!ctx.isAdmin) return json({ error: 'Apenas administradores podem conectar canais.' }, 403)

  const env = getWhatsappCloudEnv()
  if (!env.data) {
    console.error('[WhatsApp Cloud] Variáveis de ambiente ausentes')
    return json({ error: 'A conexão com o WhatsApp oficial ainda não está disponível neste ambiente.' }, 503)
  }

  if (!(await canConnectChannel(ctx.workspaceId, { ignoreProvider: 'whatsapp_cloud' }))) {
    return json({ error: CHANNEL_LIMIT_MESSAGE }, 403)
  }

  // O navegador devolve este número no retorno; um link forjado por outra pessoa não o tem.
  const state = randomBytes(24).toString('base64url')

  const response = json({
    appId: env.data.appId,
    configId: env.data.configId,
    graphVersion: getMetaGraphVersion(),
    state,
  })
  response.cookies.set({
    httpOnly: true,
    maxAge: 60 * 15,
    name: COOKIE_NAME,
    path: '/',
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    value: createWhatsappCloudOnboardingCookie({
      issuedAt: Date.now(),
      nonce: state,
      userId: ctx.userId,
      workspaceId: ctx.workspaceId,
    }),
  })
  return response
}
