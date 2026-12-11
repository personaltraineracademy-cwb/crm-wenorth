export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { authorize, dbError, pageResponse, pagination, readBody, searchParam, sortParam } from '@/lib/api/http'
import { created } from '@/lib/api/response'
import { SCOPES } from '@/lib/api/scopes'
import { dispatchEvent } from '@/lib/webhooks/dispatcher'
import { WEBHOOK_EVENTS } from '@/lib/webhooks/events'
import { COMPANY_SORT_FIELDS, CreateCompanySchema } from './schemas'

/** GET /api/v1/companies — lista paginada. Escopo: companies:read. */
export async function GET(request: Request) {
  const auth = await authorize(request, SCOPES.COMPANIES_READ)
  if (!auth.ok) return auth.response
  const { supabase, workspaceId } = auth.value

  const url = new URL(request.url)
  const page = pagination(url)
  if (!page.ok) return page.response
  const sort = sortParam(url, COMPANY_SORT_FIELDS, '-created_at')
  if (!sort.ok) return sort.response
  const query = searchParam(url)
  const segment = url.searchParams.get('segment')?.trim().slice(0, 100) || null
  const city = url.searchParams.get('city')?.trim().slice(0, 100) || null
  const p = page.value

  // Mesma consulta, com os mesmos filtros, para a lista e para a recontagem.
  const filtered = (head: boolean) => {
    let q = supabase.from('companies').select('*', { count: 'exact', head }).eq('workspace_id', workspaceId)
    if (query) q = q.ilike('name', `%${query}%`)
    if (segment) q = q.eq('segment', segment)
    if (city) q = q.eq('city', city)
    return q
  }

  const result = await filtered(false)
    .order(sort.value.field, { ascending: sort.value.ascending })
    .order('id', { ascending: true })
    .range(p.offset, p.offset + p.limit - 1)

  return pageResponse(
    result,
    p,
    () => filtered(true),
    'Não foi possível listar as empresas.'
  )
}

/** POST /api/v1/companies. Escopo: companies:write. */
export async function POST(request: Request) {
  const auth = await authorize(request, SCOPES.COMPANIES_WRITE)
  if (!auth.ok) return auth.response
  const { supabase, workspaceId } = auth.value

  const body = await readBody(request, CreateCompanySchema)
  if (!body.ok) return body.response

  const { data, error } = await supabase
    .from('companies')
    .insert({ ...body.value, workspace_id: workspaceId })
    .select()
    .single()

  if (error) return dbError(error, 'Não foi possível criar a empresa.')

  dispatchEvent(workspaceId, WEBHOOK_EVENTS.COMPANY_CREATED, data).catch(() => {})
  return created(data)
}
