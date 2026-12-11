import { z } from 'zod'
import { optionalText, requiredName } from '@/lib/api/schemas'

const companyFields = {
  website: optionalText(500),
  cnpj: optionalText(20),
  city: optionalText(100),
  state: optionalText(50),
  category: optionalText(100),
  segment: optionalText(100),
  employee_count: optionalText(50),
  current_crm: optionalText(100),
  faturamento_estimado: optionalText(100),
  linkedin_url: optionalText(500),
  notes: optionalText(5000),
}

export const CreateCompanySchema = z.object({ name: requiredName(255), ...companyFields }).strict()
export const UpdateCompanySchema = z.object({ name: requiredName(255).optional(), ...companyFields }).strict()
export const COMPANY_SORT_FIELDS = ['created_at', 'updated_at', 'name', 'city', 'segment'] as const
