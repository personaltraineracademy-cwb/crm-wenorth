export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { authorize, dbError, emptyUpdate, isUuid, notFound, readBody } from '@/lib/api/http'
import { ok, noContent } from '@/lib/api/response'
import { SCOPES } from '@/lib/api/scopes'
import { UpdateContactSchema } from '@/lib/api/contact-schemas'
import { checkLinks } from '@/lib/api/references'
import { dispatchEvent } from '@/lib/webhooks/dispatcher'
import { WEBHOOK_EVENTS } from '@/lib/webhooks/events'

type Params = { params: Promise<{ id: string }> }

/** GET /api/v1/contacts/{id}. Escopo: contacts:read. */
export async function GET(request: Request, { params }: Params) {
  const auth = await authorize(request, SCOPES.CONTACTS_READ)
  if (!auth.ok) return auth.response
  const { supabase, workspaceId } = auth.value

  const { id } = await params
  if (!isUuid(id)) return notFound('Contato')

  const { data, error } = await supabase
    .from('leads')
    .select('*')
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .maybeSingle()

  if (error) return dbError(error, 'Não foi possível carregar o contato.')
  if (!data) return notFound('Contato')
  return ok(data)
}

/** PATCH /api/v1/contacts/{id}. Campo null ou "" limpa; campo ausente não muda. Escopo: contacts:write. */
export async function PATCH(request: Request, { params }: Params) {
  const auth = await authorize(request, SCOPES.CONTACTS_WRITE)
  if (!auth.ok) return auth.response
  const { supabase, workspaceId } = auth.value

  const { id } = await params
  if (!isUuid(id)) return notFound('Contato')

  const body = await readBody(request, UpdateContactSchema)
  if (!body.ok) return body.response
  const changes = body.value
  if (Object.keys(changes).length === 0) return emptyUpdate()

  const linkError = await checkLinks(supabase, workspaceId, { companyId: changes.company_id, ownerId: changes.owner_id })
  if (linkError) return linkError

  const { data, error } = await supabase
    .from('leads')
    .update(changes)
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .select()
    .maybeSingle()

  if (error) return dbError(error, 'Não foi possível alterar o contato.')
  if (!data) return notFound('Contato')

  dispatchEvent(workspaceId, WEBHOOK_EVENTS.CONTACT_UPDATED, { id, ...changes }).catch(() => {})
  return ok(data)
}

/** DELETE /api/v1/contacts/{id}. Os negócios do contato ficam, sem contato. Escopo: contacts:write. */
export async function DELETE(request: Request, { params }: Params) {
  const auth = await authorize(request, SCOPES.CONTACTS_WRITE)
  if (!auth.ok) return auth.response
  const { supabase, workspaceId } = auth.value

  const { id } = await params
  if (!isUuid(id)) return notFound('Contato')

  const { data, error } = await supabase
    .from('leads')
    .delete()
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .select('id')

  if (error) return dbError(error, 'Não foi possível excluir o contato.')
  if (!data || data.length === 0) return notFound('Contato')

  dispatchEvent(workspaceId, WEBHOOK_EVENTS.CONTACT_DELETED, { id }).catch(() => {})
  return noContent()
}
