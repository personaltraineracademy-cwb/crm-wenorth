import { randomUUID } from 'crypto'
import { createServiceClient } from '@/lib/supabase/service'
import type { Json } from '@/types/supabase'
import type { WebhookEvent } from './events'
import { deliverOnce, type DeliveryResult } from './delivery'
import { validateWebhookUrl } from './url-safety'
import { runInBackground } from '@/lib/utils/background'
import { notifyAdmins } from '@/lib/notifications/team'

/**
 * Envio dos webhooks de saída.
 *
 * - dispatchEvent não segura a ação do usuário: ela só busca as inscrições e
 *   agenda os envios, que rodam em segundo plano no servidor Node.
 * - Cada entrega tenta até 3 vezes (agora, +5 s, +30 s) com tempo limite de 10 s.
 *   Só conta como entregue a resposta 2xx.
 * - Cada entrega grava uma linha em webhook_delivery_logs (status, erro, tentativas).
 * - Depois de 10 entregas seguidas com falha, o webhook é desativado e o motivo
 *   fica registrado no log (a tela de Desenvolvedores mostra o aviso).
 *
 * Observação: os envios rodam no processo do servidor (next start). Em
 * plataforma serverless o processo pode ser encerrado antes das novas tentativas.
 */

const RETRY_DELAYS_MS = [0, 5_000, 30_000]
export const AUTO_DISABLE_AFTER_FAILURES = 10
export const AUTO_DISABLED_EVENT = 'webhook.auto_disabled'

interface Subscription {
  id: string
  url: string
  secret: string
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function buildBody(deliveryId: string, event: string, payload: Record<string, unknown>): string {
  return JSON.stringify({ id: deliveryId, event, created_at: new Date().toISOString(), data: payload })
}

/** Grava o resultado da entrega e atualiza "último disparo" do webhook. */
async function recordDelivery(
  sub: Subscription,
  event: string,
  payload: Json,
  result: DeliveryResult,
  attempts: number
): Promise<void> {
  const supabase = createServiceClient()
  const now = new Date().toISOString()

  const [logRes, subRes] = await Promise.all([
    supabase.from('webhook_delivery_logs').insert({
      webhook_id: sub.id,
      event_type: event,
      payload,
      response_status: result.status,
      error_message: result.ok ? null : result.error ?? 'Falha na entrega.',
      attempt_count: attempts,
      delivered_at: now,
    }),
    supabase
      .from('webhook_subscriptions')
      .update({ last_triggered_at: now, last_status_code: result.status })
      .eq('id', sub.id),
  ])
  if (logRes.error) console.error('[webhooks] falha ao gravar log de entrega:', logRes.error.message)
  if (subRes.error) console.error('[webhooks] falha ao atualizar webhook:', subRes.error.message)
}

/**
 * Desativa o webhook se as últimas N entregas falharam todas. A contagem
 * recomeça depois de uma desativação automática: quem corrigiu o destino e
 * reativou não perde o webhook de novo na primeira falha.
 */
async function disableIfFailingRepeatedly(sub: Subscription): Promise<void> {
  const supabase = createServiceClient()
  const { data: recent, error } = await supabase
    .from('webhook_delivery_logs')
    .select('error_message, event_type')
    .eq('webhook_id', sub.id)
    .order('delivered_at', { ascending: false })
    .limit(AUTO_DISABLE_AFTER_FAILURES)

  if (error || !recent) return
  let failuresInARow = 0
  for (const row of recent) {
    if (row.event_type === AUTO_DISABLED_EVENT || !row.error_message) break
    failuresInARow++
  }
  if (failuresInARow < AUTO_DISABLE_AFTER_FAILURES) return

  const { data: disabled } = await supabase
    .from('webhook_subscriptions')
    .update({ is_active: false })
    .eq('id', sub.id)
    .eq('is_active', true)
    .select('id')

  if (disabled && disabled.length > 0) {
    await supabase.from('webhook_delivery_logs').insert({
      webhook_id: sub.id,
      event_type: AUTO_DISABLED_EVENT,
      payload: {},
      response_status: null,
      error_message: `Desativado automaticamente após ${AUTO_DISABLE_AFTER_FAILURES} entregas seguidas com falha. Corrija o destino e ative de novo.`,
      attempt_count: 0,
    })
    // Sem aviso, o dono só descobria olhando Configurações → Desenvolvedores.
    const { data: hook } = await supabase.from('webhook_subscriptions').select('workspace_id, url').eq('id', sub.id).maybeSingle()
    if (hook) {
      await notifyAdmins(supabase, hook.workspace_id, {
        eventType: 'webhook_disabled',
        title: 'Webhook de saída desativado',
        body: `As últimas ${AUTO_DISABLE_AFTER_FAILURES} entregas para ${hook.url} falharam. Os eventos não estão sendo enviados: corrija o destino e ative de novo em Configurações → Desenvolvedores.`,
      })
    }
  }
}

/** Entrega com novas tentativas. Confere a URL (e o DNS) antes de cada tentativa. */
async function deliverWithRetries(sub: Subscription, event: WebhookEvent, payload: Record<string, unknown>): Promise<void> {
  const deliveryId = randomUUID()
  const body = buildBody(deliveryId, event, payload)
  let result: DeliveryResult = { status: null, ok: false, error: 'Falha na entrega.', durationMs: 0 }
  let attempts = 0

  for (const delay of RETRY_DELAYS_MS) {
    if (delay > 0) await sleep(delay)
    attempts++

    const check = await validateWebhookUrl(sub.url)
    if (!check.ok) {
      result = { status: null, ok: false, error: check.error, durationMs: 0 }
      break // URL proibida não melhora tentando de novo
    }

    result = await deliverOnce({ url: sub.url, secret: sub.secret, body, event, deliveryId })
    if (result.ok) break
    // 4xx (exceto 408 e 429) é recusa do destino: não adianta repetir.
    if (result.status !== null && result.status >= 400 && result.status < 500 && result.status !== 408 && result.status !== 429) break
  }

  await recordDelivery(sub, event, JSON.parse(body) as Json, result, attempts)
  if (!result.ok) await disableIfFailingRepeatedly(sub)
}

export async function dispatchEvent(
  workspaceId: string,
  event: WebhookEvent,
  payload: Record<string, unknown>
): Promise<void> {
  const supabase = createServiceClient()

  const { data: subscriptions, error } = await supabase
    .from('webhook_subscriptions')
    .select('id, url, secret')
    .eq('workspace_id', workspaceId)
    .eq('is_active', true)
    .contains('events', [event])

  if (error) {
    console.error('[webhooks] falha ao buscar inscrições:', error.message)
    return
  }
  if (!subscriptions || subscriptions.length === 0) return

  for (const sub of subscriptions) {
    // Em segundo plano: a ação do usuário não espera a entrega nem as novas tentativas.
    // runInBackground mantém a função viva na hospedagem serverless até a entrega terminar.
    runInBackground(deliverWithRetries(sub, event, payload), 'entrega de webhook')
  }
}

export interface TestDeliveryResult {
  delivery_id: string
  response_status: number | null
  success: boolean
  error: string | null
  duration_ms: number
}

/**
 * "Testar webhook": um único envio, com as mesmas travas (https, IP público,
 * sem redirecionamento, tempo limite), registrado no log de entregas.
 */
export async function sendTestEvent(sub: Subscription): Promise<TestDeliveryResult> {
  const deliveryId = randomUUID()
  const body = buildBody(deliveryId, 'test', { message: 'Este é um evento de teste do WeNorth CRM.' })

  const check = await validateWebhookUrl(sub.url)
  const result: DeliveryResult = check.ok
    ? await deliverOnce({ url: sub.url, secret: sub.secret, body, event: 'test', deliveryId })
    : { status: null, ok: false, error: check.error, durationMs: 0 }

  await recordDelivery(sub, 'test', JSON.parse(body) as Json, result, 1)

  return {
    delivery_id: deliveryId,
    response_status: result.status,
    success: result.ok,
    error: result.ok ? null : result.error,
    duration_ms: result.durationMs,
  }
}
