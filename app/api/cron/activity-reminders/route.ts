import { NextResponse } from 'next/server'
import { isAuthorizedCronRequest } from '@/lib/cron/auth'
import { createServiceClient } from '@/lib/supabase/service'
import { fetchByIds } from '@/lib/supabase/fetch-all'

export const runtime = 'nodejs'
export const maxDuration = 60

/** Quantos lembretes por execução. */
const BATCH_SIZE = 200
/** Lembrete vencido há mais que isto e nunca avisado é descartado sem aviso. */
const GIVE_UP_AFTER_MS = 24 * 60 * 60 * 1000

/**
 * Avisa no sino os lembretes de atividade vencidos:
 *  - só atividade pendente de negócio aberto e com responsável (o resto é
 *    marcado como tratado, sem aviso);
 *  - um aviso por lembrete, mesmo que a execução se repita;
 *  - só marca como enviado depois que o aviso foi gravado.
 */
export async function GET(request: Request) {
  if (!isAuthorizedCronRequest(request)) {
    return NextResponse.json({ error: 'Não autorizado.' }, { status: 401 })
  }

  const supabase = createServiceClient()
  const nowDate = new Date()
  const now = nowDate.toISOString()

  const { data: activities, error } = await supabase
    .from('deal_activities')
    .select('id, title, reminder_at, assigned_to, deal_id, workspace_id')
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
  const activityIds = activities.map((a) => a.id)

  const [dealsRes, notifiedRes] = await Promise.all([
    fetchByIds(dealIds, (ids, from, to) =>
      supabase.from('deals').select('id, title, lead_id, status').in('id', ids).order('id').range(from, to)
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

  const lookupError = [dealsRes, notifiedRes].find((r) => r.error)
  if (lookupError) {
    console.error('[cron/activity-reminders] dados complementares:', lookupError.error)
    return NextResponse.json({ error: 'Falha ao consultar os lembretes.' }, { status: 500 })
  }

  const dealMap = new Map(dealsRes.data.map((d) => [d.id, d]))
  const notifiedAt = new Map<string, number>()
  for (const n of notifiedRes.data) {
    if (!n.related_activity_id) continue
    const t = new Date(n.created_at).getTime()
    notifiedAt.set(n.related_activity_id, Math.max(t, notifiedAt.get(n.related_activity_id) ?? 0))
  }

  const leadIds = dealsRes.data.map((d) => d.lead_id).filter((v): v is string => Boolean(v))
  const leadsRes = await fetchByIds(leadIds, (ids, from, to) =>
    supabase.from('leads').select('id, name').in('id', ids).order('id').range(from, to)
  )
  const leadMap = new Map(leadsRes.data.map((l) => [l.id, l.name]))

  let processed = 0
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
      // por exemplo): avisar agora só gera uma enxurrada de avisos velhos.
      if (!notifiedAt.has(activity.id) && nowDate.getTime() - reminderMs > GIVE_UP_AFTER_MS) {
        if (await markSent(activity.id)) skipped++
        continue
      }

      // Aviso no sino (uma vez só, mesmo se a marcação falhar e a execução se repetir).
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

      if (await markSent(activity.id)) processed++
    } catch (err) {
      errors.push(`atividade ${activity.id}: ${String(err)}`)
    }
  }

  console.log(`[cron/activity-reminders] processed=${processed} skipped=${skipped} errors=${errors.length}`)
  if (errors.length > 0) console.error('[cron/activity-reminders] erros:', errors)

  return NextResponse.json({ processed, skipped, errors: errors.length })
}
