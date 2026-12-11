export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { authorize, dbError, emptyUpdate, isUuid, notFound, readBody } from '@/lib/api/http'
import { ok, noContent } from '@/lib/api/response'
import { SCOPES } from '@/lib/api/scopes'
import { dispatchEvent } from '@/lib/webhooks/dispatcher'
import { WEBHOOK_EVENTS } from '@/lib/webhooks/events'
import { UpdateCompanySchema } from '../schemas'

type Params = { params: Promise<{ id: string }> }

/** GET /api/v1/companies/{id}. Escopo: companies:read. */
export async function GET(request: Request, { params }: Params) {
  const auth = await authorize(request, SCOPES.COMPANIES_READ)
  if (!auth.ok) return auth.response
  const { supabase, workspaceId } = auth.value

  const { id } = await params
  if (!isUuid(id)) return notFound('Empresa')

  const { data, error } = await supabase
    .from('companies')
    .select('*')
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .maybeSingle()

  if (error) return dbError(error, 'Não foi possível carregar a empresa.')
  if (!data) return notFound('Empresa')
  return ok(data)
}

/** PATCH /api/v1/companies/{id}. Escopo: companies:write. */
export async function PATCH(request: Request, { params }: Params) {
  const auth = await authorize(request, SCOPES.COMPANIES_WRITE)
  if (!auth.ok) return auth.response
  const { supabase, workspaceId } = auth.value

  const { id } = await params
  if (!isUuid(id)) return notFound('Empresa')

  const body = await readBody(request, UpdateCompanySchema)
  if (!body.ok) return body.response
  if (Object.keys(body.value).length === 0) return emptyUpdate()

  const { data, error } = await supabase
    .from('companies')
    .update(body.value)
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .select()
    .maybeSingle()

  if (error) return dbError(error, 'Não foi possível alterar a empresa.')
  if (!data) return notFound('Empresa')

  dispatchEvent(workspaceId, WEBHOOK_EVENTS.COMPANY_UPDATED, { id, ...body.value }).catch(() => {})
  return ok(data)
}

/** DELETE /api/v1/companies/{id}. Contatos e negócios ficam sem empresa. Escopo: companies:write. */
export async function DELETE(request: Request, { params }: Params) {
  const auth = await authorize(request, SCOPES.COMPANIES_WRITE)
  if (!auth.ok) return auth.response
  const { supabase, workspaceId } = auth.value

  const { id } = await params
  if (!isUuid(id)) return notFound('Empresa')

  const { data, error } = await supabase
    .from('companies')
    .delete()
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .select('id')

  if (error) return dbError(error, 'Não foi possível excluir a empresa.')
  if (!data || data.length === 0) return notFound('Empresa')
  return noContent()
}
