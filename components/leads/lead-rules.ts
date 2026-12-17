/**
 * Regras de dados do lead, usadas no servidor (ações) e na tela (formulários).
 * Arquivo puro: sem React, sem Supabase. Pode ser importado dos dois lados.
 *
 * Contrato "limpar campo": em atualização, `null` ou '' = gravar nulo;
 * `undefined` (campo ausente) = não mexer.
 */
import type { Database } from '@/types/supabase'

export type LeadStatusValue = Database['public']['Enums']['lead_status']
type LeadUpdate = Database['public']['Tables']['leads']['Update']

export const LEAD_STATUS_VALUES: readonly LeadStatusValue[] = [
  'new',
  'contacted',
  'proposal',
  'negotiation',
  'won',
  'lost',
]

export function isLeadStatus(value: unknown): value is LeadStatusValue {
  return typeof value === 'string' && (LEAD_STATUS_VALUES as readonly string[]).includes(value)
}

/** Teto da coluna leads.estimated_value (numeric(12,2)). */
export const MAX_LEAD_VALUE = 9_999_999_999.99

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value)
}

// ─── Busca (LIKE / ILIKE pelo PostgREST) ──────────────────────────────────────

/**
 * Escapa o texto digitado para ser usado literalmente num padrão LIKE.
 * `%` e `_` deixam de ser curinga. O PostgREST troca `*` por `%` e não tem
 * escape para isso, então `*` vira `_` (casa com qualquer 1 caractere,
 * inclusive o próprio `*`).
 */
export function escapeLike(term: string): string {
  return term.replace(/[\\%_]/g, '\\$&').replace(/\*/g, '_')
}

/** Padrão "contém" com o texto literal. */
export function containsPattern(term: string): string {
  return `%${escapeLike(term)}%`
}

/**
 * Valor para dentro de `.or('col.ilike.<valor>')`: entre aspas duplas, para
 * vírgula, parênteses e pontos não quebrarem o filtro.
 */
export function orFilterValue(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
}

/** Limpa o termo de busca: tira espaços das pontas, junta espaços e corta em 100. */
export function normalizeSearchTerm(raw: string | null | undefined): string {
  return (raw ?? '').replace(/\s+/g, ' ').trim().slice(0, 100)
}

// ─── Campos ───────────────────────────────────────────────────────────────────

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export type FieldResult<T> = { ok: true; value: T } | { ok: false; error: string }

/** E-mail: tira espaços, passa para minúsculas e valida. Vazio = null. */
export function normalizeEmail(raw: string | null | undefined): FieldResult<string | null> {
  const value = (raw ?? '').trim().toLowerCase()
  if (!value) return { ok: true, value: null }
  if (value.length > 255) return { ok: false, error: 'E-mail longo demais.' }
  if (!EMAIL_RE.test(value)) return { ok: false, error: 'E-mail inválido.' }
  return { ok: true, value }
}

/**
 * Telefone: aceita dígitos, espaço, +, -, ponto e parênteses, com 8 a 15
 * dígitos. Não reformata (o usuário escolhe o formato); só tira espaços extras.
 */
export function normalizePhone(raw: string | null | undefined, label = 'Telefone'): FieldResult<string | null> {
  const value = (raw ?? '').replace(/\s+/g, ' ').trim()
  if (!value) return { ok: true, value: null }
  if (!/^\+?[\d\s().-]+$/.test(value)) {
    return { ok: false, error: `${label} inválido: use só números, espaço, +, -, ponto e parênteses.` }
  }
  const digits = value.replace(/\D/g, '').length
  if (digits < 8 || digits > 15) return { ok: false, error: `${label} inválido: informe de 8 a 15 dígitos.` }
  return { ok: true, value }
}

/** Texto opcional: tira espaços das pontas; vazio = null. */
export function normalizeOptionalText(
  raw: string | null | undefined,
  max: number,
  label: string
): FieldResult<string | null> {
  const value = (raw ?? '').trim()
  if (!value) return { ok: true, value: null }
  if (value.length > max) return { ok: false, error: `${label}: no máximo ${max} caracteres.` }
  return { ok: true, value }
}

/** Nome obrigatório: não aceita vazio nem só espaços. */
export function normalizeRequiredName(raw: string | null | undefined, label = 'Nome'): FieldResult<string> {
  const value = (raw ?? '').replace(/\s+/g, ' ').trim()
  if (!value) return { ok: false, error: `${label} é obrigatório.` }
  if (value.length > 255) return { ok: false, error: `${label}: no máximo 255 caracteres.` }
  return { ok: true, value }
}

/** Dia 'AAAA-MM-DD' válido (data de nascimento). Vazio = null. */
export function normalizeDay(raw: string | null | undefined, label = 'Data'): FieldResult<string | null> {
  const value = (raw ?? '').trim()
  if (!value) return { ok: true, value: null }
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return { ok: false, error: `${label} inválida.` }
  const [, y, m, d] = match.map(Number)
  const date = new Date(Date.UTC(y, m - 1, d))
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d || y < 1900) {
    return { ok: false, error: `${label} inválida.` }
  }
  return { ok: true, value }
}

/** Dia 'AAAA-MM-DD' que existe no calendário (filtros da URL: "2026-13-45" não vale). */
export function isRealDay(value: unknown): value is string {
  if (typeof value !== 'string' || !value) return false
  const r = normalizeDay(value)
  return r.ok && r.value !== null
}

/** Valor estimado (número já convertido por parseMoneyInput, ou null para limpar). */
export function normalizeLeadValue(raw: number | null | undefined): FieldResult<number | null> {
  if (raw === null || raw === undefined) return { ok: true, value: null }
  if (!Number.isFinite(raw)) return { ok: false, error: 'Valor estimado inválido.' }
  if (raw < 0) return { ok: false, error: 'O valor estimado não pode ser negativo.' }
  if (raw > MAX_LEAD_VALUE) return { ok: false, error: 'Valor estimado alto demais.' }
  return { ok: true, value: Math.round(raw * 100) / 100 }
}

/**
 * Campos do lead que a tela pode enviar, com o limite de cada texto.
 * `company`/`company_id` e `owner_id` são tratados à parte pelas ações.
 */
const TEXT_FIELDS = {
  job_title: { max: 255, label: 'Cargo' },
  position: { max: 255, label: 'Cargo' },
  notes: { max: 10_000, label: 'Notas' },
  instagram: { max: 255, label: 'Instagram' },
  google_business: { max: 500, label: 'Google Meu Negócio' },
  website: { max: 500, label: 'Site' },
  origin: { max: 255, label: 'Origem' },
  utm_source: { max: 255, label: 'UTM Source' },
  utm_medium: { max: 255, label: 'UTM Medium' },
  utm_campaign: { max: 255, label: 'UTM Campaign' },
  utm_term: { max: 255, label: 'UTM Term' },
  utm_content: { max: 255, label: 'UTM Content' },
  utm_track: { max: 255, label: 'UTM Track' },
  utm_placement: { max: 500, label: 'UTM Placement' },
  page_url: { max: 2000, label: 'Página de origem' },
} as const

type TextField = keyof typeof TEXT_FIELDS

/** Entrada aceita pelas ações de lead/contato (tudo opcional; ver contrato acima). */
export type LeadFieldsInput = {
  name?: string | null
  email?: string | null
  phone?: string | null
  whatsapp?: string | null
  status?: string | null
  estimated_value?: number | null
  birthdate?: string | null
} & { [K in TextField]?: string | null }

export type NormalizedLeadFields = Pick<
  LeadUpdate,
  'name' | 'email' | 'phone' | 'whatsapp' | 'status' | 'estimated_value' | 'birthdate' | TextField
>

/**
 * Valida e normaliza os campos do lead.
 *  - mode 'create': nome obrigatório; status padrão 'new'.
 *  - mode 'update': só o que veio; null/'' limpa; nome enviado não pode ficar vazio.
 */
export function normalizeLeadFields(
  input: LeadFieldsInput,
  mode: 'create' | 'update'
): FieldResult<NormalizedLeadFields> {
  const out: NormalizedLeadFields = {}

  if (mode === 'create' || input.name !== undefined) {
    const r = normalizeRequiredName(input.name)
    if (!r.ok) return r
    out.name = r.value
  }

  if (input.email !== undefined) {
    const r = normalizeEmail(input.email)
    if (!r.ok) return r
    out.email = r.value
  }

  if (input.phone !== undefined) {
    const r = normalizePhone(input.phone)
    if (!r.ok) return r
    out.phone = r.value
  }

  if (input.whatsapp !== undefined) {
    const r = normalizePhone(input.whatsapp, 'WhatsApp')
    if (!r.ok) return r
    out.whatsapp = r.value
  }

  if (input.status !== undefined && input.status !== null && input.status !== '') {
    if (!isLeadStatus(input.status)) return { ok: false, error: 'Status inválido.' }
    out.status = input.status
  } else if (mode === 'create') {
    out.status = 'new'
  } else if (input.status !== undefined) {
    return { ok: false, error: 'Status é obrigatório.' }
  }

  if (input.estimated_value !== undefined) {
    const r = normalizeLeadValue(input.estimated_value)
    if (!r.ok) return r
    out.estimated_value = r.value
  }

  if (input.birthdate !== undefined) {
    const r = normalizeDay(input.birthdate, 'Data de nascimento')
    if (!r.ok) return r
    out.birthdate = r.value
  }

  for (const key of Object.keys(TEXT_FIELDS) as TextField[]) {
    if (input[key] === undefined) continue
    const { max, label } = TEXT_FIELDS[key]
    const r = normalizeOptionalText(input[key], max, label)
    if (!r.ok) return r
    out[key] = r.value
  }

  return { ok: true, value: out }
}
