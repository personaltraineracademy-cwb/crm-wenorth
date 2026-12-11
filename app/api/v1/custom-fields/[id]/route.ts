export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { authorize, dbError, emptyUpdate, isUuid, notFound, readBody, type ApiContext } from '@/lib/api/http'
import { ok, noContent, apiError } from '@/lib/api/response'
import { SCOPES, hasScope } from '@/lib/api/scopes'
import { needsOptions, UpdateCustomFieldSchema, WRITE_SCOPE, type EntityType } from '../shared'

type Params = { params: Promise<{ id: string }> }

const ANY_WRITE = [SCOPES.CONTACTS_WRITE, SCOPES.COMPANIES_WRITE, SCOPES.DEALS_WRITE]

async function loadField(ctx: ApiContext, id: string) {
  return ctx.supabase
    .from('custom_field_definitions')
    .select('id, entity_type, field_type')
    .eq('id', id)
    .eq('workspace_id', ctx.workspaceId)
    .maybeSingle()
}

function scopeDenied(ctx: ApiContext, entity: EntityType) {
  const required = WRITE_SCOPE[entity]
  if (hasScope(ctx.scopes, required)) return null
  return apiError('SCOPE_INSUFFICIENT', `Este token não tem permissão para esta operação. Escopo necessário: ${required}.`, 403)
}

/** PATCH /api/v1/custom-fields/{id}. O tipo e a entidade não mudam. Escopo: o de escrita da entidade. */
export async function PATCH(request: Request, { params }: Params) {
  const auth = await authorize(request, ANY_WRITE, { any: true })
  if (!auth.ok) return auth.response
  const ctx = auth.value

  const { id } = await params
  if (!isUuid(id)) return notFound('Campo personalizado')

  const body = await readBody(request, UpdateCustomFieldSchema)
  if (!body.ok) return body.response
  if (Object.keys(body.value).length === 0) return emptyUpdate()

  const { data: field, error: fieldError } = await loadField(ctx, id)
  if (fieldError) return dbError(fieldError, 'Não foi possível carregar o campo personalizado.')
  if (!field) return notFound('Campo personalizado')
  const denied = scopeDenied(ctx, field.entity_type)
  if (denied) return denied
  if (body.value.options && !needsOptions(field.field_type)) {
    return apiError('VALIDATION_ERROR', 'Só campos de seleção aceitam opções.', 400)
  }

  const { data, error } = await ctx.supabase
    .from('custom_field_definitions')
    .update(body.value)
    .eq('id', id)
    .eq('workspace_id', ctx.workspaceId)
    .select()
    .maybeSingle()

  if (error) return dbError(error, 'Não foi possível alterar o campo personalizado.')
  if (!data) return notFound('Campo personalizado')
  return ok(data)
}

/** DELETE /api/v1/custom-fields/{id} — exclui a definição e os valores preenchidos. Escopo: o de escrita da entidade. */
export async function DELETE(request: Request, { params }: Params) {
  const auth = await authorize(request, ANY_WRITE, { any: true })
  if (!auth.ok) return auth.response
  const ctx = auth.value

  const { id } = await params
  if (!isUuid(id)) return notFound('Campo personalizado')

  const { data: field, error: fieldError } = await loadField(ctx, id)
  if (fieldError) return dbError(fieldError, 'Não foi possível carregar o campo personalizado.')
  if (!field) return notFound('Campo personalizado')
  const denied = scopeDenied(ctx, field.entity_type)
  if (denied) return denied

  const { data, error } = await ctx.supabase
    .from('custom_field_definitions')
    .delete()
    .eq('id', id)
    .eq('workspace_id', ctx.workspaceId)
    .select('id')

  if (error) return dbError(error, 'Não foi possível excluir o campo personalizado.')
  if (!data || data.length === 0) return notFound('Campo personalizado')
  return noContent()
}
