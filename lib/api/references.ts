import type { NextResponse } from 'next/server'
import { apiError } from './response'
import type { ServiceClient } from './http'

/**
 * Conferência de ids recebidos na API: todo id precisa ser do MESMO workspace
 * do token (a API usa a chave de serviço e ignora RLS). O banco também recusa
 * referência cruzada; conferir antes dá uma mensagem clara (422) e evita
 * gravações pela metade.
 */

export interface StageInfo {
  id: string
  name: string
  pipeline_id: string
  status_kind: string
}

export function unprocessable(message: string): NextResponse {
  return apiError('UNPROCESSABLE', message, 422)
}

export async function leadInWorkspace(sb: ServiceClient, workspaceId: string, id: string): Promise<boolean> {
  const { data } = await sb.from('leads').select('id').eq('id', id).eq('workspace_id', workspaceId).maybeSingle()
  return !!data
}

export async function companyInWorkspace(sb: ServiceClient, workspaceId: string, id: string): Promise<boolean> {
  const { data } = await sb.from('companies').select('id').eq('id', id).eq('workspace_id', workspaceId).maybeSingle()
  return !!data
}

export async function pipelineInWorkspace(sb: ServiceClient, workspaceId: string, id: string): Promise<boolean> {
  const { data } = await sb.from('pipelines').select('id').eq('id', id).eq('workspace_id', workspaceId).maybeSingle()
  return !!data
}

export async function dealInWorkspace(sb: ServiceClient, workspaceId: string, id: string): Promise<boolean> {
  const { data } = await sb.from('deals').select('id').eq('id', id).eq('workspace_id', workspaceId).maybeSingle()
  return !!data
}

export async function isWorkspaceMember(sb: ServiceClient, workspaceId: string, userId: string): Promise<boolean> {
  const { data } = await sb
    .from('workspace_members')
    .select('user_id')
    .eq('workspace_id', workspaceId)
    .eq('user_id', userId)
    .maybeSingle()
  return !!data
}

/** Etapa, desde que o funil dela seja do workspace. */
export async function getStageInWorkspace(sb: ServiceClient, workspaceId: string, stageId: string): Promise<StageInfo | null> {
  const { data: stage } = await sb
    .from('pipeline_stages')
    .select('id, name, pipeline_id, status_kind')
    .eq('id', stageId)
    .maybeSingle()
  if (!stage) return null
  const ok = await pipelineInWorkspace(sb, workspaceId, stage.pipeline_id)
  return ok ? stage : null
}

/** Dono do workspace: responsável padrão quando nenhum é informado (ou o informado saiu). */
export async function getWorkspaceOwnerId(sb: ServiceClient, workspaceId: string): Promise<string | null> {
  const { data } = await sb.from('workspaces').select('owner_id').eq('id', workspaceId).maybeSingle()
  return data?.owner_id ?? null
}

/** Primeira etapa aberta do funil (por ordem). */
export async function getFirstOpenStage(sb: ServiceClient, pipelineId: string): Promise<StageInfo | null> {
  const { data } = await sb
    .from('pipeline_stages')
    .select('id, name, pipeline_id, status_kind')
    .eq('pipeline_id', pipelineId)
    .eq('status_kind', 'open')
    .order('order_index', { ascending: true })
    .order('id', { ascending: true })
    .limit(1)
    .maybeSingle()
  return data ?? null
}

/**
 * Confere de uma vez os vínculos de um contato ou negócio.
 * Devolve uma resposta 422 com a primeira falha, ou null se tudo for do workspace.
 */
export async function checkLinks(
  sb: ServiceClient,
  workspaceId: string,
  links: { leadId?: string | null; companyId?: string | null; ownerId?: string | null }
): Promise<NextResponse | null> {
  const [leadOk, companyOk, ownerOk] = await Promise.all([
    links.leadId ? leadInWorkspace(sb, workspaceId, links.leadId) : Promise.resolve(true),
    links.companyId ? companyInWorkspace(sb, workspaceId, links.companyId) : Promise.resolve(true),
    links.ownerId ? isWorkspaceMember(sb, workspaceId, links.ownerId) : Promise.resolve(true),
  ])
  if (!leadOk) return unprocessable('contact_id não corresponde a um contato deste workspace.')
  if (!companyOk) return unprocessable('company_id não corresponde a uma empresa deste workspace.')
  if (!ownerOk) return unprocessable('owner_id não corresponde a um membro deste workspace.')
  return null
}
