export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { authorize, isUuid, notFound } from '@/lib/api/http'
import { ok, apiError } from '@/lib/api/response'
import { SCOPES } from '@/lib/api/scopes'
import { instantiateStagePlaybookForDeal } from '@/lib/services/playbook-service'

/**
 * POST /api/v1/deals/{id}/apply-template — cria as atividades do modelo da etapa
 * atual que ainda faltam no negócio (não repete as que já existem). Escopo: deals:write.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authorize(request, SCOPES.DEALS_WRITE)
  if (!auth.ok) return auth.response
  const { supabase, workspaceId } = auth.value

  const { id } = await params
  if (!isUuid(id)) return notFound('Negócio')

  const { data: deal } = await supabase
    .from('deals')
    .select('id, stage_id')
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .maybeSingle()

  if (!deal) return notFound('Negócio')

  const result = await instantiateStagePlaybookForDeal(deal.id, deal.stage_id, workspaceId, supabase)
  if (result.error) {
    console.error('[api] falha ao aplicar modelo:', result.error)
    return apiError('INTERNAL_ERROR', 'Não foi possível aplicar o modelo de atividades.', 500)
  }

  return ok({ message: 'Modelo de atividades aplicado.', deal_id: id })
}
