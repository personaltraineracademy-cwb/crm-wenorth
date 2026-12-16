import { z } from 'zod'

/**
 * Campos reutilizados pelos schemas da API v1 e do webhook de entrada.
 *
 * Convenção de texto opcional: "" e null limpam o campo (gravam null);
 * campo ausente não mexe no valor (vale para PATCH).
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Mesmo teto do banco: numeric(12,2).
export const MAX_MONEY = 9_999_999_999.99

export const uuid = z.string().regex(UUID_RE, 'Precisa ser um id (UUID) válido.')

/** Nome obrigatório: sem espaços nas pontas e não vazio. */
export const requiredName = (max = 255) => z.string().trim().min(1, 'Não pode ficar vazio.').max(max, `Use no máximo ${max} caracteres.`)

/** Texto opcional: "" vira null. */
export const optionalText = (max = 1000) =>
  z
    .string()
    .trim()
    .max(max, `Use no máximo ${max} caracteres.`)
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .optional()

export const optionalEmail = z
  .string()
  .trim()
  .toLowerCase()
  .max(254, 'E-mail longo demais.')
  .transform((v) => (v === '' ? null : v))
  .pipe(z.email('E-mail inválido.').nullable())
  .nullable()
  .optional()

/** Telefone: precisa ter de 8 a 15 dígitos; guardado como foi enviado (sem espaços nas pontas). */
export const optionalPhone = z
  .string()
  .trim()
  .max(30, 'Telefone longo demais.')
  .refine((v) => v === '' || /^[0-9+()\-.\s]+$/.test(v), 'Telefone com caracteres inválidos.')
  .refine((v) => {
    if (v === '') return true
    const digits = v.replace(/\D/g, '').length
    return digits >= 8 && digits <= 15
  }, 'Telefone precisa ter de 8 a 15 dígitos.')
  .transform((v) => (v === '' ? null : v))
  .nullable()
  .optional()

/** Dia de calendário 'AAAA-MM-DD' (colunas do tipo date). */
export const optionalDay = z
  .union([z.iso.date('Use o formato AAAA-MM-DD.'), z.literal('')])
  .transform((v) => (v === '' ? null : v))
  .nullable()
  .optional()

/** Instante ISO 8601 com fuso (ex.: 2026-12-08T14:30:00-03:00 ou ...Z). */
export const optionalInstant = z
  .union([z.iso.datetime({ offset: true, message: 'Use data e hora ISO 8601 com fuso, ex.: 2026-12-08T14:30:00-03:00.' }), z.literal('')])
  .transform((v) => (v === '' ? null : new Date(v).toISOString()))
  .nullable()
  .optional()

/** Valor em dinheiro: número >= 0, até 2 casas, até 999.999.999.999,99. */
export const money = z
  .number()
  .finite()
  .min(0, 'Não pode ser negativo.')
  .max(MAX_MONEY, 'Valor alto demais.')
  .refine((v) => Math.round(v * 100) === Number((v * 100).toFixed(6)), 'Use no máximo 2 casas decimais.')

export const optionalMoney = money.nullable().optional()

export const LEAD_STATUSES = ['new', 'contacted', 'proposal', 'negotiation', 'won', 'lost'] as const
export const DEAL_STATUSES = ['open', 'won', 'lost'] as const
export const TEMPERATURES = ['cold', 'warm', 'hot'] as const
export const ACTIVITY_TYPES = ['call', 'email', 'whatsapp', 'instagram', 'meeting', 'task', 'social', 'proposal', 'closure'] as const
export const ACTIVITY_PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const
export const COLORS = ['slate', 'red', 'orange', 'amber', 'yellow', 'green', 'emerald', 'teal', 'cyan', 'blue', 'indigo', 'violet', 'purple', 'pink', 'rose'] as const

/** Etiquetas: aceita uma lista ou um texto separado por vírgulas. Remove repetidas (sem diferenciar maiúsculas). */
export const tagList = z
  .union([z.array(z.string()), z.string()])
  .transform((value) => {
    const raw = Array.isArray(value) ? value : value.split(',')
    const seen = new Set<string>()
    const out: string[] = []
    for (const item of raw) {
      const name = item.trim().replace(/\s+/g, ' ')
      if (!name) continue
      const key = name.toLocaleLowerCase('pt-BR')
      if (seen.has(key)) continue
      seen.add(key)
      out.push(name)
    }
    return out
  })
  .pipe(
    z
      .array(z.string().max(50, 'Cada etiqueta pode ter até 50 caracteres.'))
      .max(20, 'Envie no máximo 20 etiquetas.')
  )
