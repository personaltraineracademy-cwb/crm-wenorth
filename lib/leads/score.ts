/**
 * Pontuação do lead, de 0 a 100, calculada na hora a partir do contato e do
 * histórico de cadastros (lead_conversions). Não fica gravada: o interesse cai
 * com o tempo e o valor mostrado está sempre em dia.
 *
 * Modelo (adaptado da HubSpot e do RD Station: perfil separado de interesse):
 * - Perfil, até 40: e-mail, telefone ou WhatsApp, empresa e cargo, 10 cada.
 * - Interesse, até 60: primeiro cadastro 20; cada cadastro a mais 10 (até 20);
 *   algum cadastro veio de anúncio 10; último cadastro nos últimos 7 dias 10.
 * - O interesse cai pela metade a cada 90 dias sem cadastro novo.
 * - Faixas: 0–39 frio, 40–69 morno, 70–100 quente.
 *
 * Sem imports com "@/": também roda nos testes (node --experimental-strip-types).
 */

export type ScoreLevel = 'frio' | 'morno' | 'quente'

export interface ScoreConversion {
  converted_at: string
  /** Calculado no banco (coluna gerada): gclid/gbraid/wbraid, placement ou utm_medium de mídia paga. */
  is_paid: boolean | null
}

export interface ScoreInput {
  email?: string | null
  phone?: string | null
  whatsapp?: string | null
  company?: string | null
  job_title?: string | null
  conversions: ScoreConversion[]
}

export interface ScoreItem {
  label: string
  points: number
}

export interface LeadScore {
  total: number
  level: ScoreLevel
  profile: number
  interest: number
  /** Interesse reduzido por tempo sem cadastro. */
  decayed: boolean
  items: ScoreItem[]
}

const DAY_MS = 86_400_000
const RECENT_DAYS = 7
const DECAY_EVERY_DAYS = 90

export const SCORE_LEVEL_LABELS: Record<ScoreLevel, string> = {
  frio: 'Frio',
  morno: 'Morno',
  quente: 'Quente',
}

export function scoreLevel(total: number): ScoreLevel {
  if (total >= 70) return 'quente'
  if (total >= 40) return 'morno'
  return 'frio'
}

const filled = (value: string | null | undefined) => typeof value === 'string' && value.trim() !== ''

export function computeLeadScore(input: ScoreInput, now: Date = new Date()): LeadScore {
  const items: ScoreItem[] = []
  const add = (label: string, points: number) => {
    if (points > 0) items.push({ label, points })
    return points
  }

  // Perfil
  let profile = 0
  if (filled(input.email)) profile += add('E-mail', 10)
  if (filled(input.phone) || filled(input.whatsapp)) profile += add('Telefone ou WhatsApp', 10)
  if (filled(input.company)) profile += add('Empresa', 10)
  if (filled(input.job_title)) profile += add('Cargo', 10)

  // Interesse
  const valid = input.conversions
    .map((c) => ({ time: Date.parse(c.converted_at), paid: c.is_paid === true }))
    .filter((c) => Number.isFinite(c.time))

  let interest = 0
  let decayed = false
  if (valid.length > 0) {
    interest += add('Primeiro cadastro', 20)
    const repeats = valid.length - 1
    if (repeats > 0) interest += add(`Cadastrou de novo (${repeats}×)`, Math.min(repeats, 2) * 10)
    if (valid.some((c) => c.paid)) interest += add('Veio de anúncio', 10)

    const last = Math.max(...valid.map((c) => c.time))
    const days = Math.max(0, (now.getTime() - last) / DAY_MS)
    if (days <= RECENT_DAYS) interest += add(`Cadastro nos últimos ${RECENT_DAYS} dias`, 10)

    const halvings = Math.floor(days / DECAY_EVERY_DAYS)
    if (halvings > 0) {
      const reduced = Math.round(interest / 2 ** halvings)
      items.push({ label: `Sem cadastro há mais de ${halvings * DECAY_EVERY_DAYS} dias`, points: reduced - interest })
      interest = reduced
      decayed = true
    }
  }

  const total = Math.min(100, profile + interest)
  return { total, level: scoreLevel(total), profile, interest, decayed, items }
}
