'use server'

import { randomBytes } from 'crypto'
import { z } from 'zod'
import { requireAdmin } from '@/lib/auth/guards'
import { toUserMessage } from '@/lib/utils/errors'
import { createServiceClient } from '@/lib/supabase/service'
import { isValidFieldMapTarget } from '@/lib/services/form-payload'
import { loadWebhookConfig, processFormSubmission } from '@/lib/services/inbound-form-service'
import type { Database } from '@/types/supabase'

/**
 * Webhooks de entrada: só administradores. Funil, etapa e responsável padrão
 * precisam ser do workspace (e a etapa, do funil escolhido). A chave é gerada
 * aqui (144 bits) e nunca vem do navegador.
 */

type InboundWebhookRow = Database['public']['Tables']['inbound_webhooks']['Row']

export type InboundWebhookListItem = Omit<InboundWebhookRow, 'field_map'> & {
  field_map: Record<string, string>
}

function generateWebhookKey(): string {
  return randomBytes(18).toString('base64url')
}

function toFieldMap(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(value)) {
    if (typeof v === 'string') out[k] = v
  }
  return out
}

function toListItem(row: InboundWebhookRow): InboundWebhookListItem {
  return { ...row, field_map: toFieldMap(row.field_map) }
}

export async function listInboundWebhooks(): Promise<{
  data?: InboundWebhookListItem[]
  error?: string
}> {
  const guard = await requireAdmin()
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId } = guard.ctx

  const { data, error } = await supabase
    .from('inbound_webhooks')
    .select('*')
    .eq('workspace_id', workspaceId)
    .order('created_at', { ascending: false })

  if (error) return { error: toUserMessage(error, 'Não foi possível carregar os webhooks de entrada.') }
  return { data: (data ?? []).map(toListItem) }
}

const optionalId = z.string().uuid('Item inválido.').nullable().optional()

const FieldMapSchema = z
  .record(
    z.string().trim().min(1, 'Informe o nome do campo do formulário.').max(200, 'Nome do campo com no máximo 200 caracteres.'),
    z.string().refine(isValidFieldMapTarget, 'Escolha um campo do CRM válido.')
  )
  .refine((map) => Object.keys(map).length <= 50, 'Mapeamento com campos demais (máximo 50).')

const TagsSchema = z
  .array(z.string().trim().min(1).max(50, 'Cada etiqueta pode ter até 50 caracteres.'))
  .max(20, 'No máximo 20 etiquetas padrão.')

const BaseSchema = z.object({
  name: z.string().trim().min(1, 'Informe o nome do webhook.').max(100, 'Nome com no máximo 100 caracteres.'),
  pipeline_id: optionalId,
  default_stage_id: optionalId,
  default_owner_id: optionalId,
  default_tags: TagsSchema.optional(),
  default_product: z.string().trim().max(200).nullable().optional(),
  field_map: FieldMapSchema.optional(),
})

const CreateSchema = BaseSchema.extend({
  pipeline_id: z.string().uuid('Selecione um funil.'),
}).strict()

const UpdateSchema = BaseSchema.partial().extend({ is_active: z.boolean().optional() }).strict()

type Supabase = Extract<Awaited<ReturnType<typeof requireAdmin>>, { ok: true }>['ctx']['supabase']

/** Confere funil, etapa (do mesmo funil) e responsável no workspace. */
async function checkDefaults(
  supabase: Supabase,
  workspaceId: string,
  values: { pipeline_id: string | null; default_stage_id: string | null; default_owner_id: string | null }
): Promise<string | null> {
  if (values.pipeline_id) {
    const { data } = await supabase
      .from('pipelines')
      .select('id')
      .eq('id', values.pipeline_id)
      .eq('workspace_id', workspaceId)
      .maybeSingle()
    if (!data) return 'Funil não encontrado neste workspace.'
  }
  if (values.default_stage_id) {
    if (!values.pipeline_id) return 'Escolha o funil antes da etapa padrão.'
    const { data } = await supabase
      .from('pipeline_stages')
      .select('id')
      .eq('id', values.default_stage_id)
      .eq('pipeline_id', values.pipeline_id)
      .maybeSingle()
    if (!data) return 'A etapa padrão precisa ser do funil escolhido.'
  }
  if (values.default_owner_id) {
    const { data } = await supabase
      .from('workspace_members')
      .select('user_id')
      .eq('workspace_id', workspaceId)
      .eq('user_id', values.default_owner_id)
      .maybeSingle()
    if (!data) return 'O responsável padrão precisa ser membro do workspace.'
  }
  return null
}

/** Campos personalizados do mapeamento precisam ser ativos e deste workspace. */
async function checkCustomTargets(supabase: Supabase, workspaceId: string, map: Record<string, string>): Promise<string | null> {
  const ids = Array.from(new Set(Object.values(map).filter((t) => t.startsWith('custom:')).map((t) => t.slice(7).toLowerCase())))
  if (ids.length === 0) return null
  const { data } = await supabase
    .from('custom_field_definitions')
    .select('id')
    .eq('workspace_id', workspaceId)
    .eq('is_active', true)
    .in('id', ids)
  return (data ?? []).length === ids.length ? null : 'Um dos campos personalizados escolhidos não existe mais neste workspace.'
}

function cleanTags(tags: string[] | undefined): string[] | undefined {
  if (!tags) return undefined
  const seen = new Set<string>()
  return tags.filter((t) => {
    const key = t.toLocaleLowerCase('pt-BR')
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export async function createInboundWebhook(input: {
  name: string
  pipeline_id?: string | null
  default_stage_id?: string | null
  default_owner_id?: string | null
  default_tags?: string[]
  default_product?: string | null
  field_map?: Record<string, string>
}): Promise<{ data?: InboundWebhookListItem; error?: string }> {
  const guard = await requireAdmin('Apenas administradores podem criar webhooks de entrada.')
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId } = guard.ctx

  const parsed = CreateSchema.safeParse(input)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Dados inválidos.' }
  const v = parsed.data

  const problem = await checkDefaults(supabase, workspaceId, {
    pipeline_id: v.pipeline_id,
    default_stage_id: v.default_stage_id ?? null,
    default_owner_id: v.default_owner_id ?? null,
  })
  if (problem) return { error: problem }

  const { data, error } = await supabase
    .from('inbound_webhooks')
    .insert({
      workspace_id: workspaceId,
      name: v.name,
      webhook_key: generateWebhookKey(),
      pipeline_id: v.pipeline_id,
      default_stage_id: v.default_stage_id ?? null,
      default_owner_id: v.default_owner_id ?? null,
      default_tags: cleanTags(v.default_tags) ?? [],
      default_product: v.default_product || null,
      field_map: v.field_map ?? {},
      is_active: true,
    })
    .select()
    .single()

  if (error) return { error: toUserMessage(error, 'Não foi possível criar o webhook de entrada.') }
  return { data: toListItem(data) }
}

export async function updateInboundWebhook(
  id: string,
  input: {
    name?: string
    pipeline_id?: string | null
    default_stage_id?: string | null
    default_owner_id?: string | null
    default_tags?: string[]
    default_product?: string | null
    field_map?: Record<string, string>
    is_active?: boolean
  }
): Promise<{ data?: InboundWebhookListItem; error?: string }> {
  const guard = await requireAdmin('Apenas administradores podem alterar webhooks de entrada.')
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId } = guard.ctx
  if (!z.string().uuid().safeParse(id).success) return { error: 'Webhook não encontrado.' }

  const parsed = UpdateSchema.safeParse(input)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Dados inválidos.' }
  const v = parsed.data

  const { data: current } = await supabase
    .from('inbound_webhooks')
    .select('pipeline_id, default_stage_id, default_owner_id')
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .maybeSingle()
  if (!current) return { error: 'Webhook não encontrado.' }

  // Campo a campo (lista branca): chave, workspace e afins nunca vêm do navegador.
  type Update = Database['public']['Tables']['inbound_webhooks']['Update']
  const update: Update = {}
  if (v.name !== undefined) update.name = v.name
  if (v.pipeline_id !== undefined) update.pipeline_id = v.pipeline_id
  if (v.default_stage_id !== undefined) update.default_stage_id = v.default_stage_id
  if (v.default_owner_id !== undefined) update.default_owner_id = v.default_owner_id
  if (v.default_tags !== undefined) update.default_tags = cleanTags(v.default_tags) ?? []
  if (v.default_product !== undefined) update.default_product = v.default_product || null
  if (v.field_map !== undefined) {
    const customProblem = await checkCustomTargets(supabase, workspaceId, v.field_map)
    if (customProblem) return { error: customProblem }
    update.field_map = v.field_map
  }
  if (v.is_active !== undefined) update.is_active = v.is_active

  // Trocou o funil sem informar a etapa: a etapa antiga (do outro funil) sai.
  if (v.pipeline_id !== undefined && v.pipeline_id !== current.pipeline_id && v.default_stage_id === undefined) {
    update.default_stage_id = null
  }

  if (Object.keys(update).length === 0) return { error: 'Nada para alterar.' }

  const problem = await checkDefaults(supabase, workspaceId, {
    pipeline_id: update.pipeline_id !== undefined ? update.pipeline_id : current.pipeline_id,
    default_stage_id: update.default_stage_id !== undefined ? update.default_stage_id : current.default_stage_id,
    default_owner_id: update.default_owner_id !== undefined ? update.default_owner_id : current.default_owner_id,
  })
  if (problem) return { error: problem }

  const { data, error } = await supabase
    .from('inbound_webhooks')
    .update(update)
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .select()
    .maybeSingle()

  if (error) return { error: toUserMessage(error, 'Não foi possível alterar o webhook de entrada.') }
  if (!data) return { error: 'Webhook não encontrado.' }
  return { data: toListItem(data) }
}

export async function deleteInboundWebhook(id: string): Promise<{ error?: string }> {
  const guard = await requireAdmin('Apenas administradores podem excluir webhooks de entrada.')
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId } = guard.ctx
  if (!z.string().uuid().safeParse(id).success) return { error: 'Webhook não encontrado.' }

  const { data, error } = await supabase
    .from('inbound_webhooks')
    .delete()
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .select('id')

  if (error) return { error: toUserMessage(error, 'Não foi possível excluir o webhook de entrada.') }
  if (!data || data.length === 0) return { error: 'Webhook não encontrado.' }
  return {}
}

export async function regenerateInboundWebhookKey(id: string): Promise<{
  data?: { webhook_key: string }
  error?: string
}> {
  const guard = await requireAdmin('Apenas administradores podem gerar uma nova chave.')
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId } = guard.ctx
  if (!z.string().uuid().safeParse(id).success) return { error: 'Webhook não encontrado.' }

  const { data, error } = await supabase
    .from('inbound_webhooks')
    .update({ webhook_key: generateWebhookKey() })
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .select('webhook_key')
    .maybeSingle()

  if (error) return { error: toUserMessage(error, 'Não foi possível gerar uma nova chave.') }
  if (!data) return { error: 'Webhook não encontrado.' }
  return { data: { webhook_key: data.webhook_key } }
}

// ─── Envios recebidos ─────────────────────────────────────────────────────────

export interface InboundSubmissionItem {
  id: string
  received_at: string
  status: string
  content_type: string | null
  answers: Array<{ key: string; label: string; value: string }>
  utm: Record<string, string>
  contact_id: string | null
  contact_name: string | null
  deal_id: string | null
  error_message: string | null
}

function toAnswers(value: unknown): InboundSubmissionItem['answers'] {
  if (!Array.isArray(value)) return []
  const out: InboundSubmissionItem['answers'] = []
  for (const item of value) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const { key, label, value: v } = item as Record<string, unknown>
    if (typeof key === 'string' && typeof v === 'string') out.push({ key, label: typeof label === 'string' ? label : key, value: v })
  }
  return out
}

function toStringMap(value: unknown): Record<string, string> {
  const out: Record<string, string> = {}
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const [k, v] of Object.entries(value)) if (typeof v === 'string') out[k] = v
  }
  return out
}

/** Últimos 50 envios do webhook, mais os nomes de campo vistos (sugestões do mapeamento). */
export async function listInboundSubmissions(webhookId: string): Promise<{
  data?: { submissions: InboundSubmissionItem[]; seenKeys: string[] }
  error?: string
}> {
  const guard = await requireAdmin()
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId } = guard.ctx
  if (!z.string().uuid().safeParse(webhookId).success) return { error: 'Webhook não encontrado.' }

  const { data, error } = await supabase
    .from('inbound_webhook_submissions')
    .select('id, received_at, status, content_type, answers, utm, contact_id, deal_id, error_message')
    .eq('workspace_id', workspaceId)
    .eq('webhook_id', webhookId)
    .order('received_at', { ascending: false })
    .limit(50)
  if (error) return { error: toUserMessage(error, 'Não foi possível carregar os envios.') }

  const contactIds = Array.from(new Set((data ?? []).map((r) => r.contact_id).filter((id): id is string => !!id)))
  const names = new Map<string, string>()
  if (contactIds.length > 0) {
    const { data: leads } = await supabase.from('leads').select('id, name').eq('workspace_id', workspaceId).in('id', contactIds)
    for (const l of leads ?? []) names.set(l.id, l.name)
  }

  const submissions: InboundSubmissionItem[] = (data ?? []).map((r) => ({
    id: r.id,
    received_at: r.received_at,
    status: r.status,
    content_type: r.content_type,
    answers: toAnswers(r.answers),
    utm: toStringMap(r.utm),
    contact_id: r.contact_id,
    contact_name: r.contact_id ? names.get(r.contact_id) ?? null : null,
    deal_id: r.deal_id,
    error_message: r.error_message,
  }))
  const seen = new Set<string>()
  for (const s of submissions) for (const a of s.answers) seen.add(a.label || a.key)
  return { data: { submissions, seenKeys: Array.from(seen).slice(0, 100) } }
}

export interface FieldMapCustomOption {
  id: string
  label: string
  entity_type: string
}

/** Campos personalizados ativos do workspace, para escolher no mapeamento. */
export async function listFieldMapCustomFields(): Promise<{ data?: FieldMapCustomOption[]; error?: string }> {
  const guard = await requireAdmin()
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId } = guard.ctx
  const { data, error } = await supabase
    .from('custom_field_definitions')
    .select('id, label, entity_type')
    .eq('workspace_id', workspaceId)
    .eq('is_active', true)
    .order('entity_type', { ascending: true })
    .order('sort_order', { ascending: true })
  if (error) return { error: toUserMessage(error, 'Não foi possível carregar os campos personalizados.') }
  return { data: data ?? [] }
}

export interface TestSubmissionResult {
  status: string
  http_status: number
  contact_id: string | null
  deal_id: string | null
  message: string
}

/** Envia um formulário de exemplo ao próprio webhook (feito no servidor, como um envio real). */
export async function sendTestSubmission(webhookId: string): Promise<{ data?: TestSubmissionResult; error?: string }> {
  const guard = await requireAdmin('Apenas administradores podem enviar testes.')
  if (!guard.ok) return { error: guard.error }
  const { workspaceId } = guard.ctx
  if (!z.string().uuid().safeParse(webhookId).success) return { error: 'Webhook não encontrado.' }

  const service = createServiceClient()
  const config = await loadWebhookConfig(service, webhookId, workspaceId)
  if (!config) return { error: 'Webhook não encontrado.' }

  const outcome = await processFormSubmission({
    supabase: service,
    config,
    contentType: 'application/json (teste do painel)',
    payload: {
      nome: 'Contato de teste',
      email: 'teste-formulario@exemplo.com',
      telefone: '(11) 99999-0000',
      empresa: 'Empresa de teste',
      mensagem: 'Este é um envio de teste feito pelo painel.',
      utm_source: 'teste',
    },
    query: {},
  })

  const messages: Record<string, string> = {
    lead_criado: 'Lead criado com sucesso.',
    lead_existente: 'O contato de teste já existia; o envio foi guardado e o negócio foi mantido.',
    sem_contato: 'O envio foi guardado, mas não tinha nome, e-mail nem telefone.',
    limite_do_plano: 'O limite de leads do plano foi atingido. O envio foi guardado, mas o lead não foi criado.',
    erro: 'O envio foi guardado, mas não foi possível criar o lead.',
  }
  return {
    data: {
      status: outcome.status,
      http_status: outcome.httpStatus,
      contact_id: outcome.contactId,
      deal_id: outcome.dealId,
      message: outcome.error ? outcome.error.message : messages[outcome.status] ?? 'Envio processado.',
    },
  }
}
