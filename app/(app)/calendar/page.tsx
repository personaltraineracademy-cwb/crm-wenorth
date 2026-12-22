import { redirect } from 'next/navigation'
import { getSessionContext, NOT_AUTHENTICATED } from '@/lib/auth/guards'
import { getWorkspaceLocaleById } from '@/lib/supabase/workspace-locale'
import { getCalendarActivities, getCalendarMembers } from '@/lib/actions/calendar'
import { addDays, startOfWeek, todayKey } from '@/lib/utils/locale'
import { CalendarView } from './CalendarView'

export default async function CalendarPage() {
  const ctx = await getSessionContext()
  if ('error' in ctx) redirect(ctx.error === NOT_AUTHENTICATED ? '/login' : '/onboarding')

  // "Hoje" e a semana inicial no fuso do workspace (o servidor roda em UTC).
  const { timezone } = await getWorkspaceLocaleById(ctx.workspaceId)
  const now = new Date()
  const today = todayKey(timezone, now)
  const weekStart = startOfWeek(today, 1)

  const [activitiesRes, membersRes] = await Promise.all([
    getCalendarActivities({
      from: weekStart,
      to: addDays(weekStart, 6),
      // O login mestre não é responsável por nada na conta: começa com todos.
      assignee: ctx.isPlatformAdmin ? 'all' : undefined,
    }),
    getCalendarMembers(),
  ])

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold text-foreground">Calendário</h1>
        <p className="mt-0.5 text-sm text-muted-foreground">
          {ctx.isAdmin
            ? 'Atividades e tarefas agendadas da equipe'
            : 'Suas atividades e as dos negócios que você acompanha'}
        </p>
      </div>

      <CalendarView
        initialDay={today}
        initialNow={now.toISOString()}
        initialActivities={activitiesRes.data ?? []}
        initialError={activitiesRes.error ?? null}
        initialTruncated={activitiesRes.truncated ?? false}
        members={membersRes.data ?? []}
        currentUserId={ctx.userId}
        isAdmin={ctx.isAdmin}
        inMasterEntry={ctx.isPlatformAdmin}
        defaultAssigneeId={ctx.defaultOwnerId}
      />
    </div>
  )
}
