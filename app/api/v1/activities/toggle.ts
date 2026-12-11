import { NextResponse } from 'next/server'
import { dbError, isUuid, notFound, type ApiContext } from '@/lib/api/http'
import { ok } from '@/lib/api/response'
import { addDealHistoryEvent } from '@/lib/services/history-service'
import { dispatchEvent } from '@/lib/webhooks/dispatcher'
import { WEBHOOK_EVENTS } from '@/lib/webhooks/events'

/**
 * Concluir / reabrir atividade. Idempotente: concluir o que já está concluído
 * (ou reabrir o que está aberto) devolve a atividade sem mudar nada — a data de
 * conclusão não é reescrita.
 */
export async function toggleActivity(ctx: ApiContext, id: string, complete: boolean): Promise<NextResponse> {
  const { supabase, workspaceId } = ctx
  if (!isUuid(id)) return notFound('Atividade')

  const { data: current, error: currentError } = await supabase
    .from('deal_activities')
    .select('*')
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .maybeSingle()
  if (currentError) return dbError(currentError, 'Não foi possível carregar a atividade.')
  if (!current) return notFound('Atividade')

  const isCompleted = current.completed_at !== null
  if (isCompleted === complete) return ok(current)

  let q = supabase
    .from('deal_activities')
    .update(
      complete
        ? { completed_at: new Date().toISOString(), completed_by: ctx.createdBy }
        : { completed_at: null, completed_by: null }
    )
    .eq('id', id)
    .eq('workspace_id', workspaceId)
  q = complete ? q.is('completed_at', null) : q.not('completed_at', 'is', null)
  const { data, error } = await q.select().maybeSingle()

  if (error) return dbError(error, 'Não foi possível alterar a atividade.')
  if (!data) {
    // Outra chamada mudou ao mesmo tempo: devolve como está agora.
    const { data: now } = await supabase.from('deal_activities').select('*').eq('id', id).eq('workspace_id', workspaceId).maybeSingle()
    return now ? ok(now) : notFound('Atividade')
  }

  const history = await addDealHistoryEvent(
    data.deal_id,
    workspaceId,
    'activity_completed',
    complete ? `Atividade concluída: "${data.title}" (via API).` : `Atividade reaberta: "${data.title}" (via API).`,
    ctx.createdBy,
    supabase,
    complete ? 'Pendente' : 'Concluído',
    complete ? 'Concluído' : 'Pendente'
  )
  if (history.error) console.error('[api] falha ao gravar histórico:', history.error)
  if (complete) dispatchEvent(workspaceId, WEBHOOK_EVENTS.ACTIVITY_COMPLETED, { id, deal_id: data.deal_id }).catch(() => {})

  return ok(data)
}
