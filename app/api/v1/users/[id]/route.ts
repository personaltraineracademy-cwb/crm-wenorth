export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { authorize, dbError, isUuid, notFound } from '@/lib/api/http'
import { ok } from '@/lib/api/response'
import { SCOPES } from '@/lib/api/scopes'
import { loadUsers } from '../users'

/** GET /api/v1/users/{id} — um membro do workspace. Escopo: users:read. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authorize(request, SCOPES.USERS_READ)
  if (!auth.ok) return auth.response
  const { supabase, workspaceId } = auth.value

  const { id } = await params
  if (!isUuid(id)) return notFound('Usuário')

  const { data, error } = await supabase
    .from('workspace_members')
    .select('user_id, role, joined_at')
    .eq('workspace_id', workspaceId)
    .eq('user_id', id)
    .maybeSingle()

  if (error) return dbError(error, 'Não foi possível carregar o usuário.')
  if (!data) return notFound('Usuário')

  const users = await loadUsers(supabase, [data])
  if (!users.ok) return dbError(users.error, 'Não foi possível carregar o usuário.')
  return ok(users.value[0])
}
