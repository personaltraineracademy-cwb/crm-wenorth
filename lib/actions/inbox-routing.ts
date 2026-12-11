'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireAdmin } from '@/lib/auth/guards'
import { toUserMessage } from '@/lib/utils/errors'

const ADMIN_ONLY_ROUTING = 'Apenas administradores podem mudar o destino das novas conversas.'

export type InboxRoutingSettings = {
  /** Desligado: a conversa chega na caixa de entrada sem criar lead nem negócio. */
  autoLeadEnabled: boolean
  /** null = funil padrão do workspace (o mais antigo). */
  pipelineId: string | null
  /** null = primeira etapa aberta do funil. */
  stageId: string | null
  /** null = quem conectou o canal. */
  ownerId: string | null
}

export type InboxRoutingPipeline = {
  id: string
  name: string
  /** Só etapas abertas: conversa nova nunca entra em "ganho" ou "perdido". */
  stages: { id: string; name: string }[]
  /** Membros (não administradores) que participam deste funil. */
  memberIds: string[]
}

export type InboxRoutingPerson = { id: string; name: string; isAdmin: boolean }

export type InboxRoutingOptions = {
  settings: InboxRoutingSettings
  /** O primeiro da lista é o funil padrão do workspace. */
  pipelines: InboxRoutingPipeline[]
  people: InboxRoutingPerson[]
}

const DEFAULT_SETTINGS: InboxRoutingSettings = { autoLeadEnabled: true, pipelineId: null, stageId: null, ownerId: null }

/** Configuração de "Novas conversas" e as opções para a tela de canais. Só administradores. */
export async function getInboxRoutingOptions(): Promise<{ data: InboxRoutingOptions | null; error: string | null }> {
  const guard = await requireAdmin(ADMIN_ONLY_ROUTING)
  if (!guard.ok) return { data: null, error: guard.error }
  const { supabase, workspaceId } = guard.ctx

  const [settingsRes, pipelinesRes, membersRes] = await Promise.all([
    supabase
      .from('workspace_inbox_settings')
      .select('auto_lead_enabled, pipeline_id, stage_id, owner_id')
      .eq('workspace_id', workspaceId)
      .maybeSingle(),
    supabase
      .from('pipelines')
      .select('id, name')
      .eq('workspace_id', workspaceId)
      .order('created_at', { ascending: true })
      .order('id'),
    supabase
      .from('workspace_members')
      .select('user_id, role')
      .eq('workspace_id', workspaceId)
      .order('joined_at', { ascending: true }),
  ])

  const failure = settingsRes.error ?? pipelinesRes.error ?? membersRes.error
  if (failure) {
    console.error('[getInboxRoutingOptions]', failure.code)
    return { data: null, error: 'Não foi possível carregar o destino das novas conversas.' }
  }

  const pipelineRows = pipelinesRes.data ?? []
  const memberRows = membersRes.data ?? []
  const pipelineIds = pipelineRows.map((pipeline) => pipeline.id)
  const userIds = memberRows.map((member) => member.user_id)

  const [stagesRes, pipelineMembersRes, profilesRes] = await Promise.all([
    pipelineIds.length > 0
      ? supabase
          .from('pipeline_stages')
          .select('id, name, pipeline_id, status_kind, order_index')
          .in('pipeline_id', pipelineIds)
          .eq('status_kind', 'open')
          .order('order_index', { ascending: true })
      : Promise.resolve({ data: [], error: null }),
    pipelineIds.length > 0
      ? supabase.from('pipeline_members').select('pipeline_id, user_id').in('pipeline_id', pipelineIds)
      : Promise.resolve({ data: [], error: null }),
    userIds.length > 0
      ? supabase.from('profiles').select('id, full_name').in('id', userIds)
      : Promise.resolve({ data: [], error: null }),
  ])

  const secondFailure = stagesRes.error ?? pipelineMembersRes.error ?? profilesRes.error
  if (secondFailure) {
    console.error('[getInboxRoutingOptions] detalhes:', secondFailure.code)
    return { data: null, error: 'Não foi possível carregar o destino das novas conversas.' }
  }

  const nameOf = new Map((profilesRes.data ?? []).map((profile) => [profile.id, profile.full_name?.trim() || null]))

  const settings: InboxRoutingSettings = settingsRes.data
    ? {
        autoLeadEnabled: settingsRes.data.auto_lead_enabled,
        pipelineId: settingsRes.data.pipeline_id,
        stageId: settingsRes.data.stage_id,
        ownerId: settingsRes.data.owner_id,
      }
    : DEFAULT_SETTINGS

  return {
    data: {
      settings,
      pipelines: pipelineRows.map((pipeline) => ({
        id: pipeline.id,
        name: pipeline.name,
        stages: (stagesRes.data ?? [])
          .filter((stage) => stage.pipeline_id === pipeline.id)
          .map((stage) => ({ id: stage.id, name: stage.name })),
        memberIds: (pipelineMembersRes.data ?? [])
          .filter((member) => member.pipeline_id === pipeline.id)
          .map((member) => member.user_id),
      })),
      people: memberRows.map((member) => ({
        id: member.user_id,
        name: nameOf.get(member.user_id) ?? 'Sem nome',
        isAdmin: member.role === 'admin',
      })),
    },
    error: null,
  }
}

const RoutingSchema = z.object({
  autoLeadEnabled: z.boolean(),
  pipelineId: z.guid().nullable(),
  stageId: z.guid().nullable(),
  ownerId: z.guid().nullable(),
})

/**
 * Grava para onde vai o lead de cada conversa nova. O banco confere de novo se
 * o funil é do workspace, se a etapa é aberta e do funil, e se o responsável
 * enxerga o funil (as mensagens de erro já vêm prontas de lá).
 */
export async function saveInboxRouting(input: InboxRoutingSettings): Promise<{ error: string | null }> {
  const guard = await requireAdmin(ADMIN_ONLY_ROUTING)
  if (!guard.ok) return { error: guard.error }

  const parsed = RoutingSchema.safeParse(input)
  if (!parsed.success) return { error: 'Revise as opções escolhidas e tente de novo.' }
  const { autoLeadEnabled, pipelineId, stageId, ownerId } = parsed.data

  // Etapa só faz sentido junto com o funil dela.
  if (stageId && !pipelineId) return { error: 'Escolha o funil antes de escolher a etapa.' }

  const { supabase, workspaceId, userId } = guard.ctx
  const { error } = await supabase.from('workspace_inbox_settings').upsert(
    {
      workspace_id: workspaceId,
      auto_lead_enabled: autoLeadEnabled,
      pipeline_id: pipelineId,
      stage_id: stageId,
      owner_id: ownerId,
      updated_by: userId,
    },
    { onConflict: 'workspace_id' }
  )

  if (error) {
    // 23514 = regra do banco para esta tela; a mensagem já está em português.
    if (error.code === '23514' && error.message) return { error: error.message }
    // 23503 = o funil, a etapa ou a pessoa foi apagado enquanto a tela estava aberta.
    if (error.code === '23503') return { error: 'O funil, a etapa ou a pessoa escolhida não existe mais. Atualize a página.' }
    console.error('[saveInboxRouting]', error.code)
    return { error: toUserMessage(error, 'Não foi possível salvar. Tente de novo.') }
  }

  revalidatePath('/settings/channels')
  return { error: null }
}
