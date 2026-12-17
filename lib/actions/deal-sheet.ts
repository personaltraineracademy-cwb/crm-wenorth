'use server'

import type {
  Contact,
  Company,
  CustomFieldDefinition,
  CustomFieldValue,
  DealActivity,
  DealHistory,
  Database,
  LeadConversion,
} from '@/types/supabase'
import { getDealActivities } from '@/lib/actions/playbook'
import { getContact, getContactsForSelect, type ContactOption } from '@/lib/actions/contacts'
import { getCompany, getCompanies, type CompanyWithStats } from '@/lib/actions/companies'
import { getCustomFieldDefinitions, getCustomFieldValues } from '@/lib/actions/custom-fields'
import { getOtherDealsOfContact } from '@/lib/actions/deals'
import { getDealHistory } from '@/lib/actions/history'
import { getLeadConversions } from '@/lib/actions/lead-conversions'

type DealRowFull = Database['public']['Tables']['deals']['Row']

export interface DealSheetData {
  activities: DealActivity[]
  contact: Contact | null
  contactOptions: ContactOption[]
  company: Company | null
  companyOptions: CompanyWithStats[]
  customFields: CustomFieldDefinition[]
  fieldValues: CustomFieldValue[]
  otherDeals: DealRowFull[]
  history: DealHistory[]
  /** Preenchido quando o histórico não pôde ser lido (a aba não deve mostrar "sem histórico"). */
  historyError?: string  /** Cadastros do lead pelos formulários (abas Contato e Histórico). */
  conversions: LeadConversion[]
  conversionsError?: string
}

const EMPTY: DealSheetData = {
  activities: [],
  contact: null,
  contactOptions: [],
  company: null,
  companyOptions: [],
  customFields: [],
  fieldValues: [],
  otherDeals: [],
  history: [],
  conversions: [],
}

/**
 * Carrega, em UMA única requisição, tudo que a aba ativa do DealDetailSheet
 * precisa. Antes o client disparava 3-4 server actions por aba — e o Next.js
 * serializa server actions vindas do client, então elas rodavam em fila (cada
 * uma um round-trip). Aqui as mesmas funções rodam server-side em paralelo
 * (Promise.all) e o resultado volta de uma vez só.
 *
 * Reaproveita as actions existentes de propósito: os formatos retornados são
 * idênticos aos que o componente já consome. Cada peça é tolerante a falha
 * (.catch para o default vazio) para que uma aba com erro nunca derrube as
 * demais — preservando o comportamento anterior, em que cada fetch tinha o
 * próprio catch.
 */
/** Campo personalizado removido (desativado) não aparece mais na ficha. */
async function activeFields(kind: 'contact' | 'company' | 'deal'): Promise<CustomFieldDefinition[]> {
  const defs = await getCustomFieldDefinitions(kind).catch(() => [] as CustomFieldDefinition[])
  return defs.filter((d) => d.is_active !== false)
}

/** Cadastros do lead; erro vira aviso na tela (nunca "nenhum cadastro" por engano). */
function conversionsOf(leadId: string | null): Promise<{ rows: LeadConversion[]; error?: string }> {
  if (!leadId) return Promise.resolve({ rows: [] })
  return getLeadConversions(leadId).then(
    (rows) => ({ rows }),
    (err: unknown) => ({ rows: [] as LeadConversion[], error: err instanceof Error ? err.message : 'Não foi possível carregar o histórico de cadastros.' })
  )
}

export async function getDealSheetData(params: {
  dealId: string
  leadId: string | null
  companyId: string | null
  tab: string
}): Promise<DealSheetData> {
  const { dealId, leadId, companyId, tab } = params

  const activitiesP = getDealActivities(dealId).catch(() => [] as DealActivity[])

  if (tab === 'contact') {
    const [activities, contact, customFields, fieldValues, contactOptions, conversions] = await Promise.all([
      activitiesP,
      leadId ? getContact(leadId).catch(() => null) : Promise.resolve(null),
      activeFields('contact'),
      leadId ? getCustomFieldValues(leadId).catch(() => [] as CustomFieldValue[]) : Promise.resolve([] as CustomFieldValue[]),
      leadId ? Promise.resolve([] as ContactOption[]) : getContactsForSelect().catch(() => [] as ContactOption[]),
      conversionsOf(leadId),
    ])
    return { ...EMPTY, activities, contact, customFields, fieldValues, contactOptions, conversions: conversions.rows, conversionsError: conversions.error }
  }

  if (tab === 'company') {
    const [activities, companyOptions, company, customFields, fieldValues] = await Promise.all([
      activitiesP,
      getCompanies().catch(() => [] as CompanyWithStats[]),
      companyId ? getCompany(companyId).catch(() => null) : Promise.resolve(null),
      activeFields('company'),
      companyId ? getCustomFieldValues(companyId).catch(() => [] as CustomFieldValue[]) : Promise.resolve([] as CustomFieldValue[]),
    ])
    return { ...EMPTY, activities, companyOptions, company, customFields, fieldValues }
  }

  if (tab === 'deal') {
    const [activities, customFields, fieldValues, otherDeals] = await Promise.all([
      activitiesP,
      activeFields('deal'),
      getCustomFieldValues(dealId).catch(() => [] as CustomFieldValue[]),
      leadId ? getOtherDealsOfContact(leadId, dealId).catch(() => [] as DealRowFull[]) : Promise.resolve([] as DealRowFull[]),
    ])
    return { ...EMPTY, activities, customFields, fieldValues, otherDeals }
  }

  if (tab === 'notes' || tab === 'history') {
    const [activities, history, conversions] = await Promise.all([
      activitiesP,
      getDealHistory(dealId).then(
        (rows) => ({ rows, error: undefined as string | undefined }),
        (err: unknown) => ({ rows: [] as DealHistory[], error: err instanceof Error ? err.message : 'Não foi possível carregar o histórico do negócio.' })
      ),
      tab === 'history' ? conversionsOf(leadId) : Promise.resolve<{ rows: LeadConversion[]; error?: string }>({ rows: [] }),
    ])
    return {
      ...EMPTY,
      activities,
      history: history.rows,
      historyError: history.error,
      conversions: conversions.rows,
      conversionsError: conversions.error,
    }
  }

  // 'activities' / 'messages' / fallback: só atividades. (Mensagens carrega
  // os próprios dados dentro do MessagesPanel.)
  return { ...EMPTY, activities: await activitiesP }
}
