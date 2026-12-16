/**
 * Meta Ads: partes puras (sem rede nem banco), testadas em tests/unit/meta-ads.test.mjs.
 * Este arquivo não usa imports com "@/" para rodar direto no node --test.
 */
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'

// ─── Leitura de uma linha de insights ────────────────────────────────────────

export interface MetaInsightRow {
  campaignId: string
  campaignName: string
  objective: string | null
  day: string
  spend: number
  impressions: number
  reach: number
  clicks: number
  linkClicks: number
  leads: number
  conversations: number
  purchases: number
  purchaseValue: number
}

type ActionStat = { action_type?: unknown; value?: unknown }

function num(value: unknown): number {
  const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN
  return Number.isFinite(n) ? n : 0
}

function str(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function actionMap(list: unknown): Map<string, number> {
  const map = new Map<string, number>()
  if (!Array.isArray(list)) return map
  for (const item of list as ActionStat[]) {
    const type = str(item?.action_type)
    if (type) map.set(type, (map.get(type) ?? 0) + num(item.value))
  }
  return map
}

/**
 * Os tipos de ação da Meta se sobrepõem ("lead" já soma os específicos).
 * Usa o tipo agrupado quando existe; senão, soma os específicos.
 */
function pick(map: Map<string, number>, grouped: string, specific: string[]): number {
  if (map.has(grouped)) return map.get(grouped) ?? 0
  return specific.reduce((sum, type) => sum + (map.get(type) ?? 0), 0)
}

const LEAD_TYPES = ['onsite_conversion.lead_grouped', 'offsite_conversion.fb_pixel_lead']
const PURCHASE_TYPES = ['offsite_conversion.fb_pixel_purchase', 'onsite_conversion.purchase']
const CONVERSATION_TYPE = 'onsite_conversion.messaging_conversation_started_7d'

export function parseInsightRow(raw: unknown): MetaInsightRow | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const campaignId = str(r.campaign_id)
  const day = str(r.date_start)
  if (!campaignId || !day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null
  const actions = actionMap(r.actions)
  const values = actionMap(r.action_values)
  return {
    campaignId,
    campaignName: str(r.campaign_name) ?? campaignId,
    objective: str(r.objective),
    day,
    spend: round2(num(r.spend)),
    impressions: num(r.impressions),
    reach: num(r.reach),
    clicks: num(r.clicks),
    linkClicks: num(r.inline_link_clicks),
    leads: pick(actions, 'lead', LEAD_TYPES),
    conversations: actions.get(CONVERSATION_TYPE) ?? 0,
    purchases: pick(actions, 'omni_purchase', PURCHASE_TYPES),
    purchaseValue: round2(pick(values, 'omni_purchase', PURCHASE_TYPES)),
  }
}

function round2(n: number): number {
  return Math.round(n * 100) / 100
}

// ─── Token: formato, cifragem e dica ─────────────────────────────────────────

/** Token de acesso da Meta: começa com "EAA", sem espaços, comprimento razoável. */
export function looksLikeMetaToken(value: string): boolean {
  const token = value.trim()
  return /^EAA[A-Za-z0-9]{40,1000}$/.test(token)
}

function keyFrom(keyB64: string): Buffer {
  const key = Buffer.from(keyB64, 'base64')
  if (key.length !== 32) throw new Error('A chave de cifragem do Meta Ads precisa ter 32 bytes.')
  return key
}

/** AES-256-GCM. Formato: v1.<iv>.<cifrado>.<etiqueta>, partes em base64. */
export function encryptToken(token: string, keyB64: string): string {
  const key = keyFrom(keyB64)
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const data = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return ['v1', iv.toString('base64'), data.toString('base64'), tag.toString('base64')].join('.')
}

export function decryptToken(sealed: string, keyB64: string): string {
  const key = keyFrom(keyB64)
  const [version, iv, data, tag] = sealed.split('.')
  if (version !== 'v1' || !iv || !data || !tag) throw new Error('Token guardado em formato desconhecido.')
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'))
  decipher.setAuthTag(Buffer.from(tag, 'base64'))
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8')
}

export function tokenHint(token: string): string {
  return token.length >= 12 ? `…${token.slice(-4)}` : '…'
}

// ─── Erros da Meta ───────────────────────────────────────────────────────────

export type MetaErrorKind = 'token' | 'permission' | 'rate_limit' | 'other'

const RATE_LIMIT_CODES = new Set([4, 17, 32, 613, 80000, 80003, 80004, 80014])

export function describeMetaError(body: unknown): { kind: MetaErrorKind; message: string } {
  const error = (body && typeof body === 'object' ? (body as { error?: { code?: unknown } }).error : undefined) ?? undefined
  const code = typeof error?.code === 'number' ? error.code : null
  if (code === 190 || code === 102) {
    return {
      kind: 'token',
      message: 'A Meta recusou o token: ele está incompleto, expirou ou foi revogado. Confira se copiou o token inteiro ou gere um novo e conecte de novo.',
    }
  }
  if (code === 10 || code === 200 || (code !== null && code >= 200 && code < 300) || code === 294) {
    return { kind: 'permission', message: 'O token não tem permissão para ler os anúncios (ads_read) desta conta.' }
  }
  if (code !== null && RATE_LIMIT_CODES.has(code)) {
    return { kind: 'rate_limit', message: 'A Meta limitou as consultas por agora. Os números serão atualizados na próxima tentativa.' }
  }
  return { kind: 'other', message: 'A Meta não respondeu como esperado. Tente de novo em alguns minutos.' }
}

// ─── Totais do painel ────────────────────────────────────────────────────────

export type MetaNumbers = Pick<
  MetaInsightRow,
  'spend' | 'impressions' | 'reach' | 'clicks' | 'linkClicks' | 'leads' | 'conversations' | 'purchases' | 'purchaseValue'
>

export interface MetaSummary {
  spend: number
  impressions: number
  clicks: number
  linkClicks: number
  leads: number
  conversations: number
  purchases: number
  purchaseValue: number
  /** Cliques no link ÷ impressões, em %. */
  ctr: number | null
  /** Investimento ÷ cliques no link. */
  cpc: number | null
  /** Investimento por mil impressões. */
  cpm: number | null
  costPerLead: number | null
  costPerConversation: number | null
  /** Valor de compras informado pela Meta ÷ investimento. */
  metaRoas: number | null
}

function ratio(a: number, b: number, factor = 1): number | null {
  return b > 0 ? round2((a / b) * factor) : null
}

export function summarizeMeta(rows: MetaNumbers[]): MetaSummary {
  const t = rows.reduce(
    (acc, r) => ({
      spend: acc.spend + r.spend,
      impressions: acc.impressions + r.impressions,
      clicks: acc.clicks + r.clicks,
      linkClicks: acc.linkClicks + r.linkClicks,
      leads: acc.leads + r.leads,
      conversations: acc.conversations + r.conversations,
      purchases: acc.purchases + r.purchases,
      purchaseValue: acc.purchaseValue + r.purchaseValue,
    }),
    { spend: 0, impressions: 0, clicks: 0, linkClicks: 0, leads: 0, conversations: 0, purchases: 0, purchaseValue: 0 },
  )
  const spend = round2(t.spend)
  return {
    ...t,
    spend,
    purchaseValue: round2(t.purchaseValue),
    ctr: ratio(t.linkClicks, t.impressions, 100),
    cpc: ratio(spend, t.linkClicks),
    cpm: ratio(spend, t.impressions, 1000),
    costPerLead: ratio(spend, t.leads),
    costPerConversation: ratio(spend, t.conversations),
    metaRoas: ratio(t.purchaseValue, spend),
  }
}

// ─── Ligação com o CRM e comparação de períodos ──────────────────────────────

function normalizeName(value: string): string {
  return value.normalize('NFC').trim().toLowerCase().replace(/\s+/g, ' ')
}

/**
 * O utm_campaign do negócio pode trazer o código ({{campaign.id}}) ou o nome
 * ({{campaign.name}}) da campanha. Devolve o código da campanha que casa.
 */
export function campaignKeyForUtm(
  utmCampaign: string | null | undefined,
  campaigns: { campaignId: string; campaignName: string }[],
): string | null {
  const value = utmCampaign?.trim()
  if (!value) return null
  const byId = campaigns.find((c) => c.campaignId === value)
  if (byId) return byId.campaignId
  const wanted = normalizeName(value)
  return campaigns.find((c) => normalizeName(c.campaignName) === wanted)?.campaignId ?? null
}

export function deltaPercent(current: number | null, previous: number | null): number | null {
  if (current === null || previous === null || previous === 0) return null
  return Math.round(((current - previous) / previous) * 1000) / 10
}
