export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { authorize, dbError } from '@/lib/api/http'
import { ok, apiError } from '@/lib/api/response'
import { readPagination, buildPaginationMeta, isRangeBeyondEnd } from '@/lib/api/pagination'
import { SCOPES } from '@/lib/api/scopes'
import { loadUsers } from './users'

/** GET /api/v1/users — membros do workspace (paginado). Escopo: users:read. */
export async function GET(request: Request) {
  const auth = await authorize(request, SCOPES.USERS_READ)
  if (!auth.ok) return auth.response
  const { supabase, workspaceId } = auth.value

  const page = readPagination(new URL(request.url))
  if (!page.ok) return apiError('VALIDATION_ERROR', page.message, 400)
  const p = page.params

  const { data, count, error } = await supabase
    .from('workspace_members')
    .select('user_id, role, joined_at', { count: 'exact' })
    .eq('workspace_id', workspaceId)
    .order('joined_at', { ascending: true })
    .order('user_id', { ascending: true })
    .range(p.offset, p.offset + p.limit - 1)

  if (isRangeBeyondEnd(error)) {
    const { count: total } = await supabase
      .from('workspace_members')
      .select('user_id', { count: 'exact', head: true })
      .eq('workspace_id', workspaceId)
    return ok([], buildPaginationMeta(p, total ?? 0))
  }
  if (error) return dbError(error, 'Não foi possível listar os usuários.')

  const users = await loadUsers(supabase, data ?? [])
  if (!users.ok) return dbError(users.error, 'Não foi possível listar os usuários.')
  return ok(users.value, buildPaginationMeta(p, count ?? 0))
}
