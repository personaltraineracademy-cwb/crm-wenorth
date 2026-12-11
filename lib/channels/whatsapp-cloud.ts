import crypto from 'crypto'

const DEFAULT_META_GRAPH_VERSION = 'v25.0'

export type WhatsappCloudExternalConfig = {
  appId?: string
  businessId?: string | null
  businessName?: string | null
  onboardingType?: 'coexistence'
  phoneNumberId?: string | null
  displayPhoneNumber?: string | null
  qualityRating?: string | null
  verifiedName?: string | null
  wabaId?: string | null
  wabaName?: string | null
  webhookSubscribedAt?: string | null
}

type WhatsappCloudAssetHints = {
  businessId?: string | null
  phoneNumberId?: string | null
  wabaId?: string | null
}

type WhatsappCloudEnv = {
  appId: string
  appSecret: string
  configId: string
  redirectUri: string
  webhookVerifyToken: string
}

type OnboardingCookiePayload = {
  issuedAt: number
  userId: string
  workspaceId: string
  /** Número aleatório que o navegador devolve no retorno (?state=). Opcional para o fluxo por redirecionamento. */
  nonce?: string
}

type MetaPhoneNumber = {
  display_phone_number?: string
  id: string
  quality_rating?: string
  verified_name?: string
}

type MetaWaba = {
  businessId: string | null
  businessName: string | null
  id: string
  name?: string
  phoneNumber: MetaPhoneNumber
}

type GraphEdgeResponse<T> = {
  data?: T[]
}

type MetaGraphErrorPayload = {
  error?: {
    code?: number
    error_subcode?: number
    message?: string
    type?: string
  }
}

class MetaGraphRequestError extends Error {
  code?: number
  errorSubcode?: number
  path: string
  raw: string

  constructor(path: string, raw: string) {
    let parsed: MetaGraphErrorPayload | null = null
    try {
      parsed = JSON.parse(raw) as MetaGraphErrorPayload
    } catch {
      parsed = null
    }

    const graphMessage = parsed?.error?.message
    super(`Falha na Graph API (${path}): ${raw}`)
    this.name = 'MetaGraphRequestError'
    this.code = parsed?.error?.code
    this.errorSubcode = parsed?.error?.error_subcode
    this.path = path
    this.raw = raw

    if (graphMessage) {
      this.message = `Falha na Graph API (${path}): ${graphMessage}`
    }
  }
}

export function createWhatsappCloudAppSecretProof(accessToken: string) {
  const env = getWhatsappCloudEnv()
  if (!env.data) {
    throw new Error(env.error ?? 'Configuração do WhatsApp Cloud ausente')
  }

  return crypto.createHmac('sha256', env.data.appSecret).update(accessToken).digest('hex')
}

export function getMetaGraphVersion() {
  const configured = process.env.WHATSAPP_CLOUD_GRAPH_VERSION?.trim()
  return configured && configured.length > 0 ? configured : DEFAULT_META_GRAPH_VERSION
}

function getMetaGraphBaseUrl() {
  return `https://graph.facebook.com/${getMetaGraphVersion()}`
}

function getMetaOAuthBaseUrl() {
  return `${getMetaGraphBaseUrl()}/oauth/access_token`
}

function normalizeMetaId(value: string | null | undefined) {
  const normalized = value?.trim()
  return normalized && normalized.length > 0 ? normalized : null
}

function isPermissionDenied(error: unknown) {
  if (error instanceof MetaGraphRequestError) {
    return error.code === 100 && /permission/i.test(error.message)
  }

  return error instanceof Error && /missing permission|permission/i.test(error.message)
}

function isPlaceholderValue(value: string | undefined) {
  if (!value) return true

  const normalized = value.trim().toLowerCase()
  return (
    normalized.length === 0 ||
    normalized.includes('coloque-o-app-secret') ||
    normalized.includes('troque-por-um-token') ||
    normalized.includes('change-me')
  )
}

export function getWhatsappCloudEnv(): { data?: WhatsappCloudEnv; error?: string } {
  const appId = process.env.WHATSAPP_CLOUD_APP_ID
  const appSecret = process.env.WHATSAPP_CLOUD_APP_SECRET
  const configId = process.env.WHATSAPP_CLOUD_CONFIG_ID
  const redirectUri = process.env.WHATSAPP_CLOUD_REDIRECT_URI
  const webhookVerifyToken = process.env.WHATSAPP_CLOUD_WEBHOOK_VERIFY_TOKEN

  if (isPlaceholderValue(appId) || isPlaceholderValue(configId) || isPlaceholderValue(redirectUri)) {
    return { error: 'O WhatsApp oficial ainda não está configurado neste ambiente.' }
  }

  if (isPlaceholderValue(appSecret)) {
    return { error: 'O WhatsApp oficial ainda não está configurado neste ambiente.' }
  }

  if (isPlaceholderValue(webhookVerifyToken)) {
    return { error: 'O WhatsApp oficial ainda não está configurado neste ambiente.' }
  }

  return {
    data: {
      appId: appId!,
      appSecret: appSecret!,
      configId: configId!,
      redirectUri: redirectUri!,
      webhookVerifyToken: webhookVerifyToken!,
    },
  }
}

export function buildWhatsappCloudOnboardingUrl() {
  const env = getWhatsappCloudEnv()
  if (!env.data) {
    throw new Error(env.error ?? 'Configuração do WhatsApp Cloud ausente')
  }

  const extras = {
    featureType: 'whatsapp_business_app_onboarding',
    sessionInfoVersion: '3',
    version: 'v4',
  }

  const url = new URL('https://business.facebook.com/messaging/whatsapp/onboard/')
  url.searchParams.set('app_id', env.data.appId)
  url.searchParams.set('config_id', env.data.configId)
  url.searchParams.set('extras', JSON.stringify(extras))
  url.searchParams.set('redirect_uri', env.data.redirectUri)
  return url.toString()
}

function getStateSigningKey() {
  const env = getWhatsappCloudEnv()
  if (!env.data) {
    throw new Error(env.error ?? 'Configuração do WhatsApp Cloud ausente')
  }

  return env.data.appSecret
}

export function createWhatsappCloudOnboardingCookie(payload: OnboardingCookiePayload) {
  const json = JSON.stringify(payload)
  const body = Buffer.from(json).toString('base64url')
  const signature = crypto.createHmac('sha256', getStateSigningKey()).update(body).digest('base64url')
  return `${body}.${signature}`
}

export function parseWhatsappCloudOnboardingCookie(value: string | undefined | null): OnboardingCookiePayload | null {
  if (!value) return null

  const [body, signature] = value.split('.')
  if (!body || !signature) return null

  const expected = crypto.createHmac('sha256', getStateSigningKey()).update(body).digest('base64url')
  const received = Buffer.from(signature)
  const wanted = Buffer.from(expected)
  if (received.length !== wanted.length || !crypto.timingSafeEqual(received, wanted)) return null

  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as OnboardingCookiePayload
    if (!parsed.workspaceId || !parsed.userId || !parsed.issuedAt) return null
    if (parsed.nonce !== undefined && typeof parsed.nonce !== 'string') return null
    // A sessão de conexão vale 15 minutos (mesmo prazo do cookie).
    if (Date.now() - parsed.issuedAt > 15 * 60 * 1000 || parsed.issuedAt > Date.now() + 60 * 1000) return null
    return parsed
  } catch {
    return null
  }
}

export async function exchangeWhatsappCloudCodeForAccessToken(code: string) {
  const env = getWhatsappCloudEnv()
  if (!env.data) {
    throw new Error(env.error ?? 'Configuração do WhatsApp Cloud ausente')
  }

  async function requestToken(includeRedirectUri: boolean) {
    const tokenUrl = new URL(getMetaOAuthBaseUrl())
    tokenUrl.searchParams.set('client_id', env.data!.appId)
    tokenUrl.searchParams.set('client_secret', env.data!.appSecret)
    tokenUrl.searchParams.set('code', code)
    if (includeRedirectUri) {
      tokenUrl.searchParams.set('redirect_uri', env.data!.redirectUri)
    }

    const response = await fetch(tokenUrl.toString(), {
      headers: { Accept: 'application/json' },
      method: 'GET',
    })

    const payloadText = await response.text()
    if (!response.ok) {
      throw new Error(payloadText)
    }

    const payload = JSON.parse(payloadText) as { access_token?: string }
    if (!payload.access_token) {
      throw new Error('A Meta não retornou o token de acesso do WhatsApp Cloud')
    }

    return payload.access_token
  }

  try {
    return await requestToken(true)
  } catch (firstError) {
    try {
      return await requestToken(false)
    } catch {
      const detail = firstError instanceof Error ? firstError.message : String(firstError)
      throw new Error(`Falha ao trocar código do WhatsApp Cloud: ${detail}`)
    }
  }
}

async function graphRequest<T>(accessToken: string, path: string) {
  const separator = path.includes('?') ? '&' : '?'
  const appSecretProof = createWhatsappCloudAppSecretProof(accessToken)
  const response = await fetch(
    `${getMetaGraphBaseUrl()}${path}${separator}access_token=${encodeURIComponent(accessToken)}&appsecret_proof=${appSecretProof}`,
    {
      cache: 'no-store',
      headers: { Accept: 'application/json' },
      method: 'GET',
    }
  )

  if (!response.ok) {
    const detail = await response.text()
    throw new MetaGraphRequestError(path, detail)
  }

  return (await response.json()) as T
}

async function graphPost<T>(accessToken: string, path: string, body?: Record<string, unknown>) {
  const separator = path.includes('?') ? '&' : '?'
  const appSecretProof = createWhatsappCloudAppSecretProof(accessToken)
  const response = await fetch(
    `${getMetaGraphBaseUrl()}${path}${separator}access_token=${encodeURIComponent(accessToken)}&appsecret_proof=${appSecretProof}`,
    {
      body: body ? JSON.stringify(body) : undefined,
      headers: {
        Accept: 'application/json',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      method: 'POST',
    }
  )

  if (!response.ok) {
    const detail = await response.text()
    throw new MetaGraphRequestError(path, detail)
  }

  return (await response.json()) as T
}

async function fetchWabasForBusiness(accessToken: string, businessId: string, businessName: string | null) {
  const endpoints = [
    `/${businessId}/client_whatsapp_business_accounts?fields=id,name,phone_numbers.limit(50){id,display_phone_number,verified_name,quality_rating}`,
    `/${businessId}/owned_whatsapp_business_accounts?fields=id,name,phone_numbers.limit(50){id,display_phone_number,verified_name,quality_rating}`,
  ]

  const candidates: MetaWaba[] = []

  for (const endpoint of endpoints) {
    try {
      const result = await graphRequest<GraphEdgeResponse<{ id: string; name?: string; phone_numbers?: GraphEdgeResponse<MetaPhoneNumber> }>>(
        accessToken,
        endpoint
      )

      for (const waba of result.data ?? []) {
        for (const phoneNumber of waba.phone_numbers?.data ?? []) {
          candidates.push({
            businessId,
            businessName,
            id: waba.id,
            name: waba.name,
            phoneNumber,
          })
        }
      }
    } catch (error) {
      console.warn('[WhatsApp Cloud] Failed to fetch WABAs for business', businessId, endpoint, error)
    }
  }

  return candidates
}

async function fetchDirectWabas(accessToken: string) {
  const endpoints = [
    '/me/client_whatsapp_business_accounts?fields=id,name,phone_numbers.limit(50){id,display_phone_number,verified_name,quality_rating}',
    '/me/owned_whatsapp_business_accounts?fields=id,name,phone_numbers.limit(50){id,display_phone_number,verified_name,quality_rating}',
  ]

  const candidates: MetaWaba[] = []

  for (const endpoint of endpoints) {
    try {
      const result = await graphRequest<GraphEdgeResponse<{ id: string; name?: string; phone_numbers?: GraphEdgeResponse<MetaPhoneNumber> }>>(
        accessToken,
        endpoint
      )

      for (const waba of result.data ?? []) {
        for (const phoneNumber of waba.phone_numbers?.data ?? []) {
          candidates.push({
            businessId: null,
            businessName: null,
            id: waba.id,
            name: waba.name,
            phoneNumber,
          })
        }
      }
    } catch (error) {
      console.warn('[WhatsApp Cloud] Failed to fetch direct WABAs', endpoint, error)
    }
  }

  return candidates
}

async function fetchWabaById(accessToken: string, wabaId: string, businessId: string | null) {
  try {
    const waba = await graphRequest<{
      id: string
      name?: string
      phone_numbers?: GraphEdgeResponse<MetaPhoneNumber>
    }>(
      accessToken,
      `/${wabaId}?fields=id,name,phone_numbers.limit(50){id,display_phone_number,verified_name,quality_rating}`
    )

    return (waba.phone_numbers?.data ?? []).map((phoneNumber) => ({
      businessId,
      businessName: null,
      id: waba.id,
      name: waba.name,
      phoneNumber,
    }))
  } catch (error) {
    console.warn('[WhatsApp Cloud] Failed to fetch WABA by id', wabaId, error)
    return []
  }
}

async function fetchPhoneNumberById(accessToken: string, phoneNumberId: string) {
  try {
    return await graphRequest<MetaPhoneNumber>(
      accessToken,
      `/${phoneNumberId}?fields=id,display_phone_number,verified_name,quality_rating`
    )
  } catch (error) {
    console.warn('[WhatsApp Cloud] Failed to fetch phone number by id', phoneNumberId, error)
    return { id: phoneNumberId }
  }
}

async function fetchAccessibleBusinesses(accessToken: string) {
  try {
    const me = await graphRequest<{
      businesses?: GraphEdgeResponse<{ id: string; name?: string }>
      id: string
      name?: string
    }>(accessToken, '/me?fields=id,name,businesses{id,name}')

    return me.businesses?.data ?? []
  } catch (error) {
    if (!isPermissionDenied(error)) {
      console.warn('[WhatsApp Cloud] Failed to fetch businesses for connected user', error)
    }
    return []
  }
}

function dedupeWabaCandidates(candidates: MetaWaba[]) {
  const deduped = new Map<string, MetaWaba>()
  for (const candidate of candidates) {
    deduped.set(candidate.phoneNumber.id, candidate)
  }

  return Array.from(deduped.values())
}

function selectWabaCandidate(candidates: MetaWaba[], hints: Required<WhatsappCloudAssetHints>) {
  let values = dedupeWabaCandidates(candidates)

  if (hints.phoneNumberId) {
    const byPhone = values.filter((candidate) => candidate.phoneNumber.id === hints.phoneNumberId)
    if (byPhone.length > 0) values = byPhone
  }

  if (hints.wabaId) {
    const byWaba = values.filter((candidate) => candidate.id === hints.wabaId)
    if (byWaba.length > 0) values = byWaba
  }

  if (values.length === 1) return values[0]
  if (values.length === 0) return null

  throw new Error(
    'A Meta retornou mais de um número para esta conexão. Refaça a conexão selecionando um único número do WhatsApp Business.'
  )
}

export async function resolveWhatsappCloudAsset(accessToken: string, assetHints: WhatsappCloudAssetHints = {}) {
  const hints: Required<WhatsappCloudAssetHints> = {
    businessId: normalizeMetaId(assetHints.businessId),
    phoneNumberId: normalizeMetaId(assetHints.phoneNumberId),
    wabaId: normalizeMetaId(assetHints.wabaId),
  }

  const candidates: MetaWaba[] = []

  if (hints.wabaId) {
    candidates.push(...(await fetchWabaById(accessToken, hints.wabaId, hints.businessId)))
  }

  if (hints.businessId) {
    candidates.push(...(await fetchWabasForBusiness(accessToken, hints.businessId, null)))
  }

  candidates.push(...(await fetchDirectWabas(accessToken)))

  for (const business of await fetchAccessibleBusinesses(accessToken)) {
    candidates.push(...(await fetchWabasForBusiness(accessToken, business.id, business.name ?? null)))
  }

  let selected = selectWabaCandidate(candidates, hints)

  if (!selected && hints.wabaId && hints.phoneNumberId) {
    selected = {
      businessId: hints.businessId,
      businessName: null,
      id: hints.wabaId,
      name: undefined,
      phoneNumber: await fetchPhoneNumberById(accessToken, hints.phoneNumberId),
    }
  }

  if (!selected) {
    throw new Error(
      'A Meta conectou a conta, mas não retornou um número do WhatsApp Business acessível para o WeNorth CRM. Refaça o fluxo selecionando uma conta com número verificado.'
    )
  }

  return {
    accessToken,
    businessId: selected.businessId ?? hints.businessId,
    businessName: selected.businessName,
    displayPhoneNumber: selected.phoneNumber.display_phone_number ?? null,
    phoneNumberId: selected.phoneNumber.id,
    qualityRating: selected.phoneNumber.quality_rating ?? null,
    verifiedName: selected.phoneNumber.verified_name ?? null,
    wabaId: selected.id,
    wabaName: selected.name ?? null,
  }
}

export async function subscribeWhatsappCloudAppToWaba(accessToken: string, wabaId: string) {
  await graphPost<{ success?: boolean }>(accessToken, `/${wabaId}/subscribed_apps`)
  return new Date().toISOString()
}

export async function sendWhatsappCloudMessagePayload(
  accessToken: string,
  phoneNumberId: string,
  payload: Record<string, unknown>
) {
  return graphPost<{ messages?: Array<{ id?: string }> }>(accessToken, `/${phoneNumberId}/messages`, payload)
}

export type WhatsappCloudTemplateComponent = {
  buttons?: Array<{
    text?: string
    type?: string
  }>
  format?: string
  text?: string
  type?: string
}

export type WhatsappCloudTemplateRaw = {
  category?: string
  components?: WhatsappCloudTemplateComponent[]
  language?: string
  name?: string
  status?: string
}

export async function fetchWhatsappCloudTemplates(accessToken: string, wabaId: string) {
  const result = await graphRequest<GraphEdgeResponse<WhatsappCloudTemplateRaw>>(
    accessToken,
    `/${wabaId}/message_templates?fields=name,status,language,category,components&limit=100`
  )
  return result.data ?? []
}

export type WhatsappCloudTemplateCreatePayload = {
  category: 'UTILITY' | 'MARKETING' | 'AUTHENTICATION'
  components: Array<Record<string, unknown>>
  language: string
  name: string
}

export async function createWhatsappCloudTemplate(
  accessToken: string,
  wabaId: string,
  payload: WhatsappCloudTemplateCreatePayload
) {
  return graphPost<{ id?: string; status?: string }>(accessToken, `/${wabaId}/message_templates`, payload)
}

// Conta placeholders distintos ({{1}}, {{2}}...) no corpo de um template.
export function countTemplateBodyParams(bodyText: string) {
  const matches = bodyText.match(/\{\{\s*\d+\s*\}\}/g)
  return matches ? new Set(matches).size : 0
}

// Substitui {{N}} pelos parametros informados para gerar o texto exibido no chat.
export function renderTemplateBody(bodyText: string, params: string[]) {
  return bodyText.replace(/\{\{\s*(\d+)\s*\}\}/g, (_match, n: string) => params[Number(n) - 1] ?? `{{${n}}}`)
}

export function normalizeWhatsAppPhone(value: string | null | undefined) {
  if (!value) return null
  const digits = value.replace(/\D/g, '')
  return digits.length > 0 ? digits : null
}

// O wa_id que a Meta usa para numeros brasileiros costuma omitir o 9o digito
// (ex.: 551190001234), enquanto o numero cadastrado pelo usuario costuma inclui-lo
// (5511990001234) e as vezes vem sem DDI (11990001234). Para casar conversas com
// segredo o webhook precisa considerar todas essas formas. Gera o conjunto de
// variantes equivalentes (com/sem 55, com/sem o 9o digito) de um numero BR.
export function buildBrazilPhoneVariants(value: string | null | undefined): string[] {
  const digits = normalizeWhatsAppPhone(value)
  if (!digits) return []

  const variants = new Set<string>([digits])

  let national = digits
  if (digits.startsWith('55') && (digits.length === 12 || digits.length === 13)) {
    national = digits.slice(2)
  }

  if (national.length === 10 || national.length === 11) {
    const ddd = national.slice(0, 2)
    const subscriber = national.slice(2)

    let withNine = subscriber
    let withoutNine = subscriber
    if (subscriber.length === 9 && subscriber.startsWith('9')) {
      withoutNine = subscriber.slice(1)
    } else if (subscriber.length === 8) {
      withNine = `9${subscriber}`
    }

    const subscribers = withNine === withoutNine ? [withNine] : [withNine, withoutNine]
    for (const sub of subscribers) {
      variants.add(`${ddd}${sub}`)
      variants.add(`55${ddd}${sub}`)
    }
  }

  return Array.from(variants)
}

export function mapWhatsappCloudMessageType(
  type: string | undefined
): { contentType: 'text' | 'image' | 'audio' | 'video' | 'document'; previewFallback: string } {
  switch (type) {
    case 'image':
    case 'sticker':
      return { contentType: 'image', previewFallback: '[imagem]' }
    case 'audio':
      return { contentType: 'audio', previewFallback: '[audio]' }
    case 'video':
      return { contentType: 'video', previewFallback: '[video]' }
    case 'document':
      return { contentType: 'document', previewFallback: '[documento]' }
    case 'location':
      return { contentType: 'text', previewFallback: '[localização]' }
    case 'contacts':
      return { contentType: 'text', previewFallback: '[contato]' }
    case 'button':
    case 'interactive':
      return { contentType: 'text', previewFallback: '[resposta]' }
    case 'unsupported':
      return { contentType: 'text', previewFallback: '[mensagem não suportada pelo WhatsApp]' }
    default:
      return { contentType: 'text', previewFallback: '[mensagem]' }
  }
}

const WHATSAPP_CLOUD_MEDIA_REF_PREFIX = 'whatsapp-cloud://media/'

export function buildWhatsappCloudMediaReference(mediaId: string) {
  return `${WHATSAPP_CLOUD_MEDIA_REF_PREFIX}${encodeURIComponent(mediaId)}`
}

export function parseWhatsappCloudMediaReference(value: string | null | undefined) {
  if (!value?.startsWith(WHATSAPP_CLOUD_MEDIA_REF_PREFIX)) return null

  const encodedMediaId = value.slice(WHATSAPP_CLOUD_MEDIA_REF_PREFIX.length)
  if (!encodedMediaId) return null

  try {
    return decodeURIComponent(encodedMediaId)
  } catch {
    return encodedMediaId
  }
}

export async function fetchWhatsappCloudMediaUrl(accessToken: string, mediaId: string) {
  const result = await graphRequest<{ url?: string }>(accessToken, `/${mediaId}`)
  return result.url ?? null
}
