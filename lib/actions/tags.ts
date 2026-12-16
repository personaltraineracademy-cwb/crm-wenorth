'use server'

import { revalidatePath } from 'next/cache'
import { requireAdmin, requireMember, type SessionContext } from '@/lib/auth/guards'
import { fetchByIds } from '@/lib/supabase/fetch-all'
import { NOT_FOUND_ERROR, toUserMessage } from '@/lib/utils/errors'
import type { Database } from '@/types/supabase'
import { escapeLike, isUuid } from '@/components/leads/lead-rules'
import { addDealHistoryEvent } from '@/lib/services/history-service'

type Tag = Database['public']['Tables']['tags']['Row']
export type { Tag }

const ADMIN_ONLY_TAGS = 'Apenas administradores podem criar, editar ou excluir etiquetas.'
const TAG_NAME_MAX = 40
const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i

export interface TagWithCount extends Tag {
  usageCount: number
}

export async function getTags(): Promise<TagWithCount[]> {
  const guard = await requireMember()
  if (!guard.ok) return []
  const { supabase, workspaceId } = guard.ctx

  const { data: tags } = await supabase
    .from('tags')
    .select('*')
    .eq('workspace_id', workspaceId)
    .order('name', { ascending: true })

  if (!tags || tags.length === 0) return []

  // Quantos negócios usam cada etiqueta (em lotes: sem estourar a URL nem o corte de 1.000).
  const { data: dealUsage } = await fetchByIds(tags.map((t) => t.id), (ids, from, to) =>
    supabase.from('deal_tags').select('tag_id, deal_id').in('tag_id', ids).order('tag_id').order('deal_id').range(from, to)
  )

  const countMap: Record<string, number> = {}
  for (const row of dealUsage) {
    countMap[row.tag_id] = (countMap[row.tag_id] ?? 0) + 1
  }

  return tags.map((t) => ({ ...t, usageCount: countMap[t.id] ?? 0 }))
}

function validateTag(name: string | undefined, color: string | undefined, mode: 'create' | 'update') {
  const out: { name?: string; color?: string } = {}
  if (mode === 'create' || name !== undefined) {
    const trimmed = (name ?? '').replace(/\s+/g, ' ').trim()
    if (!trimmed) return { error: 'Informe o nome da etiqueta.' }
    if (trimmed.length > TAG_NAME_MAX) return { error: `Nome da etiqueta: no máximo ${TAG_NAME_MAX} caracteres.` }
    out.name = trimmed
  }
  if (mode === 'create' || color !== undefined) {
    if (!color || !HEX_COLOR_RE.test(color)) return { error: 'Escolha uma cor válida.' }
    out.color = color.toLowerCase()
  }
  return { value: out }
}

const DUPLICATE_TAG = 'Já existe uma etiqueta com esse nome.'

async function nameTaken(
  supabase: SessionContext['supabase'],
  workspaceId: string,
  name: string,
  exceptId?: string
): Promise<boolean> {
  const { data } = await supabase
    .from('tags')
    .select('id, name')
    .eq('workspace_id', workspaceId)
    .ilike('name', escapeLike(name))
  const wanted = name.toLowerCase()
  return (data ?? []).some((t) => t.id !== exceptId && t.name.trim().toLowerCase() === wanted)
}

export async function createTag({ name, color }: { name: string; color: string }) {
  const parsed = validateTag(name, color, 'create')
  if ('error' in parsed) return { error: parsed.error }

  const guard = await requireAdmin(ADMIN_ONLY_TAGS)
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId } = guard.ctx

  const newName = parsed.value.name ?? ''
  if (await nameTaken(supabase, workspaceId, newName)) return { error: DUPLICATE_TAG }

  const { data, error } = await supabase
    .from('tags')
    .insert({ workspace_id: workspaceId, name: newName, color: parsed.value.color ?? '#a0a8a5' })
    .select()
    .single()

  if (error) {
    return { error: error.code === '23505' ? DUPLICATE_TAG : toUserMessage(error, 'Não foi possível criar a etiqueta.') }
  }
  revalidatePath('/settings/tags')
  return { error: null, data }
}

export async function updateTag(id: string, { name, color }: { name?: string; color?: string }) {
  if (!isUuid(id)) return { error: NOT_FOUND_ERROR }
  const parsed = validateTag(name, color, 'update')
  if ('error' in parsed) return { error: parsed.error }
  if (Object.keys(parsed.value).length === 0) return { error: 'Nada para salvar.' }

  const guard = await requireAdmin(ADMIN_ONLY_TAGS)
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId } = guard.ctx

  if (parsed.value.name && (await nameTaken(supabase, workspaceId, parsed.value.name, id))) {
    return { error: DUPLICATE_TAG }
  }

  const { data, error } = await supabase
    .from('tags')
    .update(parsed.value)
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .select('id')

  if (error) {
    return { error: error.code === '23505' ? DUPLICATE_TAG : toUserMessage(error, 'Não foi possível salvar a etiqueta.') }
  }
  if (!data || data.length === 0) return { error: 'Etiqueta não encontrada.' }
  revalidatePath('/settings/tags')
  revalidatePath('/pipeline')
  return { error: null }
}

export async function deleteTag(id: string) {
  if (!isUuid(id)) return { error: NOT_FOUND_ERROR }
  const guard = await requireAdmin(ADMIN_ONLY_TAGS)
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId } = guard.ctx

  const { data, error } = await supabase
    .from('tags')
    .delete()
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .select('id')

  if (error) return { error: toUserMessage(error, 'Não foi possível excluir a etiqueta.') }
  if (!data || data.length === 0) return { error: 'Etiqueta não encontrada.' }
  revalidatePath('/settings/tags')
  revalidatePath('/pipeline')
  return { error: null }
}

/**
 * Põe ou tira uma etiqueta de um negócio. Qualquer membro com acesso ao negócio
 * pode (o banco confere: RLS de deal_tags exige acesso ao negócio e etiqueta do
 * mesmo workspace). Registra no histórico do negócio.
 */
export async function setDealTag(dealId: string, tagId: string, applied: boolean): Promise<{ error?: string }> {
  if (!isUuid(dealId) || !isUuid(tagId)) return { error: NOT_FOUND_ERROR }
  const guard = await requireMember()
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId, userId } = guard.ctx

  const [{ data: deal }, { data: tag }] = await Promise.all([
    supabase.from('deals').select('id').eq('id', dealId).eq('workspace_id', workspaceId).maybeSingle(),
    supabase.from('tags').select('id, name').eq('id', tagId).eq('workspace_id', workspaceId).maybeSingle(),
  ])
  if (!deal) return { error: 'Negócio não encontrado ou você não tem acesso a ele.' }
  if (!tag) return { error: 'Etiqueta não encontrada.' }

  if (applied) {
    const { error } = await supabase
      .from('deal_tags')
      .upsert({ deal_id: dealId, tag_id: tagId, workspace_id: workspaceId }, { onConflict: 'deal_id,tag_id', ignoreDuplicates: true })
    if (error) return { error: toUserMessage(error, 'Não foi possível aplicar a etiqueta.') }
  } else {
    const { error } = await supabase
      .from('deal_tags')
      .delete()
      .eq('deal_id', dealId)
      .eq('tag_id', tagId)
      .eq('workspace_id', workspaceId)
    if (error) return { error: toUserMessage(error, 'Não foi possível remover a etiqueta.') }
  }

  await addDealHistoryEvent(
    dealId,
    workspaceId,
    'field_updated',
    applied ? `Etiqueta "${tag.name}" adicionada` : `Etiqueta "${tag.name}" removida`,
    userId,
    supabase
  )
  revalidatePath('/pipeline')
  return {}
}
