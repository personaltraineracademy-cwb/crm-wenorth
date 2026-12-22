import { redirect } from 'next/navigation'
import { getSessionContext, NOT_AUTHENTICATED } from '@/lib/auth/guards'
import { getWorkspaceMembers } from '@/lib/actions/collaboration'
import { getWorkspaceInfo } from '@/lib/actions/workspace-settings'
import { getPipelines, getPipelineMemberAssignments } from '@/lib/actions/pipelines'
import { getMemberQuota } from '@/lib/limits'
import { normalizeLocale } from '@/lib/utils/locale'
import { WorkspaceSettingsClient } from './WorkspaceSettingsClient'

export const metadata = { title: 'Workspace' }

export default async function WorkspaceSettingsPage() {
  // O papel vem do servidor (nunca de estado do cliente).
  const session = await getSessionContext()
  if ('error' in session) {
    redirect(session.error === NOT_AUTHENTICATED ? '/login?next=/settings/workspace' : '/onboarding')
  }

  const [{ members, invites, workspace }, wsInfo, memberQuota] = await Promise.all([
    getWorkspaceMembers(),
    getWorkspaceInfo(),
    getMemberQuota(session.workspaceId),
  ])

  if (!workspace) redirect('/onboarding')

  // O acesso a funis por membro só é gerenciado (e só aparece) para administradores.
  let pipelines: { id: string; name: string }[] = []
  let pipelineAccess: Record<string, string[]> = {}
  if (session.isAdmin) {
    const [allPipelines, access] = await Promise.all([getPipelines(), getPipelineMemberAssignments()])
    pipelines = allPipelines.map((p) => ({ id: p.id, name: p.name }))
    pipelineAccess = access
  }

  const locale = normalizeLocale(wsInfo)

  return (
    <WorkspaceSettingsClient
      workspace={{
        ...workspace,
        timezone: locale.timezone,
        currency: locale.currency,
      }}
      members={members}
      invites={invites}
      currentUserId={session.userId}
      currentUserRole={session.role}
      inMasterEntry={session.isPlatformAdmin}
      memberSlotsLeft={memberQuota.remaining}
      memberSlotsUsed={memberQuota.used}
      memberSlotsLimit={memberQuota.limit}
      pipelines={pipelines}
      pipelineAccess={pipelineAccess}
    />
  )
}
