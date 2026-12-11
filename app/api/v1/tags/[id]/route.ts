export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { z } from 'zod'
import { authorize, dbError, emptyUpdate, isUuid, notFound, readBody } from '@/lib/api/http'
import { ok, noContent } from '@/lib/api/response'
import { SCOPES } from '@/lib/api/scopes'
import { COLORS, requiredName } from '@/lib/api/schemas'

const UpdateTagSchema = z
  .object({
    name: requiredName(50).optional(),
    color: z.enum(COLORS).optional(),
  })
  .strict()

type Params = { params: Promise<{ id: string }> }

/** PATCH /api/v1/tags/{id}. Escopo: contacts:write. */
export async function PATCH(request: Request, { params }: Params) {
  const auth = await authorize(request, SCOPES.CONTACTS_WRITE)
  if (!auth.ok) return auth.response
  const { supabase, workspaceId } = auth.value

  const { id } = await params
  if (!isUuid(id)) return notFound('Etiqueta')

  const body = await readBody(request, UpdateTagSchema)
  if (!body.ok) return body.response
  if (Object.keys(body.value).length === 0) return emptyUpdate()

  const { data, error } = await supabase
    .from('tags')
    .update(body.value)
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .select()
    .maybeSingle()

  if (error) return dbError(error, 'Não foi possível alterar a etiqueta.', { conflict: 'Já existe uma etiqueta com esse nome neste workspace.' })
  if (!data) return notFound('Etiqueta')
  return ok(data)
}

/** DELETE /api/v1/tags/{id} — tira a etiqueta dos negócios e a exclui. Escopo: contacts:write. */
export async function DELETE(request: Request, { params }: Params) {
  const auth = await authorize(request, SCOPES.CONTACTS_WRITE)
  if (!auth.ok) return auth.response
  const { supabase, workspaceId } = auth.value

  const { id } = await params
  if (!isUuid(id)) return notFound('Etiqueta')

  const { data, error } = await supabase
    .from('tags')
    .delete()
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .select('id')

  if (error) return dbError(error, 'Não foi possível excluir a etiqueta.')
  if (!data || data.length === 0) return notFound('Etiqueta')
  return noContent()
}
