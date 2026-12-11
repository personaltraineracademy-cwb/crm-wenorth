export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { authorize, dbError } from '@/lib/api/http'
import { ok, apiError } from '@/lib/api/response'
import { SCOPES } from '@/lib/api/scopes'

/** GET /api/v1/account — dados do workspace do token. Escopo: account:read. */
export async function GET(request: Request) {
  const auth = await authorize(request, SCOPES.ACCOUNT_READ)
  if (!auth.ok) return auth.response
  const { supabase, workspaceId } = auth.value

  const [workspaceRes, membersRes] = await Promise.all([
    supabase
      .from('workspaces')
      .select('id, name, slug, plan, timezone, currency, created_at')
      .eq('id', workspaceId)
      .maybeSingle(),
    supabase
      .from('workspace_members')
      .select('user_id', { count: 'exact', head: true })
      .eq('workspace_id', workspaceId),
  ])

  if (workspaceRes.error) return dbError(workspaceRes.error, 'Não foi possível carregar a conta.')
  if (membersRes.error) return dbError(membersRes.error, 'Não foi possível contar os membros.')
  if (!workspaceRes.data) return apiError('NOT_FOUND', 'Workspace não encontrado.', 404)

  return ok({ ...workspaceRes.data, member_count: membersRes.count ?? 0 })
}
