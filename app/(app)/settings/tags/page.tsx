import { redirect } from 'next/navigation'
import { getSessionContext, NOT_AUTHENTICATED } from '@/lib/auth/guards'
import { getTags } from '@/lib/actions/tags'
import { TagsManager } from '@/components/settings/TagsManager'

export const metadata = { title: 'Etiquetas' }

export default async function TagsSettingsPage() {
  const session = await getSessionContext()
  if ('error' in session) redirect(session.error === NOT_AUTHENTICATED ? '/login' : '/onboarding')

  const tags = await getTags()

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-[20px] font-semibold tracking-[-0.02em] text-[rgb(var(--pf-heading))]">Etiquetas</h1>
        <p className="mt-1 text-sm text-slate">
          Organize os negócios com etiquetas coloridas para facilitar a categorização e a filtragem no funil.
        </p>
      </div>

      <TagsManager initialTags={tags} isAdmin={session.isAdmin} />
    </div>
  )
}
