'use server'

import { revalidatePath } from 'next/cache'
import { EVENT_TYPES } from '@/lib/constants/notifications'
import type { EventTypeKey } from '@/lib/constants/notifications'
import { requireMember } from '@/lib/auth/guards'
import { toUserMessage } from '@/lib/utils/errors'

/**
 * Sem linha gravada = e-mail ligado (o padrão da coluna email_enabled também é true).
 * O cron de lembretes precisa seguir a mesma regra (ver relatório F2, pedido à área B).
 */
function buildDefaults(): Record<EventTypeKey, boolean> {
  const prefs = {} as Record<EventTypeKey, boolean>
  for (const event of EVENT_TYPES) prefs[event.key] = true
  return prefs
}

function isEventTypeKey(value: unknown): value is EventTypeKey {
  return EVENT_TYPES.some((e) => e.key === value)
}

export async function getNotificationPreferences(): Promise<Record<EventTypeKey, boolean>> {
  const prefs = buildDefaults()
  const guard = await requireMember()
  if (!guard.ok) return prefs
  const { supabase, userId, workspaceId } = guard.ctx

  const { data } = await supabase
    .from('notification_preferences')
    .select('event_type, email_enabled')
    .eq('user_id', userId)
    .eq('workspace_id', workspaceId)

  for (const row of data ?? []) {
    if (isEventTypeKey(row.event_type)) prefs[row.event_type] = row.email_enabled
  }
  return prefs
}

export async function updateNotificationPreference({
  eventType,
  emailEnabled,
}: {
  eventType: EventTypeKey
  emailEnabled: boolean
}): Promise<{ error: string | null }> {
  if (!isEventTypeKey(eventType) || typeof emailEnabled !== 'boolean') {
    return { error: 'Preferência inválida.' }
  }

  const guard = await requireMember()
  if (!guard.ok) return { error: guard.error }
  const { supabase, userId, workspaceId } = guard.ctx

  const { error } = await supabase
    .from('notification_preferences')
    .upsert(
      {
        user_id: userId,
        workspace_id: workspaceId,
        event_type: eventType,
        email_enabled: emailEnabled,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id,workspace_id,event_type' }
    )

  if (error) return { error: toUserMessage(error, 'Não foi possível salvar a preferência.') }

  revalidatePath('/settings/notifications')
  return { error: null }
}
