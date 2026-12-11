'use server'

import { revalidatePath } from 'next/cache'
import { requireMember } from '@/lib/auth/guards'
import { NOT_FOUND_ERROR, toUserMessage } from '@/lib/utils/errors'
import type { Contact, UpdateLead } from '@/types/supabase'
import {
  isUuid,
  normalizeLeadFields,
  normalizeSearchTerm,
  type LeadFieldsInput,
} from '@/components/leads/lead-rules'
import { SEARCH_COLUMN, searchPattern } from '@/lib/utils/search'

export type ContactOption = Pick<Contact, 'id' | 'name' | 'email' | 'phone' | 'company' | 'company_id'>

export async function getContact(id: string): Promise<Contact | null> {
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

  if (error) return null
  return data
}

export async function getContactsForSelect(search?: string): Promise<ContactOption[]> {
  const guard = await requireMember()
  if (!guard.ok) return []
  const { supabase, workspaceId } = guard.ctx

  let query = supabase
    .from('leads')
    .select('id, name, email, phone, company, company_id')
    .eq('workspace_id', workspaceId)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(100)

  const safeSearch = normalizeSearchTerm(search)
  if (safeSearch) {
    query = query.ilike(SEARCH_COLUMN, searchPattern(safeSearch))
  }

  const { data, error } = await query
  if (error) return []
  return data ?? []
}

type ContactPatch = Omit<UpdateLead, 'id' | 'workspace_id' | 'created_at' | 'owner_id'>

/**
 * Edição de contato pelo painel do negócio. Mesmas regras do formulário de
 * lead: nome não fica vazio, e-mail válido (minúsculas), telefone válido,
 * data de nascimento válida; '' ou null = limpar.
 */
export async function updateContact(id: string, input: ContactPatch): Promise<{ data?: Contact; error?: string }> {
  if (!isUuid(id)) return { error: NOT_FOUND_ERROR }

  const {
    id: _id,
    workspace_id: _ws,
    created_at: _ca,
    owner_id: _ow,
    updated_at: _ua,
    company: rawCompany,
    company_id: rawCompanyId,
    estimated_value,
    status,
    ...rest
  } = input as ContactPatch & { id?: string; workspace_id?: string; created_at?: string; owner_id?: string }

  const fieldsInput: LeadFieldsInput = { ...rest, status: status ?? undefined }
  if (estimated_value !== undefined) fieldsInput.estimated_value = estimated_value === null ? null : Number(estimated_value)
  const fields = normalizeLeadFields(fieldsInput, 'update')
  if (!fields.ok) return { error: fields.error }

  const patch: ContactPatch = { ...fields.value }
  if (rawCompany !== undefined) patch.company = rawCompany?.trim() ? rawCompany.trim() : null
  if (rawCompanyId !== undefined) {
    if (rawCompanyId !== null && rawCompanyId !== '' && !isUuid(rawCompanyId)) return { error: 'Empresa inválida.' }
    patch.company_id = rawCompanyId || null
  }
  if (Object.keys(patch).length === 0) return { error: 'Nada para salvar.' }

  const guard = await requireMember()
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId } = guard.ctx

  const { data, error } = await supabase
    .from('leads')
    .update(patch)
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .select()
    .maybeSingle()

  if (error) return { error: toUserMessage(error, 'Não foi possível salvar o contato.') }
  if (!data) return { error: 'Contato não encontrado ou você não tem acesso a ele.' }
  // O ContactTab atualiza o estado local e propaga ao board; a lista de leads é recarregada.
  revalidatePath('/leads')
  revalidatePath(`/leads/${id}`)
  return { data }
}
