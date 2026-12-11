import { z } from 'zod'
import { SCOPES, type Scope } from '@/lib/api/scopes'
import { optionalText, requiredName } from '@/lib/api/schemas'

export const ENTITY_TYPES = ['contact', 'company', 'deal'] as const
export type EntityType = (typeof ENTITY_TYPES)[number]

export const FIELD_TYPES = [
  'text', 'number', 'monetary', 'date', 'datetime', 'phone', 'email', 'url',
  'select', 'multi_select', 'textarea', 'checkbox',
] as const

/** Cada tipo de entidade segue o escopo dela. */
export const READ_SCOPE: Record<EntityType, Scope> = {
  contact: SCOPES.CONTACTS_READ,
  company: SCOPES.COMPANIES_READ,
  deal: SCOPES.DEALS_READ,
}
export const WRITE_SCOPE: Record<EntityType, Scope> = {
  contact: SCOPES.CONTACTS_WRITE,
  company: SCOPES.COMPANIES_WRITE,
  deal: SCOPES.DEALS_WRITE,
}

export const OptionsSchema = z
  .array(z.string().trim().min(1, 'Opção vazia.').max(100))
  .min(1, 'Informe pelo menos uma opção.')
  .max(100, 'No máximo 100 opções.')
  .refine((list) => new Set(list.map((o) => o.toLocaleLowerCase('pt-BR'))).size === list.length, 'Há opções repetidas.')

export function needsOptions(fieldType: string): boolean {
  return fieldType === 'select' || fieldType === 'multi_select'
}

export const CreateCustomFieldSchema = z
  .object({
    entity_type: z.enum(ENTITY_TYPES),
    label: requiredName(100),
    field_type: z.enum(FIELD_TYPES),
    group_name: requiredName(100).default('Informações Adicionais'),
    placeholder: optionalText(200),
    options: OptionsSchema.nullable().optional(),
    is_required: z.boolean().default(false),
    sort_order: z.number().int().min(0).max(10000).default(0),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (needsOptions(value.field_type) && !value.options) {
      ctx.addIssue({ code: 'custom', path: ['options'], message: 'Campos de seleção precisam da lista de opções.' })
    }
    if (!needsOptions(value.field_type) && value.options) {
      ctx.addIssue({ code: 'custom', path: ['options'], message: 'Só campos de seleção aceitam opções.' })
    }
  })

export const UpdateCustomFieldSchema = z
  .object({
    label: requiredName(100).optional(),
    group_name: requiredName(100).optional(),
    placeholder: optionalText(200),
    options: OptionsSchema.optional(),
    is_required: z.boolean().optional(),
    sort_order: z.number().int().min(0).max(10000).optional(),
    is_active: z.boolean().optional(),
  })
  .strict()
