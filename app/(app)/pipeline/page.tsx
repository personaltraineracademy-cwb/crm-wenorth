import { Suspense } from 'react'
import { redirect } from 'next/navigation'
import { KanbanBoard } from '@/components/pipeline/KanbanBoard'
import { KanbanBoardSkeleton } from '@/components/pipeline/KanbanBoardSkeleton'
import { getDeals } from '@/lib/actions/deals'
import { getPipelines } from '@/lib/actions/pipelines'
import { getCalendarMembers } from '@/lib/actions/calendar'
import { getSessionContext } from '@/lib/auth/guards'
import { loadMasterName } from '@/lib/platform/access'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

interface PipelinePageProps {
  searchParams?: { [key: string]: string | string[] | undefined }
}

function firstParam(value: string | string[] | undefined): string | null {
  if (Array.isArray(value)) return value[0] ?? null
  return value ?? null
}

export default async function PipelinePage({ searchParams }: PipelinePageProps) {
  // Papel e usuário vêm do servidor: a tela nunca decide sozinha quem é admin.
  const session = await getSessionContext()
  if ('error' in session) redirect('/login')

  // Link direto /pipeline?deal=ID (sino de notificações, e-mail, calendário)
  // muitas vezes vem sem o funil. Descobrimos o funil pelo próprio negócio,
  // com o cliente do usuário (RLS decide o acesso), e abrimos o funil certo.
  // Sem acesso ou inexistente: segue sem redirecionar e o Kanban mostra
  // "Negócio não encontrado ou sem acesso." (o negócio não está na lista dele).
  const dealParam = firstParam(searchParams?.deal)
  const pipelineParam = firstParam(searchParams?.id)
  if (dealParam && UUID_RE.test(dealParam)) {
    const { data: target } = await session.supabase
      .from('deals')
      .select('id, pipeline_id')
      .eq('id', dealParam)
      .eq('workspace_id', session.workspaceId)
      .maybeSingle()
    if (target && target.pipeline_id !== pipelineParam) {
      const params = new URLSearchParams({ id: target.pipeline_id, deal: target.id })
      redirect(`/pipeline?${params.toString()}`)
    }
  }

  const [deals, pipelines, membersRes, masterName] = await Promise.all([
    getDeals(),
    getPipelines(),
    getCalendarMembers().catch(() => ({ data: [] as { id: string; name: string }[] })),
    session.isPlatformAdmin ? loadMasterName(session.workspaceId, session.userId) : null,
  ])

  // Os modelos de atividade (templates) não são mais semeados a cada visita ao
  // funil: isso duplicava modelos com duas abas abertas e ressuscitava os que o
  // usuário apagou. A semeadura acontece ao abrir "Escolher template" com a
  // lista vazia (DealDetailSheet).

  return (
    <div className="flex h-full flex-col">
      <Suspense fallback={<KanbanBoardSkeleton />}>
        <KanbanBoard
          initialDeals={deals}
          pipelines={pipelines}
          initialMembers={membersRes.data ?? []}
          currentUserId={session.userId}
          isAdmin={session.isAdmin}
          inMasterEntry={session.isPlatformAdmin}
          masterName={masterName}
        />
      </Suspense>
    </div>
  )
}
