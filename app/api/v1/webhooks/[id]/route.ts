export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { authorize, dbError, emptyUpdate, isUuid, notFound, readBody } from '@/lib/api/http'
import { ok, noContent } from '@/lib/api/response'
import { SCOPES } from '@/lib/api/scopes'
import { unprocessable } from '@/lib/api/references'
import { validateWebhookUrl } from '@/lib/webhooks/url-safety'
import type { Database } from '@/types/supabase'
import { UpdateWebhookSchema, WEBHOOK_COLUMNS } from '../shared'

type Params = { params: Promise<{ id: string }> }

/** GET /api/v1/webhooks/{id}. Escopo: webhooks:read. */
export async function GET(request: Request, { params }: Params) {
  const auth = await authorize(request, SCOPES.WEBHOOKS_READ)
  if (!auth.ok) return auth.response
  const { supabase, workspaceId } = auth.value

  const { id } = await params
  if (!isUuid(id)) return notFound('Webhook')

  const { data, error } = await supabase
    .from('webhook_subscriptions')
    .select(WEBHOOK_COLUMNS)
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .maybeSingle()

  if (error) return dbError(error, 'Não foi possível carregar o webhook.')
  if (!data) return notFound('Webhook')
  return ok(data)
}

/** PATCH /api/v1/webhooks/{id}. Nova URL (ou reativação) passa pelas mesmas travas. Escopo: webhooks:write. */
export async function PATCH(request: Request, { params }: Params) {
  const auth = await authorize(request, SCOPES.WEBHOOKS_WRITE)
  if (!auth.ok) return auth.response
  const { supabase, workspaceId } = auth.value

  const { id } = await params
  if (!isUuid(id)) return notFound('Webhook')

  const body = await readBody(request, UpdateWebhookSchema)
  if (!body.ok) return body.response
  if (Object.keys(body.value).length === 0) return emptyUpdate()

  const { data: current } = await supabase
    .from('webhook_subscriptions')
    .select('url')
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .maybeSingle()
  if (!current) return notFound('Webhook')

  type Update = Database['public']['Tables']['webhook_subscriptions']['Update']
  const update: Update = {}
  if (body.value.name !== undefined) update.name = body.value.name
  if (body.value.events !== undefined) update.events = body.value.events
  if (body.value.is_active !== undefined) update.is_active = body.value.is_active

  const urlToCheck = body.value.url ?? (body.value.is_active === true ? current.url : null)
  if (urlToCheck) {
    const urlCheck = await validateWebhookUrl(urlToCheck)
    if (!urlCheck.ok) return unprocessable(urlCheck.error)
    if (body.value.url !== undefined) update.url = urlCheck.url.toString()
  }

  const { data, error } = await supabase
    .from('webhook_subscriptions')
    .update(update)
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .select(WEBHOOK_COLUMNS)
    .maybeSingle()

  if (error) return dbError(error, 'Não foi possível alterar o webhook.')
  if (!data) return notFound('Webhook')
  return ok(data)
}

/** DELETE /api/v1/webhooks/{id}. Escopo: webhooks:write. */
export async function DELETE(request: Request, { params }: Params) {
  const auth = await authorize(request, SCOPES.WEBHOOKS_WRITE)
  if (!auth.ok) return auth.response
  const { supabase, workspaceId } = auth.value

  const { id } = await params
  if (!isUuid(id)) return notFound('Webhook')

  const { data, error } = await supabase
    .from('webhook_subscriptions')
    .delete()
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .select('id')

  if (error) return dbError(error, 'Não foi possível excluir o webhook.')
  if (!data || data.length === 0) return notFound('Webhook')
  return noContent()
}
