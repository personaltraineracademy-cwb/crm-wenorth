'use server'

import { requireMember } from '@/lib/auth/guards'
import type { DealHistory } from '@/types/supabase'
import { WEBHOOK_EVENTS } from '@/lib/webhooks/events'
import { addHistoryNoteService, MAX_NOTE_LENGTH } from '@/lib/services/history-service'
import { safeDispatchEvent } from '@/lib/services/deal-service'

/** Lança erro (em português) se a leitura falhar: a tela não deve mostrar "sem histórico" por engano. */
export async function getDealHistory(dealId: string): Promise<DealHistory[]> {
  // Sem sessão: responde sem redirecionar, para a tela avisar e manter o que foi digitado.
  const guard = await requireMember()
  if (!guard.ok) throw new Error(guard.error)
  const { supabase, workspaceId } = guard.ctx
  const { data, error } = await supabase
    .from('deal_history')
    .select('*')
    .eq('deal_id', dealId)
    .eq('workspace_id', workspaceId)
    .order('created_at', { ascending: false })

  if (error) {
    console.error('[getDealHistory]', error.message)
    throw new Error('Não foi possível carregar o histórico do negócio.')
  }
  return data ?? []
}

export async function addHistoryNote(dealId: string, details: string): Promise<{ error?: string }> {
  const text = typeof details === 'string' ? details.trim() : ''
  if (!text) return { error: 'Escreva a nota antes de salvar.' }
  if (text.length > MAX_NOTE_LENGTH) return { error: `A nota pode ter no máximo ${MAX_NOTE_LENGTH} caracteres.` }

  const guard = await requireMember()
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId, userId } = guard.ctx

  const { data: deal } = await supabase
    .from('deals')
    .select('id')
    .eq('id', dealId)
    .eq('workspace_id', workspaceId)
    .maybeSingle()
  if (!deal) return { error: 'Negócio não encontrado, ou você não tem acesso a ele.' }

  const result = await addHistoryNoteService(dealId, workspaceId, text, userId, supabase)
  if (!result.error) {
    await safeDispatchEvent(workspaceId, WEBHOOK_EVENTS.NOTE_ADDED, { deal_id: dealId, details: text })
  }
  return result
}
