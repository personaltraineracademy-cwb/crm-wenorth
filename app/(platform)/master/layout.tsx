import type { Metadata } from 'next'
import { PipeFlowLogo } from '@/components/layout/PipeFlowLogo'
import { ThemeToggle } from '@/components/layout/ThemeToggle'
import { getMasterViewer, requireMaster } from '@/components/platform/master-access'
import { OpenEntryNotice } from '@/components/platform/OpenEntryNotice'
import { SignOutButton } from '@/components/platform/SignOutButton'

export async function generateMetadata(): Promise<Metadata> {
  // O título só existe para o mestre: o 404 não pode revelar o painel.
  const viewer = await getMasterViewer()
  return viewer.isMaster ? { title: 'Painel mestre', robots: { index: false } } : {}
}

export default async function MasterLayout({ children }: { children: React.ReactNode }) {
  const { supabase, email } = await requireMaster()

  // Entrada ainda aberta: enquanto ela vale, o mestre consegue ler o nome da conta.
  const { data: activeId } = await supabase.rpc('platform_active_workspace')
  let openAccountName: string | null = null
  if (activeId) {
    const { data } = await supabase.from('workspaces').select('name').eq('id', activeId).maybeSingle()
    openAccountName = data?.name ?? 'de um cliente'
  }

  return (
    <div className="min-h-screen bg-bunker text-geyser">
      <header className="border-b border-line/10 bg-surface">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 lg:px-8">
          {/* No celular só a marca, para título, tema e sair caberem em uma linha. */}
          <div className="sm:hidden"><PipeFlowLogo compact /></div>
          <div className="hidden sm:block"><PipeFlowLogo /></div>
          <h1 className="border-l border-line/10 pl-4 text-base font-bold tracking-tight text-heading sm:text-lg">
            Painel mestre
          </h1>
          <div className="ml-auto flex min-w-0 items-center gap-1 sm:gap-2">
            <span className="hidden truncate text-xs text-slate md:block">{email}</span>
            <ThemeToggle compact />
            <SignOutButton />
          </div>
          <span className="w-full truncate text-xs text-slate md:hidden">{email}</span>
        </div>
      </header>

      <main className="mx-auto flex max-w-[1440px] flex-col gap-5 px-4 py-5 lg:px-8 lg:py-8">
        {activeId && openAccountName && <OpenEntryNotice workspaceId={activeId} workspaceName={openAccountName} />}
        {children}
      </main>
    </div>
  )
}
