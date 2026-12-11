export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { z } from 'zod'
import { authorize, dbError, pageResponse, pagination, readBody } from '@/lib/api/http'
import { created } from '@/lib/api/response'
import { SCOPES } from '@/lib/api/scopes'
import { COLORS, requiredName } from '@/lib/api/schemas'

const TAG_CONFLICT = 'Já existe uma etiqueta com esse nome neste workspace.'

const CreateTagSchema = z
  .object({
    name: requiredName(50),
    color: z.enum(COLORS).default('slate'),
  })
  .strict()

/** GET /api/v1/tags — etiquetas do workspace. Escopo: contacts:read. */
export async function GET(request: Request) {
  const auth = await authorize(request, SCOPES.CONTACTS_READ)
  if (!auth.ok) return auth.response
  const { supabase, workspaceId } = auth.value

  const page = pagination(new URL(request.url))
  if (!page.ok) return page.response
  const p = page.value

  const result = await supabase
    .from('tags')
    .select('*', { count: 'exact' })
    .eq('workspace_id', workspaceId)
    .order('name', { ascending: true })
    .order('id', { ascending: true })
    .range(p.offset, p.offset + p.limit - 1)

  return pageResponse(
    result,
    p,
    () => supabase.from('tags').select('id', { count: 'exact', head: true }).eq('workspace_id', workspaceId),
    'Não foi possível listar as etiquetas.'
  )
}

/** POST /api/v1/tags — nome único por workspace (sem diferenciar maiúsculas). Escopo: contacts:write. */
export async function POST(request: Request) {
  const auth = await authorize(request, SCOPES.CONTACTS_WRITE)
  if (!auth.ok) return auth.response
  const { supabase, workspaceId } = auth.value

  const body = await readBody(request, CreateTagSchema)
  if (!body.ok) return body.response

  const { data, error } = await supabase
    .from('tags')
    .insert({ ...body.value, workspace_id: workspaceId })
    .select()
    .single()

  if (error) return dbError(error, 'Não foi possível criar a etiqueta.', { conflict: TAG_CONFLICT })
  return created(data)
}
