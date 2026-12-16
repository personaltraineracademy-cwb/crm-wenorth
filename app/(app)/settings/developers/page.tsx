import { redirect } from 'next/navigation'
import { Lock } from 'lucide-react'
import { getSessionContext, NOT_AUTHENTICATED } from '@/lib/auth/guards'
import { listApiTokens } from '@/lib/actions/api-tokens'
import { listInboundWebhooks } from '@/lib/actions/inbound-webhooks'
import { listWebhookSubscriptions } from '@/lib/actions/webhook-subscriptions'
import { DeveloperSettingsClient, type PipelineOption, type MemberOption } from './DeveloperSettingsClient'

export const metadata = { title: 'Desenvolvedores' }

function Header() {
  return (
    <div>
      <h1 className="text-[20px] font-semibold tracking-[-0.02em] text-[rgb(var(--pf-heading))]">Desenvolvedores</h1>
      <p className="mt-1 text-sm text-slate">
        Tokens de API, webhooks de saída e webhooks de entrada para integrar o WeNorth CRM a outros sistemas.
      </p>
    </div>
  )
}

export default async function DevelopersPage() {
  // Papel e workspace vêm do servidor. Tokens e webhooks são só de administradores.
  const session = await getSessionContext()
  if ('error' in session) {
    redirect(session.error === NOT_AUTHENTICATED ? '/login?next=/settings/developers' : '/onboarding')
  }

  if (!session.isAdmin) {
    return (
      <div className="flex flex-col gap-6">
        <Header />
        <div className="rounded-xl border border-dashed border-border/40 p-8 text-center">
          <Lock className="mx-auto mb-3 h-7 w-7 text-muted-foreground/50" aria-hidden="true" />
          <p className="text-sm font-medium text-foreground">Restrito a administradores</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Peça a um administrador do workspace para criar tokens de API ou configurar webhooks.
          </p>
        </div>
      </div>
    )
  }

  const { supabase, workspaceId } = session

  const [tokens, inbound, outbound, pipelinesResult, membersResult] = await Promise.all([
    listApiTokens(),
    listInboundWebhooks(),
    listWebhookSubscriptions(),
    supabase
      .from('pipelines')
      .select('id, name, pipeline_stages(id, name, order_index, status_kind)')
      .eq('workspace_id', workspaceId)
      .order('created_at', { ascending: true }),
    supabase.from('workspace_members').select('user_id').eq('workspace_id', workspaceId),
  ])

  const pipelines: PipelineOption[] = (pipelinesResult.data ?? []).map((p) => ({
    id: p.id,
    name: p.name,
    stages: [...(p.pipeline_stages ?? [])]
      .sort((a, b) => a.order_index - b.order_index)
      .filter((s) => s.status_kind === 'open')
      .map((s) => ({ id: s.id, name: s.name })),
  }))

  const memberIds = (membersResult.data ?? []).map((m) => m.user_id)
  let members: MemberOption[] = []
  if (memberIds.length > 0) {
    const { data: profiles } = await supabase.from('profiles').select('id, full_name').in('id', memberIds)
    const names = new Map((profiles ?? []).map((p) => [p.id, p.full_name]))
    members = memberIds.map((id) => ({ id, name: names.get(id) || 'Sem nome' }))
  }

  return (
    <div className="flex flex-col gap-6">
      <Header />
      <DeveloperSettingsClient
        initialTokens={tokens}
        initialInboundWebhooks={inbound.data ?? []}
        initialWebhooks={outbound.data ?? []}
        pipelines={pipelines}
        members={members}
        loadError={inbound.error ?? outbound.error ?? null}
      />
    </div>
  )
}
