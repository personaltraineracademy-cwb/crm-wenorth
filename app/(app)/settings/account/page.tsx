import { redirect } from 'next/navigation'
import { getProfile } from '@/lib/actions/profile'
import { AccountSettingsClient } from './AccountSettingsClient'

export const metadata = { title: 'Perfil' }

export default async function AccountSettingsPage() {
  const result = await getProfile()
  if (!result) redirect(`/login?next=${encodeURIComponent('/settings/account')}`)

  return (
    <AccountSettingsClient
      profile={result.profile}
      email={result.email}
    />
  )
}
