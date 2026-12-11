export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { authorize, isUuid, notFound, pageResponse, pagination } from '@/lib/api/http'
import { SCOPES } from '@/lib/api/scopes'
import { dealInWorkspace } from '@/lib/api/references'

/** GET /api/v1/deals/{id}/history — linha do tempo do negócio. Escopo: deals:read. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authorize(request, SCOPES.DEALS_READ)
  if (!auth.ok) return auth.response
  const { supabase, workspaceId } = auth.value

  const { id } = await params
  if (!isUuid(id)) return notFound('Negócio')

  const page = pagination(new URL(request.url))
  if (!page.ok) return page.response
  const p = page.value

  if (!(await dealInWorkspace(supabase, workspaceId, id))) return notFound('Negócio')

  const result = await supabase
    .from('deal_history')
    .select('*', { count: 'exact' })
    .eq('deal_id', id)
    .eq('workspace_id', workspaceId)
    .order('created_at', { ascending: false })
    .order('id', { ascending: true })
    .range(p.offset, p.offset + p.limit - 1)

  return pageResponse(
    result,
    p,
    () => supabase.from('deal_history').select('id', { count: 'exact', head: true }).eq('deal_id', id).eq('workspace_id', workspaceId),
    'Não foi possível carregar o histórico.'
  )
}
