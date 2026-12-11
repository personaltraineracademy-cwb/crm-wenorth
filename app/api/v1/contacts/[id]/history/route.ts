export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { authorize, dbError, isUuid, notFound, pageResponse, pagination } from '@/lib/api/http'
import { ok } from '@/lib/api/response'
import { buildPaginationMeta } from '@/lib/api/pagination'
import { SCOPES } from '@/lib/api/scopes'
import { leadInWorkspace } from '@/lib/api/references'

/** GET /api/v1/contacts/{id}/history — histórico dos negócios do contato. Escopo: contacts:read. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authorize(request, SCOPES.CONTACTS_READ)
  if (!auth.ok) return auth.response
  const { supabase, workspaceId } = auth.value

  const { id } = await params
  if (!isUuid(id)) return notFound('Contato')

  const page = pagination(new URL(request.url))
  if (!page.ok) return page.response
  const p = page.value

  if (!(await leadInWorkspace(supabase, workspaceId, id))) return notFound('Contato')

  const { data: deals, error: dealsError } = await supabase
    .from('deals')
    .select('id')
    .eq('lead_id', id)
    .eq('workspace_id', workspaceId)
    .limit(1000)

  if (dealsError) return dbError(dealsError, 'Não foi possível carregar o histórico.')
  if (!deals || deals.length === 0) return ok([], buildPaginationMeta(p, 0))

  const dealIds = deals.map((d) => d.id)
  const result = await supabase
    .from('deal_history')
    .select('*', { count: 'exact' })
    .in('deal_id', dealIds)
    .eq('workspace_id', workspaceId)
    .order('created_at', { ascending: false })
    .order('id', { ascending: true })
    .range(p.offset, p.offset + p.limit - 1)

  return pageResponse(
    result,
    p,
    () => supabase.from('deal_history').select('id', { count: 'exact', head: true }).in('deal_id', dealIds).eq('workspace_id', workspaceId),
    'Não foi possível carregar o histórico.'
  )
}
