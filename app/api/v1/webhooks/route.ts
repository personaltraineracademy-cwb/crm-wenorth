export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { randomBytes } from 'crypto'
import { authorize, dbError, pageResponse, pagination, readBody } from '@/lib/api/http'
import { created } from '@/lib/api/response'
import { SCOPES } from '@/lib/api/scopes'
import { unprocessable } from '@/lib/api/references'
import { validateWebhookUrl } from '@/lib/webhooks/url-safety'
import { CreateWebhookSchema, WEBHOOK_COLUMNS } from './shared'

/** GET /api/v1/webhooks — webhooks de saída (o segredo nunca é listado). Escopo: webhooks:read. */
export async function GET(request: Request) {
  const auth = await authorize(request, SCOPES.WEBHOOKS_READ)
  if (!auth.ok) return auth.response
  const { supabase, workspaceId } = auth.value

  const page = pagination(new URL(request.url))
  if (!page.ok) return page.response
  const p = page.value

  const result = await supabase
    .from('webhook_subscriptions')
    .select(WEBHOOK_COLUMNS, { count: 'exact' })
    .eq('workspace_id', workspaceId)
    .order('created_at', { ascending: false })
    .order('id', { ascending: true })
    .range(p.offset, p.offset + p.limit - 1)

  return pageResponse(
    result,
    p,
    () => supabase.from('webhook_subscriptions').select('id', { count: 'exact', head: true }).eq('workspace_id', workspaceId),
    'Não foi possível listar os webhooks.'
  )
}

/**
 * POST /api/v1/webhooks — cria um webhook de saída. A URL precisa ser https e
 * pública (o DNS é conferido). O segredo de assinatura aparece só nesta resposta.
 * Escopo: webhooks:write.
 */
export async function POST(request: Request) {
  const auth = await authorize(request, SCOPES.WEBHOOKS_WRITE)
  if (!auth.ok) return auth.response
  const { supabase, workspaceId } = auth.value

  const body = await readBody(request, CreateWebhookSchema)
  if (!body.ok) return body.response

  const urlCheck = await validateWebhookUrl(body.value.url)
  if (!urlCheck.ok) return unprocessable(urlCheck.error)

  const rawSecret = randomBytes(32).toString('hex')
  const { data, error } = await supabase
    .from('webhook_subscriptions')
    .insert({
      workspace_id: workspaceId,
      name: body.value.name,
      url: urlCheck.url.toString(),
      events: body.value.events,
      secret: rawSecret,
      is_active: true,
    })
    .select(WEBHOOK_COLUMNS)
    .single()

  if (error) return dbError(error, 'Não foi possível criar o webhook.')
  return created({ ...data, secret: rawSecret })
}
