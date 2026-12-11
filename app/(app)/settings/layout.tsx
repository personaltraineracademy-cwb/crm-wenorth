import { getSessionContext } from '@/lib/auth/guards'
import { SettingsNav } from '@/components/settings/SettingsNav'

export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  // O papel vem do servidor: Membro vê como restrito o que só administradores usam.
  const session = await getSessionContext()
  const isAdmin = !('error' in session) && session.isAdmin

  return (
    <div className="flex min-h-full flex-col gap-5 lg:flex-row lg:gap-8">
      {/* Celular e tablet: abas roláveis no topo */}
      <div className="lg:hidden">
        <SettingsNav isAdmin={isAdmin} variant="tabs" />
      </div>
      <aside className="hidden lg:block">
        <div className="sticky top-0">
          <SettingsNav isAdmin={isAdmin} />
        </div>
      </aside>
      <div className="min-w-0 flex-1">
        {children}
      </div>
    </div>
  )
}
