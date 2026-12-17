'use server'

import { requireMember } from '@/lib/auth/guards'
import type { LeadConversion } from '@/types/supabase'

/** Cadastros mostrados por lead (os mais recentes primeiro). */
const MAX_CONVERSIONS = 100

/**
 * Histórico de cadastros do lead (formulários). A leitura passa pelo RLS: só
 * quem pode ver o lead vê os cadastros dele. Lança erro (em português) se a
 * leitura falhar, para a tela avisar em vez de mostrar "nenhum cadastro".
 */
export async function getLeadConversions(leadId: string): Promise<LeadConversion[]> {
  const guard = await requireMember()
  if (!guard.ok) throw new Error(guard.error)
  const { supabase, workspaceId } = guard.ctx
  const { data, error } = await supabase
    .from('lead_conversions')
    .select('*')
    .eq('lead_id', leadId)
    .eq('workspace_id', workspaceId)
    .order('converted_at', { ascending: false })
    .limit(MAX_CONVERSIONS)
  if (error) {
    console.error('[getLeadConversions]', error.message)
    throw new Error('Não foi possível carregar o histórico de cadastros.')
  }
  return data ?? []
}
