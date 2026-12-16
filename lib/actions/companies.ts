'use server'

import { revalidatePath } from 'next/cache'
import { requireMember } from '@/lib/auth/guards'
import { createServiceClient } from '@/lib/supabase/service'
import { fetchAllRows } from '@/lib/supabase/fetch-all'
import { NOT_FOUND_ERROR, toUserMessage } from '@/lib/utils/errors'
import type { Company, UpdateCompany } from '@/types/supabase'
import { dispatchEvent } from '@/lib/webhooks/dispatcher'
import { WEBHOOK_EVENTS } from '@/lib/webhooks/events'
import { isUuid, normalizeSearchTerm } from '@/components/leads/lead-rules'
import { SEARCH_COLUMN, literalSearchPattern } from '@/lib/utils/search'

export async function getCompany(id: string): Promise<Company | null> {
  if (!isUuid(id)) return null
  const guard = await requireMember()
  if (!guard.ok) return null
  const { supabase, workspaceId } = guard.ctx
  const { data, error } = await supabase
    .from('companies')
    .select('*')
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .maybeSingle()

  if (error) return null
  return data
}

export type CompanyWithStats = Company & {
  leads_count: number
  deals_count: number
}

/**
 * Todas as empresas do workspace, com quantos leads e negócios cada uma tem
 * (dos que o usuário enxerga). Lê tudo em páginas: sem o corte de 1.000 linhas.
 */
export async function getCompanies(): Promise<CompanyWithStats[]> {
  const guard = await requireMember()
  if (!guard.ok) throw new Error(guard.error)
  const { supabase, workspaceId } = guard.ctx

  const [companies, leads, deals] = await Promise.all([
    fetchAllRows<Company>((from, to) =>
      supabase
        .from('companies')
        .select('*')
        .eq('workspace_id', workspaceId)
        .order('name', { ascending: true })
        .order('id')
        .range(from, to)
    ),
    fetchAllRows<{ id: string; company_id: string | null; company: string | null }>((from, to) =>
      supabase
        .from('leads')
        .select('id, company_id, company')
        .eq('workspace_id', workspaceId)
        .order('id')
        .range(from, to)
    ),
    fetchAllRows<{ id: string; company_id: string | null }>((from, to) =>
      supabase
        .from('deals')
        .select('id, company_id')
        .eq('workspace_id', workspaceId)
        .order('id')
        .range(from, to)
    ),
  ])

  if (companies.error) throw new Error(toUserMessage(companies.error, 'Não foi possível carregar as empresas.'))

  const byName = new Map<string, string>()
  for (const company of companies.data) {
    const key = company.name.trim().toLowerCase()
    if (!byName.has(key)) byName.set(key, company.id)
  }

  const leadCounts = new Map<string, number>()
  for (const lead of leads.data) {
    const id = lead.company_id ?? (lead.company ? byName.get(lead.company.trim().toLowerCase()) : undefined)
    if (id) leadCounts.set(id, (leadCounts.get(id) ?? 0) + 1)
  }
  const dealCounts = new Map<string, number>()
  for (const deal of deals.data) {
    if (deal.company_id) dealCounts.set(deal.company_id, (dealCounts.get(deal.company_id) ?? 0) + 1)
  }

  return companies.data.map((company) => ({
    ...company,
    leads_count: leadCounts.get(company.id) ?? 0,
    deals_count: dealCounts.get(company.id) ?? 0,
  }))
}

type CompanyPatch = Omit<UpdateCompany, 'id' | 'workspace_id' | 'created_at'>

const COMPANY_TEXT_LIMITS: Partial<Record<keyof CompanyPatch, number>> = {
  website: 500,
  cnpj: 32,
  city: 120,
  state: 60,
  category: 120,
  segment: 120,
  employee_count: 60,
  current_crm: 120,
  faturamento_estimado: 120,
  linkedin_url: 500,
  notes: 10_000,
}

/**
 * Normaliza os campos da empresa. Contrato: `null` ou '' = limpar;
 * ausente = não mexer. Nome, quando enviado, não pode ficar vazio.
 */
function normalizeCompanyPatch(input: CompanyPatch, mode: 'create' | 'update'): { ok: true; value: CompanyPatch } | { ok: false; error: string } {
  const out: CompanyPatch = {}

  if (mode === 'create' || input.name !== undefined) {
    const name = (input.name ?? '').replace(/\s+/g, ' ').trim()
    if (!name) return { ok: false, error: 'Nome da empresa é obrigatório.' }
    if (name.length > 255) return { ok: false, error: 'Nome da empresa: no máximo 255 caracteres.' }
    out.name = name
  }

  for (const key of Object.keys(COMPANY_TEXT_LIMITS) as (keyof CompanyPatch)[]) {
    const raw = input[key]
    if (raw === undefined) continue
    const max = COMPANY_TEXT_LIMITS[key] ?? 255
    const value = typeof raw === 'string' ? raw.trim() : raw
    if (value === null || value === '') {
      Object.assign(out, { [key]: null })
      continue
    }
    if (typeof value !== 'string') return { ok: false, error: 'Um dos valores informados é inválido.' }
    if (value.length > max) return { ok: false, error: `Um dos campos passou de ${max} caracteres.` }
    Object.assign(out, { [key]: value })
  }

  return { ok: true, value: out }
}

export async function updateCompany(id: string, input: CompanyPatch): Promise<{ data?: Company; error?: string }> {
  if (!isUuid(id)) return { error: NOT_FOUND_ERROR }
  const parsed = normalizeCompanyPatch(input, 'update')
  if (!parsed.ok) return { error: parsed.error }
  if (Object.keys(parsed.value).length === 0) return { error: 'Nada para salvar.' }

  const guard = await requireMember()
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId } = guard.ctx

  const { data, error } = await supabase
    .from('companies')
    .update(parsed.value)
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .select()
    .maybeSingle()

  if (error) return { error: toUserMessage(error, 'Não foi possível salvar a empresa.') }
  if (!data) return { error: 'Empresa não encontrada ou você não tem acesso a ela.' }

  // O nome em texto dos leads acompanha a empresa vinculada.
  if (parsed.value.name) {
    await supabase
      .from('leads')
      .update({ company: parsed.value.name })
      .eq('company_id', id)
      .eq('workspace_id', workspaceId)
  }

  dispatchEvent(workspaceId, WEBHOOK_EVENTS.COMPANY_UPDATED, { id, ...parsed.value }).catch(() => {})
  revalidatePath('/leads')
  return { data }
}

export async function findDuplicateCompanies(name: string): Promise<Company[]> {
  const term = normalizeSearchTerm(name)
  if (!term) return []
  const guard = await requireMember()
  if (!guard.ok) return []
  const { supabase, workspaceId } = guard.ctx
  const { data } = await supabase
    .from('companies')
    .select('*')
    .eq('workspace_id', workspaceId)
    .ilike(SEARCH_COLUMN, literalSearchPattern(term))
    .order('name')
    .limit(5)
  return data ?? []
}

export async function createCompany(input: Partial<Company> & { name: string }): Promise<{ data?: Company; error?: string }> {
  const { id: _id, workspace_id: _ws, created_at: _ca, updated_at: _ua, ...rest } = input
  const parsed = normalizeCompanyPatch(rest, 'create')
  if (!parsed.ok) return { error: parsed.error }

  const guard = await requireMember()
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId } = guard.ctx

  const { data, error } = await supabase
    .from('companies')
    .insert({ ...parsed.value, name: parsed.value.name ?? '', workspace_id: workspaceId })
    .select()
    .single()

  if (error) return { error: toUserMessage(error, 'Não foi possível criar a empresa.') }
  dispatchEvent(workspaceId, WEBHOOK_EVENTS.COMPANY_CREATED, { id: data.id, ...parsed.value }).catch(() => {})
  // O pipeline busca empresas no cliente; só a listagem de /leads vem do servidor.
  revalidatePath('/leads')
  return { data }
}

/**
 * Exclui uma empresa. Regra do banco: admin apaga qualquer uma; membro só apaga
 * empresa sem lead nem negócio. Leads e negócios ligados ficam sem empresa
 * (`on delete set null`), nada deles é apagado.
 */
export async function deleteCompany(id: string): Promise<{ error?: string }> {
  if (!isUuid(id)) return { error: NOT_FOUND_ERROR }
  const guard = await requireMember()
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId } = guard.ctx

  const { data: deleted, error } = await supabase
    .from('companies')
    .delete()
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .select('id')

  if (error) return { error: toUserMessage(error, 'Não foi possível excluir a empresa.') }

  if (!deleted || deleted.length === 0) {
    // O banco não apagou nada: descobre se é porque a empresa está em uso.
    // A contagem usa o cliente de serviço porque o membro não enxerga os itens dos outros.
    const service = createServiceClient()
    const [leads, deals] = await Promise.all([
      service.from('leads').select('id', { count: 'exact', head: true }).eq('company_id', id).eq('workspace_id', workspaceId),
      service.from('deals').select('id', { count: 'exact', head: true }).eq('company_id', id).eq('workspace_id', workspaceId),
    ])
    const leadsCount = leads.count ?? 0
    const dealsCount = deals.count ?? 0
    if (leadsCount > 0 || dealsCount > 0) {
      const parts = [
        leadsCount > 0 ? `${leadsCount} ${leadsCount === 1 ? 'lead' : 'leads'}` : null,
        dealsCount > 0 ? `${dealsCount} ${dealsCount === 1 ? 'negócio' : 'negócios'}` : null,
      ].filter(Boolean)
      return { error: `Empresa em uso (${parts.join(' e ')}). Só um administrador pode excluí-la.` }
    }
    return { error: 'Você não tem permissão para excluir esta empresa, ou ela já foi excluída.' }
  }

  revalidatePath('/leads')
  revalidatePath('/pipeline')
  return {}
}
