'use server'

import { revalidatePath } from 'next/cache'
import type { SupabaseClient } from '@supabase/supabase-js'
import { requireAdmin, requireMember } from '@/lib/auth/guards'
import { canAddLead, getPlanLimitMessage, LEAD_LIMIT_MESSAGE } from '@/lib/limits'
import { fetchAllRows, fetchByIds } from '@/lib/supabase/fetch-all'
import { getWorkspaceLocale } from '@/lib/supabase/workspace-locale'
import { dayRangeToUtc } from '@/lib/utils/locale'
import { NOT_FOUND_ERROR, toUserMessage } from '@/lib/utils/errors'
import type { Database } from '@/types/supabase'
import { dispatchEvent } from '@/lib/webhooks/dispatcher'
import { WEBHOOK_EVENTS } from '@/lib/webhooks/events'
import {
  escapeLike,
  isLeadStatus,
  isRealDay,
  isUuid,
  normalizeLeadFields,
  normalizeSearchTerm,
  orFilterValue,
  type LeadFieldsInput,
} from '@/components/leads/lead-rules'
import { SEARCH_COLUMN, searchPatterns } from '@/lib/utils/search'
import { reassignDealOwner } from '@/lib/actions/deals'

export type DbLeadStatus = Database['public']['Enums']['lead_status']

type LeadDbRow = Database['public']['Tables']['leads']['Row']
type CompanyDbRow = Database['public']['Tables']['companies']['Row']
type Client = SupabaseClient<Database>

export type LeadRow = LeadDbRow & {
  owner_profile: { full_name: string | null } | null
  company_record: CompanyDbRow | null
}

export interface LeadFilters {
  search?: string
  status?: DbLeadStatus | 'all'
  /** Só leads deste responsável. */
  ownerId?: string
  /** Criados a partir deste dia ('AAAA-MM-DD', fuso do workspace). */
  createdFrom?: string
  /** Criados até este dia, inclusive ('AAAA-MM-DD', fuso do workspace). */
  createdTo?: string
}

export interface LeadPageResult {
  leads: LeadRow[]
  /** Total de leads que batem com os filtros (todas as páginas). */
  total: number
  page: number
  pageSize: number
  error?: string
}

const LEADS_PAGE_SIZE = 50

async function attachOwnerProfiles(supabase: Client, rows: LeadDbRow[]): Promise<LeadRow[]> {
  if (rows.length === 0) return []
  const ownerIds = rows.map((r) => r.owner_id)
  const companyIds = rows.map((r) => r.company_id).filter((id): id is string => Boolean(id))
  const [profiles, companies] = await Promise.all([
    fetchByIds(ownerIds, (ids, from, to) =>
      supabase.from('profiles').select('id, full_name').in('id', ids).order('id').range(from, to)
    ),
    fetchByIds(companyIds, (ids, from, to) =>
      supabase.from('companies').select('*').in('id', ids).order('id').range(from, to)
    ),
  ])
  const map = new Map(profiles.data.map((p) => [p.id, p.full_name]))
  const companyMap = new Map(companies.data.map((company) => [company.id, company]))
  return rows.map((row) => ({
    ...row,
    owner_profile: { full_name: map.get(row.owner_id) ?? null },
    company_record: row.company_id ? companyMap.get(row.company_id) ?? null : null,
  }))
}

type LeadFilterPlan = {
  status: DbLeadStatus | null
  ownerId: string | null
  or: string | null
  gte: string | null
  lt: string | null
}

/** Traduz os filtros da tela em condições seguras (texto escapado, dia no fuso do workspace). */
async function planLeadFilters(filters: LeadFilters | undefined): Promise<LeadFilterPlan> {
  const plan: LeadFilterPlan = { status: null, ownerId: null, or: null, gte: null, lt: null }
  if (filters?.status && filters.status !== 'all' && isLeadStatus(filters.status)) plan.status = filters.status
  if (filters?.ownerId && isUuid(filters.ownerId)) plan.ownerId = filters.ownerId

  const search = normalizeSearchTerm(filters?.search)
  if (search) {
    // search_text = nome, empresa, e-mail e telefone sem acento (campo calculado no banco).
    plan.or = searchPatterns(search)
      .map((pattern) => `${SEARCH_COLUMN}.ilike.${orFilterValue(pattern)}`)
      .join(',')
  }

  const from = isRealDay(filters?.createdFrom) ? filters.createdFrom : null
  const to = isRealDay(filters?.createdTo) ? filters.createdTo : null
  if (from || to) {
    const { timezone } = await getWorkspaceLocale()
    let start = from ?? to ?? ''
    let end = to ?? from ?? ''
    if (start > end) [start, end] = [end, start]
    const range = dayRangeToUtc(start, end, timezone)
    if (from) plan.gte = range.gte
    if (to) plan.lt = range.lt
  }
  return plan
}

function leadQuery(supabase: Client, workspaceId: string, plan: LeadFilterPlan, withCount: boolean) {
  let q = supabase
    .from('leads')
    .select('*', withCount ? { count: 'exact' } : undefined)
    .eq('workspace_id', workspaceId)
  if (plan.status) q = q.eq('status', plan.status)
  if (plan.ownerId) q = q.eq('owner_id', plan.ownerId)
  if (plan.or) q = q.or(plan.or)
  if (plan.gte) q = q.gte('created_at', plan.gte)
  if (plan.lt) q = q.lt('created_at', plan.lt)
  return q.order('created_at', { ascending: false }).order('id', { ascending: false })
}

/**
 * Lista paginada de leads (o que o usuário pode ver: Admin todos, Membro os
 * próprios, pelo RLS). Ordem estável: mais novos primeiro, desempate por id.
 */
export async function getLeadsPage(
  filters?: LeadFilters & { page?: number; pageSize?: number }
): Promise<LeadPageResult> {
  const pageSize = Math.min(Math.max(filters?.pageSize ?? LEADS_PAGE_SIZE, 1), 200)
  let page = Math.max(1, Math.floor(filters?.page ?? 1))

  const guard = await requireMember()
  if (!guard.ok) return { leads: [], total: 0, page, pageSize, error: guard.error }
  const { supabase, workspaceId } = guard.ctx

  const plan = await planLeadFilters(filters)
  const run = (p: number) =>
    leadQuery(supabase, workspaceId, plan, true).range((p - 1) * pageSize, p * pageSize - 1)

  let { data, error, count } = await run(page)
  // Página além da última (ex.: depois de excluir leads): volta para a última que existe.
  if (error?.code === 'PGRST103' || (!error && (data ?? []).length === 0 && (count ?? 0) > 0 && page > 1)) {
    // Fora do intervalo o PostgREST não devolve a contagem: busca o total antes.
    let total = count ?? 0
    if (error?.code === 'PGRST103' || count == null) {
      const head = await leadQuery(supabase, workspaceId, plan, true).range(0, 0)
      total = head.count ?? 0
    }
    page = Math.max(1, Math.ceil(total / pageSize))
    ;({ data, error, count } = await run(page))
  }
  if (error) {
    return { leads: [], total: 0, page, pageSize, error: toUserMessage(error, 'Não foi possível carregar os leads.') }
  }

  return {
    leads: await attachOwnerProfiles(supabase, data ?? []),
    total: count ?? 0,
    page,
    pageSize,
  }
}

/** Todos os leads que batem com os filtros (sem o corte de 1.000 linhas). */
export async function getLeads(filters?: LeadFilters): Promise<LeadRow[]> {
  const guard = await requireMember()
  if (!guard.ok) throw new Error(guard.error)
  const { supabase, workspaceId } = guard.ctx

  const plan = await planLeadFilters(filters)
  const { data, error } = await fetchAllRows<LeadDbRow>((from, to) =>
    leadQuery(supabase, workspaceId, plan, false).range(from, to)
  )
  if (error) throw new Error(toUserMessage(error, 'Não foi possível carregar os leads.'))
  return attachOwnerProfiles(supabase, data)
}

export async function getLead(id: string): Promise<LeadRow | null> {
  if (!isUuid(id)) return null
  const guard = await requireMember()
  if (!guard.ok) return null
  const { supabase, workspaceId } = guard.ctx

  const { data, error } = await supabase
    .from('leads')
    .select('*')
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .maybeSingle()

  if (error || !data) return null
  const [enriched] = await attachOwnerProfiles(supabase, [data])
  return enriched
}

/** Pessoas do workspace (para filtro e troca de responsável). */
export async function getLeadOwnerOptions(): Promise<{ id: string; name: string }[]> {
  const guard = await requireMember()
  if (!guard.ok) return []
  const { supabase, workspaceId } = guard.ctx

  const { data: members } = await supabase
    .from('workspace_members')
    .select('user_id')
    .eq('workspace_id', workspaceId)
  const ids = (members ?? []).map((m) => m.user_id)
  if (ids.length === 0) return []

  const { data: profiles } = await fetchByIds(ids, (batch, from, to) =>
    supabase.from('profiles').select('id, full_name').in('id', batch).order('id').range(from, to)
  )
  const names = new Map(profiles.map((p) => [p.id, p.full_name]))
  return ids
    .map((id) => ({ id, name: names.get(id)?.trim() || 'Sem nome' }))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
}

export interface CreateLeadInput {
  name: string
  email?: string | null
  phone?: string | null
  company?: string | null
  company_id?: string | null
  job_title?: string | null
  status: DbLeadStatus
  /** Número já convertido (parseMoneyInput); null = sem valor. */
  estimated_value?: number | null
  notes?: string | null
  instagram?: string | null
  google_business?: string | null
}

function toFieldsInput(input: Partial<CreateLeadInput>): LeadFieldsInput {
  const { company: _company, company_id: _companyId, ...fields } = input
  return fields
}

export async function findDuplicateLeads(
  name: string,
  email?: string,
  phone?: string
): Promise<{ id: string; name: string; email: string | null; phone: string | null; company: string | null; status: string }[]> {
  const guard = await requireMember()
  if (!guard.ok) return []
  const { supabase, workspaceId } = guard.ctx

  const safeName = normalizeSearchTerm(name)
  const safeEmail = (email ?? '').trim().toLowerCase().slice(0, 255)
  // Telefone: compara os 8 últimos dígitos com o telefone e o WhatsApp (só
  // dígitos, no texto de busca). Assim "(11) 99999-1234", "+55 11 99999-1234"
  // e "1199991234" (sem o 9) contam como o mesmo número.
  const phoneDigits = (phone ?? '').replace(/\D/g, '')
  const phoneTail = phoneDigits.length >= 8 ? phoneDigits.slice(-8) : ''
  if (!safeName && !safeEmail && !phoneTail) return []

  // Mesmo nome (sem diferenciar maiúsculas), mesmo e-mail ou mesmo telefone.
  const filters: string[] = []
  if (safeName) filters.push(`name.ilike.${orFilterValue(escapeLike(safeName))}`)
  if (safeEmail) filters.push(`email.ilike.${orFilterValue(escapeLike(safeEmail))}`)
  if (phoneTail) filters.push(`${SEARCH_COLUMN}.ilike.${orFilterValue(`%${phoneTail}%`)}`)

  const { data, error } = await supabase
    .from('leads')
    .select('id, name, email, phone, company, status')
    .eq('workspace_id', workspaceId)
    .or(filters.join(','))
    .order('created_at', { ascending: false })
    .limit(5)

  if (error) return []
  return data ?? []
}

export async function createLead(input: CreateLeadInput): Promise<{ error?: string; id?: string }> {
  const fields = normalizeLeadFields(toFieldsInput(input), 'create')
  if (!fields.ok) return { error: fields.error }

  const guard = await requireMember()
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId, defaultOwnerId } = guard.ctx

  if (!(await canAddLead(workspaceId))) return { error: LEAD_LIMIT_MESSAGE }

  const company = await resolveLeadCompany(supabase, workspaceId, input.company_id, input.company)
  if (company.error) return { error: company.error }

  const { data, error } = await supabase
    .from('leads')
    .insert({
      ...fields.value,
      name: fields.value.name ?? '',
      company_id: company.id ?? null,
      company: company.name ?? null,
      workspace_id: workspaceId,
      owner_id: defaultOwnerId,
    })
    .select('id')
    .single()

  if (error) {
    // Não deixa empresa recém-criada sobrando se o lead não entrou.
    if (company.created && company.id) {
      await supabase.from('companies').delete().eq('id', company.id).eq('workspace_id', workspaceId)
    }
    return { error: getPlanLimitMessage(error) ?? toUserMessage(error, 'Não foi possível criar o lead.') }
  }

  if (company.created && company.id) {
    dispatchEvent(workspaceId, WEBHOOK_EVENTS.COMPANY_CREATED, { id: company.id, name: company.name }).catch(() => {})
  }
  dispatchEvent(workspaceId, WEBHOOK_EVENTS.CONTACT_CREATED, { id: data.id, ...fields.value }).catch(() => {})
  revalidatePath('/leads')
  return { id: data.id }
}

/**
 * Atualiza o lead. Contrato: campo `null` ou '' = limpar; campo ausente = não mexer.
 * Membro só altera os próprios leads (RLS); 0 linhas alteradas vira erro.
 */
export async function updateLead(id: string, input: Partial<CreateLeadInput>): Promise<{ error?: string }> {
  if (!isUuid(id)) return { error: NOT_FOUND_ERROR }
  const fields = normalizeLeadFields(toFieldsInput(input), 'update')
  if (!fields.ok) return { error: fields.error }

  const guard = await requireMember()
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId } = guard.ctx

  const shouldResolveCompany = input.company_id !== undefined || input.company !== undefined
  const company = shouldResolveCompany
    ? await resolveLeadCompany(supabase, workspaceId, input.company_id, input.company)
    : null
  if (company?.error) return { error: company.error }

  // Empresa antes da edição: os negócios só acompanham uma troca de verdade.
  let previousCompanyId: string | null = null
  if (company) {
    const { data: before } = await supabase
      .from('leads')
      .select('company_id')
      .eq('id', id)
      .eq('workspace_id', workspaceId)
      .maybeSingle()
    previousCompanyId = before?.company_id ?? null
  }

  const updateData: Database['public']['Tables']['leads']['Update'] = { ...fields.value }
  if (company) {
    updateData.company_id = company.id ?? null
    updateData.company = company.name ?? null
  }

  if (Object.keys(updateData).length === 0) return {}

  const { data: updated, error } = await supabase
    .from('leads')
    .update(updateData)
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .select('id')

  if (error || !updated || updated.length === 0) {
    if (company?.created && company.id) {
      await supabase.from('companies').delete().eq('id', company.id).eq('workspace_id', workspaceId)
    }
    if (error) return { error: toUserMessage(error, 'Não foi possível salvar o lead.') }
    return { error: 'Lead não encontrado ou você não tem acesso a ele.' }
  }

  const newCompanyId = company?.id ?? null
  if (company && newCompanyId !== previousCompanyId) {
    // Só os negócios que estavam com a empresa antiga (ou sem empresa) mudam;
    // um negócio ajustado à mão para outra empresa fica como está.
    let dealsUpdate = supabase
      .from('deals')
      .update({ company_id: newCompanyId })
      .eq('lead_id', id)
      .eq('workspace_id', workspaceId)
    dealsUpdate = previousCompanyId
      ? dealsUpdate.or(`company_id.is.null,company_id.eq.${previousCompanyId}`)
      : dealsUpdate.is('company_id', null)
    const { error: dealsError } = await dealsUpdate

    if (dealsError) {
      return { error: toUserMessage(dealsError, 'O lead foi salvo, mas a empresa dos negócios dele não foi atualizada.') }
    }
    if (company.created && company.id) {
      dispatchEvent(workspaceId, WEBHOOK_EVENTS.COMPANY_CREATED, { id: company.id, name: company.name }).catch(() => {})
    }
    revalidatePath('/pipeline')
  }

  dispatchEvent(workspaceId, WEBHOOK_EVENTS.CONTACT_UPDATED, { id, ...updateData }).catch(() => {})
  revalidatePath('/leads')
  revalidatePath(`/leads/${id}`)
  return {}
}

/**
 * "Usar este" no aviso de duplicado: completa o lead existente com o que foi
 * digitado, sem apagar nada que ele já tem. Notas novas são somadas às antigas.
 */
export async function fillLeadBlanks(id: string, input: Partial<CreateLeadInput>): Promise<{ error?: string; filled?: number }> {
  if (!isUuid(id)) return { error: NOT_FOUND_ERROR }
  const guard = await requireMember()
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId } = guard.ctx

  const { data: lead, error } = await supabase
    .from('leads')
    .select('*')
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .maybeSingle()
  if (error) return { error: toUserMessage(error, 'Não foi possível abrir o lead existente.') }
  if (!lead) return { error: 'Lead não encontrado ou você não tem acesso a ele.' }

  const patch: Partial<CreateLeadInput> = {}
  const isBlank = (v: unknown) => v === null || v === undefined || (typeof v === 'string' && v.trim() === '')
  const keys = ['email', 'phone', 'job_title', 'instagram', 'google_business'] as const
  for (const key of keys) {
    const typed = input[key]
    if (!isBlank(typed) && isBlank(lead[key])) patch[key] = typed
  }
  if (input.estimated_value != null && lead.estimated_value == null) patch.estimated_value = input.estimated_value
  const typedNotes = input.notes?.trim()
  if (typedNotes && !(lead.notes ?? '').includes(typedNotes)) {
    patch.notes = lead.notes?.trim() ? `${lead.notes.trim()}\n\n${typedNotes}` : typedNotes
  }
  if (!lead.company_id && !lead.company && (input.company_id || input.company?.trim())) {
    patch.company_id = input.company_id ?? null
    patch.company = input.company ?? null
  }

  const filled = Object.keys(patch).length
  if (filled === 0) return { filled: 0 }
  const result = await updateLead(id, patch)
  if (result.error) return { error: result.error }
  return { filled }
}

type ResolvedCompany = { id?: string | null; name?: string | null; created?: boolean; error?: string }

/**
 * Empresa do lead: pelo id escolhido, ou pelo nome digitado (mesmo nome sem
 * diferenciar maiúsculas, com % e _ tratados como texto), criando se não existir.
 * Nome vazio e sem id = sem empresa.
 */
async function resolveLeadCompany(
  supabase: Client,
  workspaceId: string,
  companyId?: string | null,
  companyName?: string | null
): Promise<ResolvedCompany> {
  const name = (companyName ?? '').replace(/\s+/g, ' ').trim()

  if (companyId) {
    if (!isUuid(companyId)) return { error: 'Empresa selecionada não encontrada.' }
    const { data, error } = await supabase
      .from('companies')
      .select('id, name')
      .eq('id', companyId)
      .eq('workspace_id', workspaceId)
      .maybeSingle()

    if (error || !data) return { error: 'Empresa selecionada não encontrada.' }
    return { id: data.id, name: data.name }
  }

  if (!name) return { id: null, name: null }
  if (name.length > 255) return { error: 'Nome da empresa: no máximo 255 caracteres.' }

  const { data: candidates, error: findError } = await supabase
    .from('companies')
    .select('id, name')
    .eq('workspace_id', workspaceId)
    .ilike('name', escapeLike(name))
    .order('created_at', { ascending: true })
    .limit(20)
  if (findError) return { error: toUserMessage(findError, 'Não foi possível conferir a empresa.') }

  const wanted = name.toLocaleLowerCase('pt-BR')
  const existing = (candidates ?? []).find((c) => c.name.trim().toLocaleLowerCase('pt-BR') === wanted)
  if (existing) return { id: existing.id, name: existing.name }

  const { data, error } = await supabase
    .from('companies')
    .insert({ workspace_id: workspaceId, name })
    .select('id, name')
    .single()

  if (error) return { error: toUserMessage(error, 'Não foi possível cadastrar a empresa.') }
  return { id: data.id, name: data.name, created: true }
}

/** Troca o responsável do lead. Só admin, e só para quem é membro do workspace. */
export async function reassignLeadOwner(id: string, newOwnerId: string): Promise<{ error?: string; warning?: string; movedDeals?: number }> {
  if (!isUuid(id)) return { error: NOT_FOUND_ERROR }
  if (!isUuid(newOwnerId)) return { error: 'Escolha um membro do workspace.' }

  const guard = await requireAdmin('Apenas administradores podem trocar o responsável do lead.')
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId } = guard.ctx

  const { data: target } = await supabase
    .from('workspace_members')
    .select('user_id')
    .eq('workspace_id', workspaceId)
    .eq('user_id', newOwnerId)
    .maybeSingle()
  if (!target) return { error: 'Essa pessoa não é membro deste workspace.' }

  const { data: updated, error } = await supabase
    .from('leads')
    .update({ owner_id: newOwnerId })
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .select('id')

  if (error) return { error: toUserMessage(error, 'Não foi possível trocar o responsável.') }
  if (!updated || updated.length === 0) return { error: 'Lead não encontrado ou você não tem acesso a ele.' }

  // Os negócios em aberto do lead vão junto: senão o novo responsável vê a
  // conversa, mas não o negócio dela (membro só vê negócio que é dele).
  const { data: openDeals } = await supabase
    .from('deals')
    .select('id, owner_id')
    .eq('workspace_id', workspaceId)
    .eq('lead_id', id)
    .eq('status', 'open')
  let movedDeals = 0
  const problems: string[] = []
  for (const deal of openDeals ?? []) {
    if (deal.owner_id === newOwnerId) continue
    const moved = await reassignDealOwner(deal.id, newOwnerId)
    if (moved.error) problems.push(moved.error)
    else movedDeals++
  }

  revalidatePath('/leads')
  revalidatePath(`/leads/${id}`)
  revalidatePath('/pipeline')
  revalidatePath('/inbox')
  if (problems.length > 0) {
    return {
      movedDeals,
      warning: `O responsável do lead foi trocado, mas ${problems.length === 1 ? 'um negócio aberto continuou' : `${problems.length} negócios abertos continuaram`} com o responsável anterior: ${problems[0]}`,
    }
  }
  return { movedDeals }
}

export async function deleteLead(id: string): Promise<{ error?: string }> {
  if (!isUuid(id)) return { error: NOT_FOUND_ERROR }
  const guard = await requireMember()
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId } = guard.ctx

  const { data: deleted, error } = await supabase
    .from('leads')
    .delete()
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .select('id')

  if (error) return { error: toUserMessage(error, 'Não foi possível excluir o lead.') }
  if (!deleted || deleted.length === 0) return { error: 'Lead não encontrado ou você não tem acesso a ele.' }

  dispatchEvent(workspaceId, WEBHOOK_EVENTS.CONTACT_DELETED, { id }).catch(() => {})
  revalidatePath('/leads')
  revalidatePath('/pipeline')
  return {}
}
