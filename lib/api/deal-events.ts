import type { Database } from '@/types/supabase'
import { addDealHistoryEvent } from '@/lib/services/history-service'
import { instantiateStagePlaybookForDeal } from '@/lib/services/playbook-service'
import { dispatchEvent } from '@/lib/webhooks/dispatcher'
import { WEBHOOK_EVENTS } from '@/lib/webhooks/events'
import { recordDealStageChange, syncLeadStatusWithDeal } from '@/lib/services/deal-service'
import type { ApiContext } from './http'

/**
 * Efeitos de uma mudança de negócio feita pela API, iguais aos da tela:
 * histórico do negócio, atividades do playbook da etapa e webhooks de saída.
 * Nada aqui segura a resposta por erro: falhas são registradas no log.
 */

type Deal = Database['public']['Tables']['deals']['Row']

function logError(what: string) {
  return (err: unknown) => console.error(`[api] falha ao ${what}:`, err instanceof Error ? err.message : err)
}

export async function afterDealCreated(ctx: ApiContext, deal: Deal): Promise<void> {
  const history = await addDealHistoryEvent(
    deal.id,
    ctx.workspaceId,
    'deal_created',
    `Negócio "${deal.title}" foi criado no funil (via API).`,
    ctx.createdBy,
    ctx.supabase
  )
  if (history.error) console.error('[api] falha ao gravar histórico:', history.error)

  instantiateStagePlaybookForDeal(deal.id, deal.stage_id, ctx.workspaceId, ctx.supabase).catch(logError('criar atividades da etapa'))
  dispatchEvent(ctx.workspaceId, WEBHOOK_EVENTS.DEAL_CREATED, deal).catch(logError('disparar webhook'))
  if (deal.status !== 'open') await syncLeadStatusWithDeal(ctx.workspaceId, deal.lead_id, deal.id, deal.status)
  if (deal.status === 'won') dispatchEvent(ctx.workspaceId, WEBHOOK_EVENTS.DEAL_WON, { id: deal.id }).catch(logError('disparar webhook'))
  if (deal.status === 'lost') dispatchEvent(ctx.workspaceId, WEBHOOK_EVENTS.DEAL_LOST, { id: deal.id }).catch(logError('disparar webhook'))
}

export async function afterDealUpdated(
  ctx: ApiContext,
  before: Pick<Deal, 'id' | 'stage_id' | 'status' | 'pipeline_id' | 'lead_id'>,
  after: Deal,
  changes: Record<string, unknown>
): Promise<void> {
  dispatchEvent(ctx.workspaceId, WEBHOOK_EVENTS.DEAL_UPDATED, { id: after.id, ...changes }).catch(logError('disparar webhook'))

  // Etapa/status: o mesmo serviço da tela (histórico, status do lead, playbook e webhooks).
  await recordDealStageChange(ctx.supabase, {
    workspaceId: ctx.workspaceId,
    userId: ctx.createdBy,
    before,
    after,
    lostReason: after.lost_reason,
  })
}
