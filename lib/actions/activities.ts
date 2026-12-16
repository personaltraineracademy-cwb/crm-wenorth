'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireMember } from '@/lib/auth/guards'
import { fetchAllRows, fetchByIds } from '@/lib/supabase/fetch-all'
import { NOT_FOUND_ERROR, toUserMessage } from '@/lib/utils/errors'
import type { Database, DealActivity } from '@/types/supabase'
import { isUuid } from '@/components/leads/lead-rules'

export type DbActivityType = Database['public']['Enums']['activity_type']

export type ActivityRow = Database['public']['Tables']['activities']['Row'] & {
  author_profile: { full_name: string | null } | null
}

/** Atividade de um negócio do lead (tabela deal_activities), só para leitura na linha do tempo. */
export type LeadDealActivity = {
  id: string
  deal_id: string
  deal_title: string
  title: string
  activity_type: string
  notes: string | null
  /** Instante usado para ordenar e mostrar: concluída, agendada, prazo ou criação. */
  at: string
  completed_at: string | null
  assignee_name: string | null
  /** Linha completa, para abrir a mesma janela de edição da ficha do negócio. */
  row: DealActivity
}

export async function getActivities(leadId: string): Promise<ActivityRow[]> {
  if (!isUuid(leadId)) return []
  const guard = await requireMember()
  if (!guard.ok) return []
  const { supabase, workspaceId } = guard.ctx

  const { data: rows, error } = await fetchAllRows<Database['public']['Tables']['activities']['Row']>((from, to) =>
    supabase
      .from('activities')
      .select('*')
      .eq('lead_id', leadId)
      .eq('workspace_id', workspaceId)
      .order('occurred_at', { ascending: false })
      .order('id', { ascending: false })
      .range(from, to)
  )

  if (error) throw new Error(toUserMessage(error, 'Não foi possível carregar as atividades.'))
  if (rows.length === 0) return []

  const { data: profiles } = await fetchByIds(rows.map((r) => r.author_id), (ids, from, to) =>
    supabase.from('profiles').select('id, full_name').in('id', ids).order('id').range(from, to)
  )
  const profileMap = new Map(profiles.map((p) => [p.id, p.full_name]))

  return rows.map((row) => ({
    ...row,
    author_profile: { full_name: profileMap.get(row.author_id) ?? null },
  }))
}

/** Atividades dos negócios ligados ao lead (o que o usuário pode ver pelo RLS). */
export async function getLeadDealActivities(leadId: string): Promise<LeadDealActivity[]> {
  if (!isUuid(leadId)) return []
  const guard = await requireMember()
  if (!guard.ok) return []
  const { supabase, workspaceId } = guard.ctx

  const { data: deals, error: dealsError } = await fetchAllRows<{ id: string; title: string }>((from, to) =>
    supabase
      .from('deals')
      .select('id, title')
      .eq('lead_id', leadId)
      .eq('workspace_id', workspaceId)
      .order('id')
      .range(from, to)
  )
  if (dealsError || deals.length === 0) return []
  const dealTitles = new Map(deals.map((d) => [d.id, d.title]))

  const { data: rows, error } = await fetchByIds(deals.map((d) => d.id), (ids, from, to) =>
    supabase
      .from('deal_activities')
      .select('*')
      .in('deal_id', ids)
      .order('id')
      .range(from, to)
  )
  if (error) return []

  const { data: profiles } = await fetchByIds(
    rows.map((r) => r.assigned_to).filter((id): id is string => Boolean(id)),
    (ids, from, to) => supabase.from('profiles').select('id, full_name').in('id', ids).order('id').range(from, to)
  )
  const names = new Map(profiles.map((p) => [p.id, p.full_name]))

  return rows
    .map((row) => ({
      id: row.id,
      deal_id: row.deal_id,
      deal_title: dealTitles.get(row.deal_id) ?? 'Negócio',
      title: row.title,
      activity_type: row.activity_type,
      notes: row.notes,
      at: row.completed_at ?? row.scheduled_start_at ?? row.due_date ?? row.created_at,
      completed_at: row.completed_at,
      assignee_name: row.assigned_to ? names.get(row.assigned_to) ?? null : null,
      row,
    }))
    .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : a.id < b.id ? 1 : -1))
}

const ActivitySchema = z.object({
  type: z.enum(['call', 'email', 'meeting', 'note'], { message: 'Tipo de atividade inválido.' }),
  title: z.string().trim().min(1, 'Informe o título.').max(255, 'Título: no máximo 255 caracteres.'),
  description: z.string().trim().max(5_000, 'Descrição: no máximo 5.000 caracteres.').optional(),
  /** Instante ISO (a tela converte do fuso do workspace). Ausente = agora. */
  occurred_at: z.string().datetime({ offset: true, message: 'Data e hora inválidas.' }).optional(),
})

/** Folga para relógios diferentes entre o navegador e o servidor. */
const FUTURE_TOLERANCE_MS = 5 * 60 * 1000

type ActivityInput = { type: DbActivityType; title: string; description?: string; occurred_at?: string }

/** Valida os campos e a data (mesmas regras para criar e editar). */
function parseActivityInput(input: ActivityInput): { error: string } | { data: z.infer<typeof ActivitySchema> } {
  const parsed = ActivitySchema.safeParse(input)
  if (!parsed.success) return { error: parsed.error.issues[0].message }

  if (parsed.data.occurred_at) {
    const at = new Date(parsed.data.occurred_at).getTime()
    if (at > Date.now() + FUTURE_TOLERANCE_MS) {
      return { error: 'A data da atividade não pode estar no futuro. Para agendar, use as atividades do negócio.' }
    }
    if (at < Date.UTC(2000, 0, 1)) return { error: 'Data e hora inválidas.' }
  }
  return { data: parsed.data }
}

export async function createActivity(leadId: string, input: ActivityInput): Promise<{ error?: string }> {
  if (!isUuid(leadId)) return { error: NOT_FOUND_ERROR }
  const parsed = parseActivityInput(input)
  if ('error' in parsed) return { error: parsed.error }

  const guard = await requireMember()
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId, userId } = guard.ctx

  const { error } = await supabase.from('activities').insert({
    lead_id: leadId,
    workspace_id: workspaceId,
    author_id: userId,
    type: parsed.data.type,
    title: parsed.data.title,
    description: parsed.data.description || null,
    ...(parsed.data.occurred_at ? { occurred_at: new Date(parsed.data.occurred_at).toISOString() } : {}),
  })

  if (error) return { error: toUserMessage(error, 'Não foi possível registrar a atividade.') }

  revalidatePath(`/leads/${leadId}`)
  return {}
}

export async function updateActivity(
  leadId: string,
  activityId: string,
  input: ActivityInput
): Promise<{ error?: string }> {
  if (!isUuid(leadId) || !isUuid(activityId)) return { error: NOT_FOUND_ERROR }
  const parsed = parseActivityInput(input)
  if ('error' in parsed) return { error: parsed.error }

  const guard = await requireMember()
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId } = guard.ctx

  const { data, error } = await supabase
    .from('activities')
    .update({
      type: parsed.data.type,
      title: parsed.data.title,
      description: parsed.data.description || null,
      ...(parsed.data.occurred_at ? { occurred_at: new Date(parsed.data.occurred_at).toISOString() } : {}),
    })
    .eq('id', activityId)
    .eq('lead_id', leadId)
    .eq('workspace_id', workspaceId)
    .select('id')

  if (error) return { error: toUserMessage(error, 'Não foi possível salvar a atividade.') }
  if (!data || data.length === 0) return { error: NOT_FOUND_ERROR }

  revalidatePath(`/leads/${leadId}`)
  return {}
}

export async function deleteActivity(leadId: string, activityId: string): Promise<{ error?: string }> {
  if (!isUuid(leadId) || !isUuid(activityId)) return { error: NOT_FOUND_ERROR }

  const guard = await requireMember()
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId } = guard.ctx

  const { data, error } = await supabase
    .from('activities')
    .delete()
    .eq('id', activityId)
    .eq('lead_id', leadId)
    .eq('workspace_id', workspaceId)
    .select('id')

  if (error) return { error: toUserMessage(error, 'Não foi possível excluir a atividade.') }
  if (!data || data.length === 0) return { error: NOT_FOUND_ERROR }

  revalidatePath(`/leads/${leadId}`)
  return {}
}
