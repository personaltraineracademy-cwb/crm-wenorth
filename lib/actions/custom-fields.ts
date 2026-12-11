'use server'

import { revalidatePath } from 'next/cache'
import { requireAdmin, requireMember, type SessionContext } from '@/lib/auth/guards'
import { NOT_FOUND_ERROR, toUserMessage } from '@/lib/utils/errors'
import type { CustomFieldDefinition, CustomFieldValue, CustomFieldEntity } from '@/types/supabase'
import type { Database } from '@/types/supabase'
import { isUuid } from '@/components/leads/lead-rules'
import { optionList, validateFieldValue } from '@/lib/services/custom-field-validation'

type FieldType = Database['public']['Enums']['custom_field_type']
type DefinitionUpdate = Database['public']['Tables']['custom_field_definitions']['Update']

const ADMIN_ONLY_FIELDS = 'Apenas administradores podem gerenciar campos personalizados.'
const LABEL_MAX = 60
const GROUP_MAX = 60
const OPTION_MAX = 100
const OPTIONS_LIMIT = 100
const DEFAULT_GROUP = 'Informações Adicionais'
const FIELD_TYPES: readonly FieldType[] = [
  'text', 'number', 'monetary', 'date', 'datetime', 'phone', 'email', 'url', 'select', 'multi_select', 'textarea', 'checkbox',
]
const ENTITIES: readonly CustomFieldEntity[] = ['contact', 'company', 'deal']

type Supabase = SessionContext['supabase']

/** Campos ativos de uma entidade (removidos não aparecem nas fichas). */
export async function getCustomFieldDefinitions(entityType: CustomFieldEntity): Promise<CustomFieldDefinition[]> {
  const guard = await requireMember()
  if (!guard.ok) return []
  const { supabase, workspaceId } = guard.ctx
  const { data, error } = await supabase
    .from('custom_field_definitions')
    .select('*')
    .eq('workspace_id', workspaceId)
    .eq('entity_type', entityType)
    .eq('is_active', true)
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true })

  if (error) return []
  return data
}

export async function getCustomFieldValues(entityId: string): Promise<CustomFieldValue[]> {
  if (!isUuid(entityId)) return []
  const guard = await requireMember()
  if (!guard.ok) return []
  const { supabase, workspaceId } = guard.ctx
  const { data, error } = await supabase
    .from('custom_field_values')
    .select('*')
    .eq('workspace_id', workspaceId)
    .eq('entity_id', entityId)

  if (error) return []
  return data
}

/**
 * Grava o valor de um campo personalizado. Vazio = apaga o valor (exceto em
 * campo obrigatório, que não pode ficar vazio). O valor é conferido pelo tipo.
 */
export async function upsertCustomFieldValue(fieldId: string, entityId: string, value: string): Promise<{ error?: string }> {
  if (!isUuid(fieldId) || !isUuid(entityId)) return { error: NOT_FOUND_ERROR }
  const guard = await requireMember()
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId } = guard.ctx

  const { data: field } = await supabase
    .from('custom_field_definitions')
    .select('*')
    .eq('id', fieldId)
    .eq('workspace_id', workspaceId)
    .eq('is_active', true)
    .maybeSingle()
  if (!field) return { error: 'Este campo foi removido ou não existe.' }

  const raw = (value ?? '').trim()
  if (!raw) {
    if (field.is_required) return { error: `${field.label} é obrigatório e não pode ficar vazio.` }
    const { error } = await supabase
      .from('custom_field_values')
      .delete()
      .eq('workspace_id', workspaceId)
      .eq('field_id', fieldId)
      .eq('entity_id', entityId)
    if (error) return { error: toUserMessage(error, 'Não foi possível limpar o campo.') }
    return {}
  }

  const checked = validateFieldValue(field, raw)
  if (!checked.ok) return { error: checked.error }

  const { error } = await supabase
    .from('custom_field_values')
    .upsert({
      workspace_id: workspaceId,
      field_id: fieldId,
      entity_id: entityId,
      value: checked.value,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'field_id, entity_id' })

  if (error) return { error: toUserMessage(error, 'Não foi possível salvar o campo.') }
  return {}
}

// ─── Validação das definições (compartilhada pelas duas telas de gestão) ─────

type DefinitionInput = {
  label?: string
  fieldType?: FieldType
  groupName?: string | null
  isRequired?: boolean
  options?: string[] | null
}

function validateDefinition(input: DefinitionInput, mode: 'create' | 'update', currentType?: FieldType) {
  const out: DefinitionUpdate = {}

  if (mode === 'create' || input.label !== undefined) {
    const label = (input.label ?? '').replace(/\s+/g, ' ').trim()
    if (!label) return { error: 'Informe o nome do campo.' }
    if (label.length > LABEL_MAX) return { error: `Nome do campo: no máximo ${LABEL_MAX} caracteres.` }
    out.label = label
  }

  if (mode === 'create') {
    if (!input.fieldType || !FIELD_TYPES.includes(input.fieldType)) return { error: 'Escolha o tipo do campo.' }
    out.field_type = input.fieldType
  } else if (input.fieldType !== undefined) {
    if (!FIELD_TYPES.includes(input.fieldType)) return { error: 'Tipo de campo inválido.' }
    out.field_type = input.fieldType
  }

  if (mode === 'create' || input.groupName !== undefined) {
    const group = (input.groupName ?? '').replace(/\s+/g, ' ').trim() || DEFAULT_GROUP
    if (group.length > GROUP_MAX) return { error: `Grupo: no máximo ${GROUP_MAX} caracteres.` }
    out.group_name = group
  }

  if (input.isRequired !== undefined) out.is_required = Boolean(input.isRequired)

  const type = out.field_type ?? currentType
  const needsOptions = type === 'select' || type === 'multi_select'
  if (input.options !== undefined || (mode === 'create' && needsOptions)) {
    if (needsOptions) {
      const seen = new Set<string>()
      const options: string[] = []
      for (const raw of input.options ?? []) {
        const option = raw.replace(/\s+/g, ' ').trim()
        if (!option) continue
        if (option.length > OPTION_MAX) return { error: `Cada opção pode ter no máximo ${OPTION_MAX} caracteres.` }
        const key = option.toLowerCase()
        if (seen.has(key)) return { error: `A opção "${option}" está repetida.` }
        seen.add(key)
        options.push(option)
      }
      if (options.length === 0) return { error: 'Informe pelo menos uma opção.' }
      if (options.length > OPTIONS_LIMIT) return { error: `No máximo ${OPTIONS_LIMIT} opções.` }
      out.options = options
    } else {
      out.options = null
    }
  }

  return { value: out }
}

async function labelTaken(
  supabase: Supabase,
  workspaceId: string,
  entityType: CustomFieldEntity,
  label: string,
  exceptId?: string
): Promise<boolean> {
  const { data } = await supabase
    .from('custom_field_definitions')
    .select('id, label')
    .eq('workspace_id', workspaceId)
    .eq('entity_type', entityType)
    .eq('is_active', true)
  const wanted = label.toLowerCase()
  return (data ?? []).some((f) => f.id !== exceptId && f.label.trim().toLowerCase() === wanted)
}

async function nextSortOrder(supabase: Supabase, workspaceId: string, entityType: CustomFieldEntity): Promise<number> {
  const { data } = await supabase
    .from('custom_field_definitions')
    .select('sort_order')
    .eq('workspace_id', workspaceId)
    .eq('entity_type', entityType)
    .order('sort_order', { ascending: false })
    .limit(1)
  return (data?.[0]?.sort_order ?? -1) + 1
}

const DUPLICATE_LABEL = 'Já existe um campo com esse nome.'

// ─── Gestão pelo painel do negócio ───────────────────────────────────────────

export async function createCustomFieldDefinition(
  input: Partial<CustomFieldDefinition> & { entity_type: CustomFieldEntity; label: string }
): Promise<{ data?: CustomFieldDefinition; error?: string }> {
  const result = await settingsCreateCustomField({
    label: input.label,
    entityType: input.entity_type,
    fieldType: input.field_type ?? 'text',
    groupName: input.group_name ?? undefined,
    isRequired: input.is_required ?? false,
    options: input.options === undefined || input.options === null ? null : optionList(input.options),
    allowEmptyOptions: true,
  })
  if (result.error) return { error: result.error }
  return { data: result.data }
}

export async function updateCustomFieldDefinition(id: string, input: Partial<CustomFieldDefinition>): Promise<{ error?: string }> {
  const result = await settingsUpdateCustomField(id, {
    label: input.label,
    fieldType: input.field_type,
    groupName: input.group_name,
    isRequired: input.is_required,
    options: input.options === undefined ? undefined : input.options === null ? null : optionList(input.options),
    sortOrder: input.sort_order,
    placeholder: input.placeholder,
  })
  return result.error ? { error: result.error } : {}
}

export async function deleteCustomFieldDefinition(id: string): Promise<{ error?: string }> {
  const result = await settingsDeleteCustomField(id)
  return result.error ? { error: result.error } : {}
}

// ─── Settings UI — admin-guarded ──────────────────────────────────────────────

export async function settingsGetCustomFields(entityType?: CustomFieldEntity): Promise<CustomFieldDefinition[]> {
  const guard = await requireMember()
  if (!guard.ok) return []
  const { supabase, workspaceId } = guard.ctx

  let q = supabase
    .from('custom_field_definitions')
    .select('*')
    .eq('workspace_id', workspaceId)
    .eq('is_active', true)
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true })

  if (entityType) q = q.eq('entity_type', entityType)

  const { data } = await q
  return data ?? []
}

export async function settingsCreateCustomField(input: {
  label: string
  entityType: CustomFieldEntity
  fieldType: FieldType
  groupName?: string
  isRequired?: boolean
  options?: string[] | null
  /** Painel do negócio: cria seleção antes de preencher as opções e numera nome repetido. */
  allowEmptyOptions?: boolean
}): Promise<{ data?: CustomFieldDefinition; error: string | null }> {
  if (!ENTITIES.includes(input.entityType)) return { error: 'Tipo de cadastro inválido.' }
  const needsOptions = input.fieldType === 'select' || input.fieldType === 'multi_select'
  const parsed = validateDefinition(
    {
      label: input.label,
      fieldType: input.fieldType,
      groupName: input.groupName,
      isRequired: input.isRequired ?? false,
      options: input.allowEmptyOptions && needsOptions && !(input.options ?? []).length ? undefined : input.options ?? null,
    },
    input.allowEmptyOptions && needsOptions && !(input.options ?? []).length ? 'update' : 'create'
  )
  if ('error' in parsed) return { error: parsed.error ?? 'Dados inválidos.' }

  const guard = await requireAdmin(ADMIN_ONLY_FIELDS)
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId } = guard.ctx

  let label = parsed.value.label ?? input.label.trim()
  if (!label) return { error: 'Informe o nome do campo.' }
  if (await labelTaken(supabase, workspaceId, input.entityType, label)) {
    if (!input.allowEmptyOptions) return { error: DUPLICATE_LABEL }
    // Painel do negócio cria "Novo campo" para o usuário renomear depois: numera.
    const base = label
    let n = 2
    while (n < 100 && (await labelTaken(supabase, workspaceId, input.entityType, `${base} ${n}`))) n++
    label = `${base} ${n}`
  }

  const { data, error } = await supabase
    .from('custom_field_definitions')
    .insert({
      workspace_id: workspaceId,
      entity_type: input.entityType,
      field_type: input.fieldType,
      label,
      group_name: parsed.value.group_name ?? DEFAULT_GROUP,
      is_required: parsed.value.is_required ?? false,
      options: parsed.value.options ?? null,
      sort_order: await nextSortOrder(supabase, workspaceId, input.entityType),
    })
    .select()
    .single()

  if (error) return { error: toUserMessage(error, 'Não foi possível criar o campo.') }
  revalidatePath('/settings/custom-fields')
  return { data, error: null }
}

export async function settingsUpdateCustomField(
  id: string,
  input: {
    label?: string
    isRequired?: boolean
    options?: string[] | null
    groupName?: string | null
    fieldType?: FieldType
    sortOrder?: number
    placeholder?: string | null
  }
): Promise<{ error: string | null }> {
  if (!isUuid(id)) return { error: NOT_FOUND_ERROR }
  const guard = await requireAdmin(ADMIN_ONLY_FIELDS)
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId } = guard.ctx

  const { data: current } = await supabase
    .from('custom_field_definitions')
    .select('id, entity_type, field_type')
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .eq('is_active', true)
    .maybeSingle()
  if (!current) return { error: 'Campo não encontrado.' }

  const parsed = validateDefinition(
    {
      label: input.label,
      fieldType: input.fieldType,
      groupName: input.groupName,
      isRequired: input.isRequired,
      options: input.options,
    },
    'update',
    current.field_type
  )
  if ('error' in parsed) return { error: parsed.error ?? 'Dados inválidos.' }

  const updates: DefinitionUpdate = { ...parsed.value }
  if (input.sortOrder !== undefined && Number.isInteger(input.sortOrder)) updates.sort_order = input.sortOrder
  if (input.placeholder !== undefined) updates.placeholder = input.placeholder?.trim() || null
  if (Object.keys(updates).length === 0) return { error: null }

  if (updates.label && (await labelTaken(supabase, workspaceId, current.entity_type, updates.label, id))) {
    return { error: DUPLICATE_LABEL }
  }

  const { data, error } = await supabase
    .from('custom_field_definitions')
    .update(updates)
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .select('id')

  if (error) return { error: toUserMessage(error, 'Não foi possível salvar o campo.') }
  if (!data || data.length === 0) return { error: 'Campo não encontrado.' }
  revalidatePath('/settings/custom-fields')
  return { error: null }
}

export async function settingsDeleteCustomField(id: string): Promise<{ error: string | null }> {
  if (!isUuid(id)) return { error: NOT_FOUND_ERROR }
  const guard = await requireAdmin(ADMIN_ONLY_FIELDS)
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId } = guard.ctx

  // Desativa (os valores já preenchidos ficam guardados) e some das fichas.
  const { data, error } = await supabase
    .from('custom_field_definitions')
    .update({ is_active: false })
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .eq('is_active', true)
    .select('id')

  if (error) return { error: toUserMessage(error, 'Não foi possível remover o campo.') }
  if (!data || data.length === 0) return { error: 'Campo não encontrado.' }
  revalidatePath('/settings/custom-fields')
  return { error: null }
}
