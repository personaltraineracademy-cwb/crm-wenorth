export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { authorize, dbError, isUuid, notFound } from '@/lib/api/http'
import { ok } from '@/lib/api/response'
import { SCOPES } from '@/lib/api/scopes'
import { sendTestEvent } from '@/lib/webhooks/dispatcher'

/**
 * POST /api/v1/webhooks/{id}/test — envia um evento "test" assinado, com as
 * mesmas travas dos envios reais (https, IP público, sem redirecionamento,
 * 10 s de tempo limite). O resultado fica no log de entregas.
 * Escopo: webhooks:write.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authorize(request, SCOPES.WEBHOOKS_WRITE)
  if (!auth.ok) return auth.response
  const { supabase, workspaceId } = auth.value

  const { id } = await params
  if (!isUuid(id)) return notFound('Webhook')

  const { data: sub, error } = await supabase
    .from('webhook_subscriptions')
    .select('id, url, secret')
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .maybeSingle()

  if (error) return dbError(error, 'Não foi possível testar o webhook.')
  if (!sub) return notFound('Webhook')

  const result = await sendTestEvent(sub)
  return ok({ ...result, url: sub.url })
}
