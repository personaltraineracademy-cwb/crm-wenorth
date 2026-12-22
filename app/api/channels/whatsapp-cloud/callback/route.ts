import { NextRequest, NextResponse } from 'next/server'
import { getAppUrl } from '@/lib/app-url'
import { getDefaultOwnerId, isWorkspaceAdmin } from '@/lib/auth/guards'
import { safeEqual } from '@/lib/channels/inbound'
import { canConnectChannel, isConnectedElsewhere } from '@/lib/channels/limits'
import {
  exchangeWhatsappCloudCodeForAccessToken,
  parseWhatsappCloudOnboardingCookie,
  resolveWhatsappCloudAsset,
  subscribeWhatsappCloudAppToWaba,
  type WhatsappCloudExternalConfig,
} from '@/lib/channels/whatsapp-cloud'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'

export const dynamic = 'force-dynamic'

const COOKIE_NAME = 'pf_wa_cloud_onboarding'
const GENERIC_FAILURE =
  'Não foi possível concluir a conexão do WhatsApp oficial. Conecte de novo; se continuar, confira as permissões da conta na Meta.'

function done(appUrl: string, query: string) {
  const response = NextResponse.redirect(`${appUrl}/settings/channels?${query}`)
  response.cookies.delete(COOKIE_NAME)
  return response
}

/** Só mensagens já escritas para o usuário (as nossas) vão para a tela; texto técnico da Meta não. */
function friendlyFailure(error: unknown): string {
  const message = error instanceof Error ? error.message : ''
  const isOurs = message.startsWith('A Meta ') && !/[{}]|https?:/i.test(message) && message.length < 300
  return isOurs ? message : GENERIC_FAILURE
}

/**
 * Registra a falha sem estragar um canal que já funciona: se o WhatsApp do
 * workspace está conectado, ele continua conectado (só a nova tentativa falhou).
 */
async function recordFailure(workspaceId: string, connectedBy: string, message: string) {
  const service = createServiceClient()
  const { data: existing } = await service
    .from('channel_connections')
    .select('id, status')
    .eq('workspace_id', workspaceId)
    .eq('provider', 'whatsapp_cloud')
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (existing?.status === 'connected') return
  if (existing) {
    await service
      .from('channel_connections')
      .update({ error_message: message, status: 'error' })
      .eq('id', existing.id)
      .eq('workspace_id', workspaceId)
    return
  }
  await service.from('channel_connections').insert({
    connected_by: connectedBy,
    error_message: message,
    provider: 'whatsapp_cloud',
    status: 'error',
    workspace_id: workspaceId,
  })
}

export async function GET(req: NextRequest) {
  const appUrl = getAppUrl()
  const { searchParams } = req.nextUrl

  // 1. Cookie assinado de quem iniciou (e, no fluxo da tela, o state que só aquele navegador conhece).
  const onboarding = parseWhatsappCloudOnboardingCookie(req.cookies.get(COOKIE_NAME)?.value)
  if (!onboarding) return done(appUrl, 'error=whatsapp_cloud_state_invalid')
  if (onboarding.nonce) {
    const state = searchParams.get('state')
    if (!state || !safeEqual(state, onboarding.nonce)) return done(appUrl, 'error=whatsapp_cloud_state_invalid')
  }

  // 2. Mesmo usuário, ainda admin do workspace.
  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  const userId = typeof claimsData?.claims?.sub === 'string' ? claimsData.claims.sub : null
  if (!userId) return done(appUrl, 'error=session_expired')
  if (userId !== onboarding.userId) return done(appUrl, 'error=whatsapp_cloud_user_mismatch')
  const workspaceId = onboarding.workspaceId
  if (!(await isWorkspaceAdmin(workspaceId, userId))) return done(appUrl, 'error=workspace_admin_required')

  // 3. Cancelado ou recusado pela pessoa: nada muda no canal.
  const code = searchParams.get('code')
  if (searchParams.get('error') || !code) {
    const denied = searchParams.get('error') === 'access_denied' || searchParams.get('error_reason') === 'user_denied'
    return done(appUrl, `error=${denied || !searchParams.get('error') ? 'whatsapp_cloud_denied' : 'whatsapp_cloud_onboarding_failed'}`)
  }

  const connectedBy = await getDefaultOwnerId(workspaceId, userId)

  const hints = {
    businessId: searchParams.get('business_id') ?? searchParams.get('businessId'),
    phoneNumberId: searchParams.get('phone_number_id'),
    wabaId: searchParams.get('waba_id'),
  }

  try {
    const accessToken = await exchangeWhatsappCloudCodeForAccessToken(code)
    const asset = await resolveWhatsappCloudAsset(accessToken, hints)

    // 4. O mesmo número em dois workspaces faria um deles parar de receber.
    if (await isConnectedElsewhere(workspaceId, 'whatsapp_cloud', asset.phoneNumberId)) {
      return done(appUrl, 'error=account_connected_elsewhere')
    }

    const service = createServiceClient()
    const { data: existingByPhone } = await service
      .from('channel_connections')
      .select('id')
      .eq('workspace_id', workspaceId)
      .eq('provider', 'whatsapp_cloud')
      .filter('external_config->>phoneNumberId', 'eq', asset.phoneNumberId)
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    const existing =
      existingByPhone ??
      (
        await service
          .from('channel_connections')
          .select('id')
          .eq('workspace_id', workspaceId)
          .eq('provider', 'whatsapp_cloud')
          .order('updated_at', { ascending: false })
          .limit(1)
          .maybeSingle()
      ).data

    if (!(await canConnectChannel(workspaceId, { ignoreConnectionId: existing?.id ?? null }))) {
      return done(appUrl, 'error=channel_limit_reached')
    }

    const webhookSubscribedAt = await subscribeWhatsappCloudAppToWaba(accessToken, asset.wabaId)
    const externalConfig: WhatsappCloudExternalConfig = {
      appId: process.env.WHATSAPP_CLOUD_APP_ID,
      businessId: asset.businessId,
      businessName: asset.businessName,
      displayPhoneNumber: asset.displayPhoneNumber,
      onboardingType: 'coexistence',
      phoneNumberId: asset.phoneNumberId,
      qualityRating: asset.qualityRating,
      verifiedName: asset.verifiedName,
      wabaId: asset.wabaId,
      wabaName: asset.wabaName,
      webhookSubscribedAt,
    }

    const payload = {
      access_token: accessToken,
      account_avatar: null,
      account_handle: asset.displayPhoneNumber,
      account_name: asset.verifiedName || asset.wabaName || 'WhatsApp Business',
      connected_by: connectedBy,
      error_message: null,
      external_config: externalConfig,
      status: 'connected' as const,
      token_expires_at: null,
    }

    const { error: saveError } = existing
      ? await service.from('channel_connections').update(payload).eq('id', existing.id).eq('workspace_id', workspaceId)
      : await service.from('channel_connections').insert({ ...payload, provider: 'whatsapp_cloud', workspace_id: workspaceId })

    // 23505: o índice único do banco recusou (o número foi conectado em outro workspace ao mesmo tempo).
    if (saveError?.code === '23505') return done(appUrl, 'error=account_connected_elsewhere')
    // PF004: o banco recusou porque o plano Free já tem um canal conectado (dois cliques ao mesmo tempo).
    if (saveError?.code === 'PF004') return done(appUrl, 'error=channel_limit_reached')
    if (saveError) {
      console.error('[WhatsApp Cloud] Não foi possível salvar a conexão', saveError.code)
      await recordFailure(workspaceId, connectedBy, GENERIC_FAILURE)
      return done(appUrl, 'error=whatsapp_cloud_callback_failed')
    }

    return done(appUrl, 'success=whatsapp_cloud_connected')
  } catch (error) {
    console.error('[WhatsApp Cloud] Falha ao concluir a conexão')
    await recordFailure(workspaceId, connectedBy, friendlyFailure(error))
    return done(appUrl, 'error=whatsapp_cloud_callback_failed')
  }
}
