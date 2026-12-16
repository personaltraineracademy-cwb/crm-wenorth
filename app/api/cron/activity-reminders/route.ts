import { NextResponse } from 'next/server'
import { isAuthorizedCronRequest } from '@/lib/cron/auth'
import { sendReminderEmail } from '@/lib/resend/reminder'
import { createServiceClient } from '@/lib/supabase/service'
import { fetchByIds } from '@/lib/supabase/fetch-all'
import { normalizeLocale } from '@/lib/utils/locale'
import { getAppUrl } from '@/lib/app-url'

export const runtime = 'nodejs'
export const maxDuration = 60

/** Quantos lembretes por execução. */
const BATCH_SIZE = 200
/** Depois deste tempo, um e-mail que continua falhando é abandonado (para não tentar para sempre). */
const GIVE_UP_AFTER_MS = 24 * 60 * 60 * 1000

/**
 * Envia os lembretes de atividade vencidos:
 *  - só para atividade pendente de negócio aberto (concluída ou de negócio
 *    fechado é marcada como tratada, sem aviso);
 *  - aviso no sino + e-mail (e-mail ligado por padrão; só não sai para quem
 *    desligou nas preferências);
 *  - data no fuso e valor na moeda do workspace;
 *  - só marca como enviado quando o aviso foi gravado e o e-mail (se devido)
 *    saiu. Falha de e-mail tenta de novo na próxima execução, sem repetir o
 *    aviso do sino.
 */
export async function GET(request: Request) {
  if (!isAuthorizedCronRequest(request)) {
    return NextResponse.json({ error: 'Não autorizado.' }, { status: 401 })
  }

  const supabase = createServiceClient()
  const nowDate = new Date()
  const now = nowDate.toISOString()
  const appUrl = getAppUrl()

  const { data: activities, error } = await supabase
    .from('deal_activities')
    .select('id, title, activity_type, reminder_at, scheduled_start_at, due_date, assigned_to, deal_id, workspace_id')
    .lte('reminder_at', now)
    .is('reminder_sent_at', null)
    .is('completed_at', null)
    .not('reminder_at', 'is', null)
    .order('reminder_at', { ascending: true })
    .limit(BATCH_SIZE)

  if (error) {
    console.error('[cron/activity-reminders] consulta:', error.message)
    return NextResponse.json({ error: 'Falha ao consultar os lembretes.' }, { status: 500 })
  }

  if (!activities || activities.length === 0) {
    return NextResponse.json({ processed: 0 })
  }

  const dealIds = activities.map((a) => a.deal_id)
  const assigneeIds = Array.from(new Set(activities.map((a) => a.assigned_to).filter((v): v is string => Boolean(v))))
  const workspaceIds = Array.from(new Set(activities.map((a) => a.workspace_id)))
  const activityIds = activities.map((a) => a.id)

  const [dealsRes, workspacesRes, disabledRes, notifiedRes] = await Promise.all([
    fetchByIds(dealIds, (ids, from, to) =>
      supabase
        .from('deals')
        .select('id, title, lead_id, status, pipeline_id, value')
        .in('id', ids)
        .order('id')
        .range(from, to)
    ),
    fetchByIds(workspaceIds, (ids, from, to) =>
      supabase.from('workspaces').select('id, timezone, currency').in('id', ids).order('id').range(from, to)
    ),
    // E-mail é ligado por padrão: só quem tem a preferência DESLIGADA fica de fora.
    fetchByIds(assigneeIds, (ids, from, to) =>
      supabase
        .from('notification_preferences')
        .select('id, user_id, workspace_id')
        .eq('event_type', 'activity_reminder')
        .eq('email_enabled', false)
        .in('user_id', ids)
        .order('id')
        .range(from, to)
    ),
    fetchByIds(activityIds, (ids, from, to) =>
      supabase
        .from('notifications')
        .select('id, related_activity_id, created_at')
        .eq('event_type', 'activity_reminder')
        .in('related_activity_id', ids)
        .order('id')
        .range(from, to)
    ),
  ])

  const lookupError = [dealsRes, workspacesRes, disabledRes, notifiedRes].find((r) => r.error)
  if (lookupError) {
    console.error('[cron/activity-reminders] dados complementares:', lookupError.error)
    return NextResponse.json({ error: 'Falha ao consultar os lembretes.' }, { status: 500 })
  }

  const dealMap = new Map(dealsRes.data.map((d) => [d.id, d]))
  const localeMap = new Map(workspacesRes.data.map((w) => [w.id, normalizeLocale(w)]))
  const emailDisabled = new Set(disabledRes.data.map((p) => `${p.user_id}:${p.workspace_id}`))
  const notifiedAt = new Map<string, number>()
  for (const n of notifiedRes.data) {
    if (!n.related_activity_id) continue
    const t = new Date(n.created_at).getTime()
    notifiedAt.set(n.related_activity_id, Math.max(t, notifiedAt.get(n.related_activity_id) ?? 0))
  }

  const leadIds = dealsRes.data.map((d) => d.lead_id).filter((v): v is string => Boolean(v))
  const [leadsRes, ...userResponses] = await Promise.all([
    fetchByIds(leadIds, (ids, from, to) =>
      supabase.from('leads').select('id, name').in('id', ids).order('id').range(from, to)
    ),
    ...assigneeIds.map((id) => supabase.auth.admin.getUserById(id)),
  ])
  const leadMap = new Map(leadsRes.data.map((l) => [l.id, l.name]))
  const emailMap = new Map<string, string>()
  assigneeIds.forEach((id, index) => {
    const email = userResponses[index]?.data?.user?.email
    if (email) emailMap.set(id, email)
  })

  let processed = 0
  let emailsSent = 0
  let skipped = 0
  const errors: string[] = []

  async function markSent(activityId: string): Promise<boolean> {
    const { error: markError } = await supabase
      .from('deal_activities')
      .update({ reminder_sent_at: now })
      .eq('id', activityId)
      .is('reminder_sent_at', null)
    if (markError) {
      errors.push(`marcar ${activityId}: ${markError.message}`)
      return false
    }
    return true
  }

  for (const activity of activities) {
    try {
      const deal = dealMap.get(activity.deal_id)

      // Negócio fechado (ganho/perdido) ou sem responsável: nada a avisar.
      if (!deal || deal.status !== 'open' || !activity.assigned_to) {
        if (await markSent(activity.id)) skipped++
        continue
      }

      const leadName = deal.lead_id ? leadMap.get(deal.lead_id) ?? null : null
      const reminderMs = new Date(activity.reminder_at ?? now).getTime()

      // Lembrete vencido há mais de 24 h e nunca avisado (agendamento parado,
      // por exemplo): avisar agora só gera uma enxurrada de e-mails velhos.
      // Marca como tratado sem aviso.
      if (!notifiedAt.has(activity.id) && nowDate.getTime() - reminderMs > GIVE_UP_AFTER_MS) {
        if (await markSent(activity.id)) skipped++
        continue
      }

      // 1. Aviso no sino (uma vez só, mesmo se o e-mail precisar de nova tentativa).
      if ((notifiedAt.get(activity.id) ?? 0) < reminderMs) {
        const { error: notifError } = await supabase.from('notifications').insert({
          workspace_id: activity.workspace_id,
          user_id: activity.assigned_to,
          event_type: 'activity_reminder',
          title: `Lembrete: ${activity.title}`,
          body: `${deal.title}${leadName ? ` · ${leadName}` : ''}`,
          related_deal_id: activity.deal_id,
          related_activity_id: activity.id,
        })
        if (notifError) {
          errors.push(`aviso ${activity.id}: ${notifError.message}`)
          continue
        }
      }

      // 2. E-mail.
      const scheduledAt = activity.scheduled_start_at ?? activity.due_date ?? activity.reminder_at
      const email = emailMap.get(activity.assigned_to)
      const wantsEmail = !emailDisabled.has(`${activity.assigned_to}:${activity.workspace_id}`)

      if (wantsEmail && email && scheduledAt) {
        const locale = localeMap.get(activity.workspace_id) ?? normalizeLocale(null)
        const { error: emailError } = await sendReminderEmail({
          to: email,
          activityTitle: activity.title,
          activityType: activity.activity_type,
          dealTitle: deal.title,
          leadName,
          scheduledAt,
          appUrl,
          dealId: activity.deal_id,
          pipelineId: deal.pipeline_id,
          timezone: locale.timezone,
          currency: locale.currency,
          dealValue: deal.value,
        })

        if (emailError) {
          errors.push(`e-mail ${activity.id}: ${emailError}`)
          // Tenta de novo na próxima execução; desiste depois de 24 h.
          if (nowDate.getTime() - reminderMs < GIVE_UP_AFTER_MS) continue
          console.error(`[cron/activity-reminders] e-mail da atividade ${activity.id} abandonado após 24 h de falhas.`)
        } else {
          emailsSent++
        }
      }

      // 3. Só agora marca como enviado.
      if (await markSent(activity.id)) processed++
    } catch (err) {
      errors.push(`atividade ${activity.id}: ${String(err)}`)
    }
  }

  console.log(
    `[cron/activity-reminders] processed=${processed} emails=${emailsSent} skipped=${skipped} errors=${errors.length}`
  )
  if (errors.length > 0) console.error('[cron/activity-reminders] erros:', errors)

  return NextResponse.json({ processed, emailsSent, skipped, errors: errors.length })
}
