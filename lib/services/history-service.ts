import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/supabase'
import { toUserMessage } from '@/lib/utils/errors'

type Client = SupabaseClient<Database>
type HistoryEvent = Database['public']['Enums']['deal_history_event']

/** Tamanho máximo de uma nota do histórico. */
export const MAX_NOTE_LENGTH = 5000

/**
 * Inserts a note_added event into deal_history.
 * Accepts a pre-created Supabase client so it can be called from both
 * Server Actions (cookie client) and API routes/services (service client).
 * userId may be null when triggered by an API token (no associated user).
 */
export async function addHistoryNoteService(
  dealId: string,
  workspaceId: string,
  details: string,
  userId: string | null,
  supabase: Client
): Promise<{ error?: string }> {
  const text = typeof details === 'string' ? details.trim() : ''
  if (!text) return { error: 'Escreva a nota antes de salvar.' }
  if (text.length > MAX_NOTE_LENGTH) {
    return { error: `A nota pode ter no máximo ${MAX_NOTE_LENGTH} caracteres.` }
  }

  const { error } = await supabase.from('deal_history').insert({
    deal_id: dealId,
    workspace_id: workspaceId,
    user_id: userId,
    event_type: 'note_added',
    details: text,
  })

  if (error) {
    console.error('[deal_history] falha ao gravar nota:', dealId, error.message)
    return { error: toUserMessage(error, 'Não foi possível salvar a nota.') }
  }
  return {}
}

/**
 * Inserts any deal history event.
 * Nunca lança: em falha, registra no log do servidor e devolve { error }.
 */
export async function addDealHistoryEvent(
  dealId: string,
  workspaceId: string,
  eventType: HistoryEvent,
  details: string | null,
  userId: string | null,
  supabase: Client,
  oldValue?: string,
  newValue?: string
): Promise<{ error?: string }> {
  try {
    const { error } = await supabase.from('deal_history').insert({
      deal_id: dealId,
      workspace_id: workspaceId,
      user_id: userId,
      event_type: eventType,
      details,
      old_value: oldValue ?? null,
      new_value: newValue ?? null,
    })

    if (error) {
      console.error(`[deal_history] falha ao registrar "${eventType}" no negócio ${dealId}:`, error.message)
      return { error: toUserMessage(error, 'Não foi possível registrar o histórico do negócio.') }
    }
    return {}
  } catch (err) {
    console.error(`[deal_history] falha ao registrar "${eventType}" no negócio ${dealId}:`, err)
    return { error: 'Não foi possível registrar o histórico do negócio.' }
  }
}

/**
 * Registra um evento no histórico sem derrubar a ação principal.
 * A falha não é engolida: fica no log do servidor e o retorno diz se gravou.
 */
export async function recordDealHistory(
  supabase: Client,
  event: {
    dealId: string
    workspaceId: string
    eventType: HistoryEvent
    details: string | null
    userId: string | null
    oldValue?: string
    newValue?: string
  }
): Promise<boolean> {
  const result = await addDealHistoryEvent(
    event.dealId,
    event.workspaceId,
    event.eventType,
    event.details,
    event.userId,
    supabase,
    event.oldValue,
    event.newValue
  )
  return !result.error
}
