'use server'

import { randomBytes } from 'crypto'
import { z } from 'zod'
import { requireAdmin } from '@/lib/auth/guards'
import { toUserMessage } from '@/lib/utils/errors'
import { createServiceClient } from '@/lib/supabase/service'
import { ALL_WEBHOOK_EVENTS, type WebhookEvent } from '@/lib/webhooks/events'
import { validateWebhookUrl } from '@/lib/webhooks/url-safety'
import { AUTO_DISABLED_EVENT, sendTestEvent, type TestDeliveryResult } from '@/lib/webhooks/dispatcher'
import type { Database } from '@/types/supabase'

/**
 * Webhooks de saída: só administradores. A URL é conferida (https, sem rede
 * interna, DNS resolvido) no cadastro, na alteração e em cada envio.
 * O segredo de assinatura aparece só na criação.
 */

type WebhookRow = Database['public']['Tables']['webhook_subscriptions']['Row']

export type WebhookSubscriptionListItem = Omit<WebhookRow, 'secret'> & {
  /** Aviso quando o webhook foi desativado sozinho por falhas seguidas. */
  auto_disabled_reason?: string | null
}

const COLUMNS = 'id, workspace_id, name, url, events, is_active, last_triggered_at, last_status_code, created_at'

export async function listWebhookSubscriptions(): Promise<{
  data?: WebhookSubscriptionListItem[]
  error?: string
}> {
  const guard = await requireAdmin()
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId } = guard.ctx

  const { data, error } = await supabase
    .from('webhook_subscriptions')
    .select(COLUMNS)
    .eq('workspace_id', workspaceId)
    .order('created_at', { ascending: false })

  if (error) return { error: toUserMessage(error, 'Não foi possível carregar os webhooks.') }
  const rows = data ?? []

  // Para os inativos, procura o aviso de desativação automática (se o último registro for ele).
  const inactiveIds = rows.filter((w) => !w.is_active).map((w) => w.id)
  const reasons = new Map<string, string>()
  if (inactiveIds.length > 0) {
    // O log de entregas não tem política de leitura para usuários: lê com a
    // chave de serviço, só para os webhooks deste workspace (ids acima).
    const { data: logs } = await createServiceClient()
      .from('webhook_delivery_logs')
      .select('webhook_id, event_type, error_message, delivered_at')
      .in('webhook_id', inactiveIds)
      .order('delivered_at', { ascending: false })
      .limit(500)
    const seen = new Set<string>()
    for (const log of logs ?? []) {
      if (seen.has(log.webhook_id)) continue
      seen.add(log.webhook_id)
      if (log.event_type === AUTO_DISABLED_EVENT && log.error_message) reasons.set(log.webhook_id, log.error_message)
    }
  }

  return { data: rows.map((w) => ({ ...w, auto_disabled_reason: reasons.get(w.id) ?? null })) }
}

const EventsSchema = z
  .array(z.string())
  .min(1, 'Selecione pelo menos um evento.')
  .refine((list) => list.every((e) => (ALL_WEBHOOK_EVENTS as string[]).includes(e)), 'Há um evento desconhecido na lista.')
  .transform((list) => Array.from(new Set(list)) as WebhookEvent[])

const CreateSchema = z.object({
  name: z.string().trim().min(1, 'Informe o nome do webhook.').max(100, 'Nome com no máximo 100 caracteres.'),
  url: z.string().trim().min(1, 'Informe a URL do webhook.'),
  events: EventsSchema,
})

export async function createWebhookSubscription(input: {
  name: string
  url: string
  events: string[]
}): Promise<{ data?: WebhookSubscriptionListItem; rawSecret?: string; error?: string }> {
  const guard = await requireAdmin('Apenas administradores podem criar webhooks.')
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId } = guard.ctx

  const parsed = CreateSchema.safeParse(input)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Dados inválidos.' }

  const urlCheck = await validateWebhookUrl(parsed.data.url)
  if (!urlCheck.ok) return { error: urlCheck.error }

  const rawSecret = randomBytes(32).toString('hex')

  const { data, error } = await supabase
    .from('webhook_subscriptions')
    .insert({
      workspace_id: workspaceId,
      name: parsed.data.name,
      url: urlCheck.url.toString(),
      events: parsed.data.events,
      secret: rawSecret,
      is_active: true,
    })
    .select(COLUMNS)
    .single()

  if (error) return { error: toUserMessage(error, 'Não foi possível criar o webhook.') }
  return { data: { ...data, auto_disabled_reason: null }, rawSecret }
}

const UpdateSchema = z
  .object({
    name: z.string().trim().min(1, 'Informe o nome do webhook.').max(100).optional(),
    url: z.string().trim().min(1, 'Informe a URL do webhook.').optional(),
    events: EventsSchema.optional(),
    is_active: z.boolean().optional(),
  })
  .strict()

export async function updateWebhookSubscription(
  id: string,
  input: { name?: string; url?: string; events?: string[]; is_active?: boolean }
): Promise<{ data?: WebhookSubscriptionListItem; error?: string }> {
  const guard = await requireAdmin('Apenas administradores podem alterar webhooks.')
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId } = guard.ctx
  if (!z.string().uuid().safeParse(id).success) return { error: 'Webhook não encontrado.' }

  const parsed = UpdateSchema.safeParse(input)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Dados inválidos.' }

  type Update = Database['public']['Tables']['webhook_subscriptions']['Update']
  const update: Update = {}
  if (parsed.data.name !== undefined) update.name = parsed.data.name
  if (parsed.data.events !== undefined) update.events = parsed.data.events
  if (parsed.data.is_active !== undefined) update.is_active = parsed.data.is_active
  if (parsed.data.url !== undefined) {
    const urlCheck = await validateWebhookUrl(parsed.data.url)
    if (!urlCheck.ok) return { error: urlCheck.error }
    update.url = urlCheck.url.toString()
  }

  // Reativar: confere de novo a URL atual (pode ter sido cadastrada antes das travas).
  if (update.is_active === true && update.url === undefined) {
    const { data: current } = await supabase
      .from('webhook_subscriptions')
      .select('url')
      .eq('id', id)
      .eq('workspace_id', workspaceId)
      .maybeSingle()
    if (current) {
      const urlCheck = await validateWebhookUrl(current.url)
      if (!urlCheck.ok) return { error: `Não é possível ativar: ${urlCheck.error}` }
    }
  }

  if (Object.keys(update).length === 0) return { error: 'Nada para alterar.' }

  const { data, error } = await supabase
    .from('webhook_subscriptions')
    .update(update)
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .select(COLUMNS)
    .maybeSingle()

  if (error) return { error: toUserMessage(error, 'Não foi possível alterar o webhook.') }
  if (!data) return { error: 'Webhook não encontrado.' }
  return { data: { ...data, auto_disabled_reason: null } }
}

export async function deleteWebhookSubscription(id: string): Promise<{ error?: string }> {
  const guard = await requireAdmin('Apenas administradores podem excluir webhooks.')
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId } = guard.ctx
  if (!z.string().uuid().safeParse(id).success) return { error: 'Webhook não encontrado.' }

  const { data, error } = await supabase
    .from('webhook_subscriptions')
    .delete()
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .select('id')

  if (error) return { error: toUserMessage(error, 'Não foi possível excluir o webhook.') }
  if (!data || data.length === 0) return { error: 'Webhook não encontrado.' }
  return {}
}

/** "Testar webhook": envia um evento de teste com as mesmas regras dos envios reais. */
export async function testWebhookSubscription(id: string): Promise<{ data?: TestDeliveryResult; error?: string }> {
  const guard = await requireAdmin('Apenas administradores podem testar webhooks.')
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId } = guard.ctx
  if (!z.string().uuid().safeParse(id).success) return { error: 'Webhook não encontrado.' }

  const { data: sub, error } = await supabase
    .from('webhook_subscriptions')
    .select('id, url, secret')
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .maybeSingle()

  if (error) return { error: toUserMessage(error, 'Não foi possível testar o webhook.') }
  if (!sub) return { error: 'Webhook não encontrado.' }

  return { data: await sendTestEvent(sub) }
}

export interface WebhookDeliveryItem {
  id: string
  event_type: string
  response_status: number | null
  error_message: string | null
  attempt_count: number
  delivered_at: string
}

/** Últimas entregas de um webhook (registro mostrado na tela de Desenvolvedores). */
export async function listWebhookDeliveries(id: string): Promise<{ data?: WebhookDeliveryItem[]; error?: string }> {
  const guard = await requireAdmin('Apenas administradores podem ver as entregas de webhooks.')
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId } = guard.ctx
  if (!z.string().uuid().safeParse(id).success) return { error: 'Webhook não encontrado.' }

  const { data: sub } = await supabase
    .from('webhook_subscriptions')
    .select('id')
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .maybeSingle()
  if (!sub) return { error: 'Webhook não encontrado.' }

  // O log não tem política de leitura para usuários: lê com a chave de serviço,
  // só deste webhook (já conferido no workspace acima).
  const { data, error } = await createServiceClient()
    .from('webhook_delivery_logs')
    .select('id, event_type, response_status, error_message, attempt_count, delivered_at')
    .eq('webhook_id', sub.id)
    .order('delivered_at', { ascending: false })
    .limit(20)

  if (error) return { error: toUserMessage(error, 'Não foi possível carregar as entregas.') }
  return { data: data ?? [] }
}
