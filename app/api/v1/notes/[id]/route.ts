export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { z } from 'zod'
import { authorize, dbError, isUuid, notFound, readBody } from '@/lib/api/http'
import { ok, noContent } from '@/lib/api/response'
import { SCOPES } from '@/lib/api/scopes'
import { requiredName } from '@/lib/api/schemas'

const UpdateNoteSchema = z.object({ details: requiredName(5000) }).strict()

type Params = { params: Promise<{ id: string }> }

/** PATCH /api/v1/notes/{id} — só notas (eventos note_added). Escopo: deals:write. */
export async function PATCH(request: Request, { params }: Params) {
  const auth = await authorize(request, SCOPES.DEALS_WRITE)
  if (!auth.ok) return auth.response
  const { supabase, workspaceId } = auth.value

  const { id } = await params
  if (!isUuid(id)) return notFound('Nota')

  const body = await readBody(request, UpdateNoteSchema)
  if (!body.ok) return body.response

  const { data, error } = await supabase
    .from('deal_history')
    .update({ details: body.value.details })
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .eq('event_type', 'note_added')
    .select()
    .maybeSingle()

  if (error) return dbError(error, 'Não foi possível alterar a nota.')
  if (!data) return notFound('Nota')
  return ok(data)
}

/** DELETE /api/v1/notes/{id} — só notas (eventos note_added). Escopo: deals:write. */
export async function DELETE(request: Request, { params }: Params) {
  const auth = await authorize(request, SCOPES.DEALS_WRITE)
  if (!auth.ok) return auth.response
  const { supabase, workspaceId } = auth.value

  const { id } = await params
  if (!isUuid(id)) return notFound('Nota')

  const { data, error } = await supabase
    .from('deal_history')
    .delete()
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .eq('event_type', 'note_added')
    .select('id')

  if (error) return dbError(error, 'Não foi possível excluir a nota.')
  if (!data || data.length === 0) return notFound('Nota')
  return noContent()
}
