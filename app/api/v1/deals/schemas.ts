import { z } from 'zod'
import {
  DEAL_STATUSES,
  TEMPERATURES,
  optionalDay,
  optionalMoney,
  optionalText,
  requiredName,
  uuid,
} from '@/lib/api/schemas'

const dealFields = {
  contact_id: uuid.nullable().optional(),
  company_id: uuid.nullable().optional(),
  value: optionalMoney,
  product_name: optionalText(200),
  temperature: z.enum(TEMPERATURES).nullable().optional(),
  expected_close_date: optionalDay,
  due_date: optionalDay,
  lost_reason: optionalText(1000),
  utm_source: optionalText(255),
  utm_medium: optionalText(255),
  utm_campaign: optionalText(255),
  utm_content: optionalText(255),
  utm_term: optionalText(255),
  origin_page: optionalText(1000),
  acquisition_channel: optionalText(255),
  landing_page_url: optionalText(2000),
  proposal_url: optionalText(2000),
  payment_url: optionalText(2000),
  scheduling_url: optionalText(2000),
  contract_url: optionalText(2000),
}

/**
 * Criação: pipeline_id obrigatório. stage_id opcional (sem ele, a primeira
 * etapa aberta; ou a etapa de ganho/perda se status = won/lost). Com stage_id,
 * o status vem da etapa e o campo status é ignorado.
 */
export const CreateDealSchema = z
  .object({
    title: requiredName(255),
    pipeline_id: uuid,
    stage_id: uuid.optional(),
    status: z.enum(DEAL_STATUSES).optional(),
    owner_id: uuid.nullable().optional(),
    ...dealFields,
  })
  .strict()

/** Alteração: com stage_id e status juntos, a etapa manda. */
export const UpdateDealSchema = z
  .object({
    title: requiredName(255).optional(),
    stage_id: uuid.optional(),
    status: z.enum(DEAL_STATUSES).optional(),
    owner_id: uuid.optional(),
    ...dealFields,
  })
  .strict()

export const DEAL_SORT_FIELDS = [
  'created_at',
  'updated_at',
  'title',
  'value',
  'expected_close_date',
  'closed_at',
  'stage_entered_at',
] as const
