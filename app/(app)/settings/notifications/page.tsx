import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { getNotificationPreferences } from '@/lib/actions/notifications'
import { NotificationPreferences } from '@/components/settings/NotificationPreferences'

export const metadata = { title: 'Notificações' }

export default async function NotificationsSettingsPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login?next=/settings/notifications')

  const preferences = await getNotificationPreferences()

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-[20px] font-semibold tracking-[-0.02em] text-[rgb(var(--pf-heading))]">
          Notificações
        </h1>
        <p className="mt-1 text-sm text-slate">
          Escolha quais avisos você quer receber por e-mail.
        </p>
      </div>

      <NotificationPreferences preferences={preferences} />
    </div>
  )
}
