import type { ServiceClient } from '@/lib/api/http'

export interface ApiUser {
  id: string
  full_name: string | null
  avatar_url: string | null
  role: 'admin' | 'member'
  joined_at: string
}

type MemberRow = { user_id: string; role: 'admin' | 'member'; joined_at: string }

/**
 * Junta membros e perfis em duas consultas (workspace_members não tem chave
 * estrangeira para profiles, então o embed do PostgREST não funciona).
 */
export async function loadUsers(
  supabase: ServiceClient,
  members: MemberRow[]
): Promise<{ ok: true; value: ApiUser[] } | { ok: false; error: { code?: string; message?: string } }> {
  if (members.length === 0) return { ok: true, value: [] }

  const { data: profiles, error } = await supabase
    .from('profiles')
    .select('id, full_name, avatar_url')
    .in('id', members.map((m) => m.user_id))

  if (error) return { ok: false, error }
  const byId = new Map((profiles ?? []).map((p) => [p.id, p]))

  return {
    ok: true,
    value: members.map((m) => ({
      id: m.user_id,
      full_name: byId.get(m.user_id)?.full_name ?? null,
      avatar_url: byId.get(m.user_id)?.avatar_url ?? null,
      role: m.role,
      joined_at: m.joined_at,
    })),
  }
}
