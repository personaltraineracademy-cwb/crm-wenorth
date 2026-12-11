import { z } from 'zod'
import {
  LEAD_STATUSES,
  optionalDay,
  optionalEmail,
  optionalPhone,
  optionalText,
  requiredName,
  uuid,
} from './schemas'

/** Campos de contato aceitos pela API (criação e alteração). Campo desconhecido = 400. */
const contactFields = {
  email: optionalEmail,
  phone: optionalPhone,
  whatsapp: optionalPhone,
  instagram: optionalText(100),
  company: optionalText(200),
  company_id: uuid.nullable().optional(),
  job_title: optionalText(200),
  birthdate: optionalDay,
  notes: optionalText(5000),
  origin: optionalText(100),
  website: optionalText(500),
  utm_source: optionalText(255),
  utm_medium: optionalText(255),
  utm_campaign: optionalText(255),
  utm_term: optionalText(255),
  utm_content: optionalText(255),
  status: z.enum(LEAD_STATUSES).optional(),
}

export const CreateContactSchema = z
  .object({
    name: requiredName(255),
    ...contactFields,
    owner_id: uuid.nullable().optional(),
  })
  .strict()

export const UpdateContactSchema = z
  .object({
    name: requiredName(255).optional(),
    ...contactFields,
    owner_id: uuid.optional(),
  })
  .strict()

export const CONTACT_SORT_FIELDS = ['created_at', 'updated_at', 'name', 'email', 'status'] as const
