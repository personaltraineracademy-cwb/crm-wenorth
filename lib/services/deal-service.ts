import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/supabase'
import { createServiceClient } from '@/lib/supabase/service'
import { dispatchEvent } from '@/lib/webhooks/dispatcher'
import { WEBHOOK_EVENTS, type WebhookEvent } from '@/lib/webhooks/events'
import { recordDealHistory } from './history-service'
import { instantiateStagePlaybookForDeal } from './playbook-service'

/**
 * Efeitos de negócio que acompanham uma mudança de etapa/status.
 *
 * A etapa e o status são mantidos pelo gatilho do banco (deals_sync_stage_status):
 * quem chama grava a etapa (ou o status), RELÊ a linha e passa o antes e o
 * depois para cá. Assim app e API registram o mesmo histórico, uma vez só.
 */

type Client = SupabaseClient<Database>
export type DealStatus = 'open' | 'won' | 'lost'

export type DealStageSnapshot = {
  id: string
  stage_id: string
  status: string
  pipeline_id: string
  lead_id: string | null
}

export const DEAL_STATUS_LABEL: Record<DealStatus, string> = {
  open: 'Em aberto',
  won: 'Ganho',
  lost: 'Perdido',
}

function asStatus(value: string): DealStatus {
  return value === 'won' || value === 'lost' ? value : 'open'
}

/** Dispara o webhook sem derrubar a ação; a falha fica no log. */
export async function safeDispatchEvent(
  workspaceId: string,
  event: WebhookEvent,
  payload: Record<string, unknown>
): Promise<void> {
  try {
    await dispatchEvent(workspaceId, event, payload)
  } catch (err) {
    console.error(`[webhooks] falha ao disparar "${event}":`, err)
  }
}

/**
 * Lead × negócio: ganho → lead "won"; perdido → lead "lost" só se o lead não
 * tiver outro negócio aberto ou ganho.
 * Reabrir (status volta a "open"; só é chamada quando o status mudou): lead
 * "lost" → "negotiation"; lead "won" → "negotiation" se não tiver outro negócio
 * ganho (com outro ganho continua "won"); lead em andamento não muda. Assim,
 * ganhar por engano e desfazer não deixa o lead "Fechado ganho" com negócio aberto.
 * Usa service role porque a regra depende de TODOS os negócios do lead (um
 * Membro só enxerga os próprios) e o lead pode ser de outra pessoa.
 */
export async function syncLeadStatusWithDeal(
  workspaceId: string,
  leadId: string | null,
  dealId: string,
  status: string
): Promise<void> {
  if (!leadId || (status !== 'won' && status !== 'lost' && status !== 'open')) return

  try {
    const service = createServiceClient()

    if (status === 'open') {
      const { data: lead, error: leadError } = await service
        .from('leads')
        .select('status')
        .eq('id', leadId)
        .eq('workspace_id', workspaceId)
        .maybeSingle()
      if (leadError || !lead) {
        if (leadError) console.error('[deals] falha ao ler o lead ao reabrir:', leadError.message)
        return
      }
      if (lead.status !== 'won' && lead.status !== 'lost') return
      if (lead.status === 'won') {
        const { count, error: countError } = await service
          .from('deals')
          .select('id', { count: 'exact', head: true })
          .eq('workspace_id', workspaceId)
          .eq('lead_id', leadId)
          .neq('id', dealId)
          .eq('status', 'won')
        if (countError) {
          console.error('[deals] falha ao conferir outros negócios do lead:', countError.message)
          return
        }
        if ((count ?? 0) > 0) return
      }
      const { error } = await service
        .from('leads')
        .update({ status: 'negotiation' })
        .eq('id', leadId)
        .eq('workspace_id', workspaceId)
      if (error) console.error('[deals] falha ao atualizar o status do lead:', error.message)
      return
    }

    const leadStatus: 'won' | 'lost' = status === 'won' ? 'won' : 'lost'

    if (leadStatus === 'lost') {
      const { count, error: countError } = await service
        .from('deals')
        .select('id', { count: 'exact', head: true })
        .eq('workspace_id', workspaceId)
        .eq('lead_id', leadId)
        .neq('id', dealId)
        .in('status', ['open', 'won'])
      if (countError) {
        console.error('[deals] falha ao conferir outros negócios do lead:', countError.message)
        return
      }
      if ((count ?? 0) > 0) return
    }

    const { error } = await service
      .from('leads')
      .update({ status: leadStatus })
      .eq('id', leadId)
      .eq('workspace_id', workspaceId)
    if (error) console.error('[deals] falha ao atualizar o status do lead:', error.message)
  } catch (err) {
    console.error('[deals] falha ao atualizar o status do lead:', err)
  }
}

/**
 * Registra a mudança de etapa e/ou status de um negócio: histórico
 * (stage_change e status_change), status do lead, playbook da nova etapa e
 * webhooks. Nunca lança; falhas vão para o log do servidor.
 */
export async function recordDealStageChange(
  supabase: Client,
  params: {
    workspaceId: string
    userId: string | null
    before: DealStageSnapshot
    after: DealStageSnapshot
    lostReason?: string | null
  }
): Promise<void> {
  const { workspaceId, userId, before, after } = params
  const stageChanged = before.stage_id !== after.stage_id
  const oldStatus = asStatus(before.status)
  const newStatus = asStatus(after.status)
  const statusChanged = oldStatus !== newStatus

  if (!stageChanged && !statusChanged) return

  if (stageChanged) {
    const { data: stages } = await supabase
      .from('pipeline_stages')
      .select('id, name')
      .in('id', [before.stage_id, after.stage_id])
    const nameOf = (id: string) => stages?.find((s) => s.id === id)?.name ?? 'Etapa removida'
    const oldName = nameOf(before.stage_id)
    const newName = nameOf(after.stage_id)

    await recordDealHistory(supabase, {
      dealId: after.id,
      workspaceId,
      eventType: 'stage_change',
      details: `Negócio movido de "${oldName}" para "${newName}".`,
      userId,
      oldValue: oldName,
      newValue: newName,
    })
  }

  if (statusChanged) {
    const reason = params.lostReason?.trim()
    const details =
      newStatus === 'won'
        ? 'Negócio marcado como ganho.'
        : newStatus === 'lost'
          ? `Negócio marcado como perdido.${reason ? ` Motivo: ${reason}` : ''}`
          : 'Negócio reaberto.'

    // old/new = 'open' | 'won' | 'lost' (o painel procura new_value = 'won').
    await recordDealHistory(supabase, {
      dealId: after.id,
      workspaceId,
      eventType: 'status_change',
      details,
      userId,
      oldValue: oldStatus,
      newValue: newStatus,
    })

    await syncLeadStatusWithDeal(workspaceId, after.lead_id, after.id, newStatus)
  }

  if (stageChanged) {
    const playbook = await instantiateStagePlaybookForDeal(after.id, after.stage_id, workspaceId, supabase)
    if (playbook.error) {
      console.error(`[playbook] negócio ${after.id}: ${playbook.error}`)
    }

    await safeDispatchEvent(workspaceId, WEBHOOK_EVENTS.DEAL_STAGE_CHANGED, {
      id: after.id,
      pipeline_id: after.pipeline_id,
      old_stage_id: before.stage_id,
      new_stage_id: after.stage_id,
    })
  }

  if (statusChanged && newStatus === 'won') {
    await safeDispatchEvent(workspaceId, WEBHOOK_EVENTS.DEAL_WON, { id: after.id })
  }
  if (statusChanged && newStatus === 'lost') {
    await safeDispatchEvent(workspaceId, WEBHOOK_EVENTS.DEAL_LOST, { id: after.id, lost_reason: params.lostReason ?? null })
  }
}
