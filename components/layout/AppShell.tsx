import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { getInboxNotifications, getUnreadConversationsCount } from '@/lib/actions/inbox'
import { getActiveWorkspaceId } from '@/lib/supabase/workspace'
import { getPlatformAccess } from '@/lib/platform/access'
import { MasterBanner } from '@/components/platform/MasterBanner'
import { Sidebar } from './Sidebar'
import { Header } from './Header'
import { DensityProvider } from './DensityProvider'
import { WorkspaceSync } from './WorkspaceSync'
import { WorkspaceLocaleProvider } from '@/components/providers/workspace-locale-provider'
import { DEFAULT_LOCALE, normalizeLocale, type WorkspaceLocale } from '@/lib/utils/locale'
import type { WorkspaceItem } from './WorkspaceSwitcher'
import type { InboxNotification } from '@/lib/actions/inbox'

async function getAppData(): Promise<{
  workspaces: WorkspaceItem[]
  currentWorkspaceId: string
  user: { name: string; email: string } | null
  pipelines: { id: string; name: string }[]
  notifications: InboxNotification[]
  unreadCount: number
  inboxUnreadCount: number
  locale: WorkspaceLocale
  isAdmin: boolean
  isMaster: boolean
  inMasterEntry: boolean
}> {
  const supabase = await createClient()

  // getClaims valida o JWT localmente — evita o round-trip de rede do getUser
  // a cada render de layout (que acontece em toda navegação).
  const { data: claimsData } = await supabase.auth.getClaims()
  const claims = claimsData?.claims
  const user = claims ? { id: claims.sub as string, email: (claims.email as string) ?? '' } : null
  if (!user) return { workspaces: [], currentWorkspaceId: '', user: null, pipelines: [], notifications: [], unreadCount: 0, inboxUnreadCount: 0, locale: DEFAULT_LOCALE, isAdmin: false, isMaster: false, inMasterEntry: false }

  // Single query: workspace memberships + workspace details + profile.
  // Filter by user and dedupe by workspace id so repeated memberships never
  // render the same workspace twice in the switcher.
  const [{ data: members, error: membersError }, { data: profile }, platform] = await Promise.all([
    supabase
      .from('workspace_members')
      .select('workspace_id, role, workspaces(id, name, plan, timezone, currency)')
      .eq('user_id', user.id)
      .order('workspace_id'),
    // Filtrar pelo próprio id: a RLS também mostra os perfis dos colegas.
    supabase.from('profiles').select('full_name, id').eq('id', user.id).maybeSingle(),
    getPlatformAccess(user.id),
  ])

  const workspaceMap = new Map<string, WorkspaceItem>()
  const localeMap = new Map<string, WorkspaceLocale>()
  const roleMap = new Map<string, 'admin' | 'member'>()

  for (const member of members ?? []) {
    const workspace = member.workspaces as { id: string; name: string; plan: string; timezone: string | null; currency: string | null } | null
    if (!workspace || workspaceMap.has(workspace.id)) continue

    localeMap.set(workspace.id, normalizeLocale(workspace))
    roleMap.set(workspace.id, member.role === 'admin' ? 'admin' : 'member')

    workspaceMap.set(workspace.id, {
        id: workspace.id,
        name: workspace.name,
        plan: workspace.plan as 'free' | 'pro',
        initials: '',
        color: '',
      })
  }

  // Login mestre dentro da conta de um cliente: o menu mostra só essa conta, com
  // papel de admin, mesmo que a pessoa também tenha conta própria.
  const entryId = platform.activeWorkspaceId
  if (entryId) {
    const { data: entered, error: enteredError } = await supabase
      .from('workspaces')
      .select('id, name, plan, timezone, currency')
      .eq('id', entryId)
      .maybeSingle()
    // O banco já não reconhece a entrada (venceu neste instante): volta ao painel.
    if (!entered && !enteredError) redirect('/master')
    workspaceMap.clear()
    workspaceMap.set(entryId, {
      id: entryId,
      name: entered?.name ?? 'Conta do cliente',
      plan: entered?.plan === 'pro' ? 'pro' : 'free',
      initials: '',
      color: '',
    })
    localeMap.set(entryId, normalizeLocale(entered))
    roleMap.set(entryId, 'admin')
  }

  const workspaces: WorkspaceItem[] = Array.from(workspaceMap.values())

  // Saiu ou foi removido do último workspace: o app não tem o que mostrar.
  if (!membersError && workspaces.length === 0) redirect(platform.isPlatformAdmin ? '/master' : '/onboarding')

  let currentWorkspaceId = ''
  try {
    currentWorkspaceId = await getActiveWorkspaceId()
  } catch {
    currentWorkspaceId = workspaces[0]?.id ?? ''
  }

  if (currentWorkspaceId && !workspaces.some((workspace) => workspace.id === currentWorkspaceId)) {
    currentWorkspaceId = workspaces[0]?.id ?? ''
  }

  // Tudo em paralelo: rodar em sequência somava ~3 round-trips ao tempo de
  // resposta de cada render do layout.
  const [pipelinesRes, inboxRes, conversationUnreadCount] = await Promise.all([
    currentWorkspaceId
      ? supabase
          .from('pipelines')
          .select('id, name')
          .eq('workspace_id', currentWorkspaceId)
          .order('created_at', { ascending: true })
      : Promise.resolve({ data: [] as { id: string; name: string }[] }),
    getInboxNotifications(20).catch((): { data?: InboxNotification[]; unreadCount?: number } => ({})),
    getUnreadConversationsCount().catch(() => 0),
  ])
  const pipelines: { id: string; name: string }[] = pipelinesRes.data ?? []

  return {
    workspaces,
    currentWorkspaceId,
    user: {
      name: profile?.full_name?.trim() || user.email || 'Usuário',
      email: user.email ?? '',
    },
    pipelines,
    notifications: inboxRes.data ?? [],
    unreadCount: inboxRes.unreadCount ?? 0,
    inboxUnreadCount: conversationUnreadCount,
    locale: localeMap.get(currentWorkspaceId) ?? DEFAULT_LOCALE,
    isAdmin: roleMap.get(currentWorkspaceId) === 'admin',
    isMaster: platform.isPlatformAdmin,
    inMasterEntry: Boolean(entryId),
  }
}

/**
 * Altura da faixa do login mestre. Fica numa variável CSS porque telas que
 * calculam a própria altura (caixa de entrada) precisam descontá-la; sem a
 * faixa, a variável não existe e o desconto é zero.
 */
const MASTER_BANNER_HEIGHT = '50px'

interface AppShellProps {
  children: React.ReactNode
}

export async function AppShell({ children }: AppShellProps) {
  const { workspaces, currentWorkspaceId, user, pipelines, notifications, unreadCount, inboxUnreadCount, locale, isAdmin, isMaster, inMasterEntry } = await getAppData()
  // Estado da sidebar vem do cookie: o HTML do servidor já sai colapsado ou
  // expandido conforme a preferência — sem "pulo" na hidratação.
  const cookieStore = await cookies()
  // Mesmo nome usado pelo Sidebar (client) ao gravar o cookie.
  const sidebarCollapsed = cookieStore.get('pf_sidebar_collapsed')?.value === '1'

  return (
    <WorkspaceLocaleProvider locale={locale}>
    <div
      className="flex h-screen flex-col overflow-hidden bg-bunker text-geyser"
      style={inMasterEntry ? ({ '--master-banner-h': MASTER_BANNER_HEIGHT } as React.CSSProperties) : undefined}
    >
      {inMasterEntry && (
        <div className="flex h-[var(--master-banner-h)] flex-shrink-0">
          <MasterBanner workspaceName={workspaces[0]?.name ?? 'Conta do cliente'} />
        </div>
      )}
      <div className="flex min-h-0 flex-1">
        <DensityProvider />
        <WorkspaceSync currentWorkspaceId={currentWorkspaceId} isMaster={isMaster} />
        <Sidebar
          workspaces={workspaces}
          currentWorkspaceId={currentWorkspaceId}
          user={user}
          pipelines={pipelines}
          inboxUnreadCount={inboxUnreadCount}
          isAdmin={isAdmin}
          isMaster={isMaster}
          inMasterEntry={inMasterEntry}
          initialCollapsed={sidebarCollapsed}
          initialNotifications={notifications}
          initialUnreadCount={unreadCount}
        />
        <div className="flex min-w-0 flex-1 flex-col">
          <Header
            workspaces={workspaces}
            currentWorkspaceId={currentWorkspaceId}
            user={user}
            initialNotifications={notifications}
            initialUnreadCount={unreadCount}
            pipelines={pipelines}
            inboxUnreadCount={inboxUnreadCount}
            isAdmin={isAdmin}
            isMaster={isMaster}
            inMasterEntry={inMasterEntry}
          />
          {/* Trocou de cliente em outra aba: a tela recomeça do zero, sem guardar
              na memória dados do cliente anterior. Fora do login mestre a chave é fixa. */}
          <main key={inMasterEntry ? currentWorkspaceId : 'conta-propria'} className="flex-1 overflow-y-auto p-5 lg:p-8" style={{ background: 'rgb(var(--pf-bunker))' }}>{children}</main>
        </div>
      </div>
    </div>
    </WorkspaceLocaleProvider>
  )
}
