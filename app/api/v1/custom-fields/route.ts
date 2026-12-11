export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { authorize, dbError, enumParam, readBody } from '@/lib/api/http'
import { ok, created, apiError } from '@/lib/api/response'
import { SCOPES, hasScope } from '@/lib/api/scopes'
import { CreateCustomFieldSchema, ENTITY_TYPES, READ_SCOPE, WRITE_SCOPE } from './shared'

/**
 * GET /api/v1/custom-fields — definições ativas. Devolve só os tipos que o
 * token pode ler (contact → contacts:read, company → companies:read, deal → deals:read).
 */
export async function GET(request: Request) {
  const auth = await authorize(request, [SCOPES.CONTACTS_READ, SCOPES.COMPANIES_READ, SCOPES.DEALS_READ], { any: true })
  if (!auth.ok) return auth.response
  const { supabase, workspaceId, scopes } = auth.value

  const url = new URL(request.url)
  const entity = enumParam(url, 'entity_type', ENTITY_TYPES)
  if (!entity.ok) return entity.response

  const readable = ENTITY_TYPES.filter((t) => hasScope(scopes, READ_SCOPE[t]))
  if (entity.value && !readable.includes(entity.value)) {
    return apiError('SCOPE_INSUFFICIENT', `Este token não tem permissão para esta operação. Escopo necessário: ${READ_SCOPE[entity.value]}.`, 403)
  }

  const { data, error } = await supabase
    .from('custom_field_definitions')
    .select('*')
    .eq('workspace_id', workspaceId)
    .eq('is_active', true)
    .in('entity_type', entity.value ? [entity.value] : readable)
    .order('sort_order', { ascending: true })
    .order('id', { ascending: true })
    .limit(500)

  if (error) return dbError(error, 'Não foi possível listar os campos personalizados.')
  return ok(data ?? [])
}

/** POST /api/v1/custom-fields. Escopo: o de escrita da entidade (ex.: deal → deals:write). */
export async function POST(request: Request) {
  const auth = await authorize(request, [SCOPES.CONTACTS_WRITE, SCOPES.COMPANIES_WRITE, SCOPES.DEALS_WRITE], { any: true })
  if (!auth.ok) return auth.response
  const { supabase, workspaceId, scopes } = auth.value

  const body = await readBody(request, CreateCustomFieldSchema)
  if (!body.ok) return body.response

  const required = WRITE_SCOPE[body.value.entity_type]
  if (!hasScope(scopes, required)) {
    return apiError('SCOPE_INSUFFICIENT', `Este token não tem permissão para esta operação. Escopo necessário: ${required}.`, 403)
  }

  const { data, error } = await supabase
    .from('custom_field_definitions')
    .insert({ ...body.value, options: body.value.options ?? null, workspace_id: workspaceId })
    .select()
    .single()

  if (error) return dbError(error, 'Não foi possível criar o campo personalizado.', { conflict: 'Já existe um campo com esse nome.' })
  return created(data)
}
