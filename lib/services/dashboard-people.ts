import type { SupabaseClient } from '@supabase/supabase-js'
import { fetchAllRows, fetchByIds } from '@/lib/supabase/fetch-all'
import type { Database } from '@/types/supabase'

export interface PersonName {
  id: string
  name: string
}

/** Nome de cada membro do workspace (leitura com a sessão da pessoa, sob RLS). */
export async function loadMemberNames(supabase: SupabaseClient<Database>, workspaceId: string): Promise<PersonName[]> {
  const members = await fetchAllRows<{ user_id: string }>((from, to) =>
    supabase.from('workspace_members').select('user_id').eq('workspace_id', workspaceId)
      .order('user_id', { ascending: true }).range(from, to)
  )
  if (members.data.length === 0) return []
  const profiles = await fetchByIds<{ id: string; full_name: string | null }>(
    members.data.map((m) => m.user_id),
    (ids, from, to) => supabase.from('profiles').select('id, full_name').in('id', ids).order('id', { ascending: true }).range(from, to)
  )
  const names = new Map(profiles.data.map((p) => [p.id, p.full_name?.trim() ?? '']))
  return members.data.map((m) => ({ id: m.user_id, name: names.get(m.user_id) || 'Usuário sem nome' }))
}
