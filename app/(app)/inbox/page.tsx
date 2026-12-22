import {
  getConversationLeadContact,
  getConversations,
  getConversationsByLead,
  getUnreadConversationsCount,
  hasConnectedWhatsApp,
} from '@/lib/actions/inbox'
import { InboxView } from '@/components/inbox/InboxView'
import { resolveActiveWorkspace } from '@/lib/supabase/workspace'

export const metadata = {
  title: 'Caixa de entrada',
}

interface InboxPageProps {
  searchParams?: { leadId?: string }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export default async function InboxPage({ searchParams }: InboxPageProps) {
  // Sem sessão ou sem workspace, a própria função redireciona (login ou onboarding).
  const { workspaceId, platform } = await resolveActiveWorkspace()

  const leadId = searchParams?.leadId && UUID.test(searchParams.leadId) ? searchParams.leadId : undefined

  const [page, unreadTotal, leadConversations, canStartWhatsApp, leadContact] = await Promise.all([
    getConversations(),
    getUnreadConversationsCount(),
    leadId ? getConversationsByLead(leadId) : Promise.resolve({ data: [], error: null }),
    leadId ? hasConnectedWhatsApp() : Promise.resolve(false),
    leadId ? getConversationLeadContact(leadId) : Promise.resolve(null),
  ])
  // Lead de outro workspace, apagado ou sem acesso: abre a caixa normal e avisa.
  const leadMissing = Boolean(searchParams?.leadId) && (!leadId || Boolean(leadContact?.error))
  const visibleLeadId = leadMissing ? undefined : leadId

  if (page.error) {
    return (
      <div className="flex-1 flex items-center justify-center h-full p-6">
        <p className="text-red-400 text-sm text-center">
          Não foi possível carregar a caixa de entrada. Atualize a página e, se continuar, tente de novo em alguns minutos.
        </p>
      </div>
    )
  }

  // A conversa do deep-link pode não estar na primeira página: junta as do lead.
  const known = new Set(page.data.map((c) => c.id))
  const initialConversations = [...page.data, ...leadConversations.data.filter((c) => !known.has(c.id))]

  return (
    <div className="flex-1 flex flex-col h-[calc(100dvh_-_64px_-_var(--master-banner-h,0px))] overflow-hidden">
      <InboxView
        initialConversations={initialConversations}
        workspaceId={workspaceId}
        initialLeadId={visibleLeadId}
        initialLeadMissing={leadMissing}
        initialActiveId={visibleLeadId ? leadConversations.data[0]?.id ?? null : null}
        canStartWhatsApp={canStartWhatsApp}
        initialHasMore={Boolean(page.hasMore)}
        initialUnreadTotal={unreadTotal}
        keepUnread={platform.activeWorkspaceId === workspaceId}
      />
    </div>
  )
}
