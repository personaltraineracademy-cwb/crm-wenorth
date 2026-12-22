'use client'

import { Suspense, useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'
import { Menu, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { CommandPalette } from './CommandPalette'
import { SidebarNav } from './SidebarNav'
import { WorkspaceSwitcher, type WorkspaceItem } from './WorkspaceSwitcher'
import { UserMenu } from './UserMenu'
import { PipeFlowLogo } from './PipeFlowLogo'
import { NotificationBell } from './NotificationBell'
import { ThemeToggle } from './ThemeToggle'
import type { InboxNotification } from '@/lib/actions/inbox'


interface HeaderProps {
  workspaces: WorkspaceItem[]
  currentWorkspaceId: string
  user: { name: string; email: string } | null
  initialNotifications: InboxNotification[]
  initialUnreadCount: number
  pipelines: { id: string; name: string }[]
  inboxUnreadCount: number
  /** Papel lido no servidor: só admin vê "Criar novo funil". */
  isAdmin: boolean
  /** O login é o mestre (equipe do CRM). */
  isMaster: boolean
  /** Está dentro da conta de um cliente pelo login mestre. */
  inMasterEntry: boolean
}

export function Header({
  workspaces,
  currentWorkspaceId,
  user,
  initialNotifications,
  initialUnreadCount,
  pipelines,
  inboxUnreadCount,
  isAdmin,
  isMaster,
  inMasterEntry,
}: HeaderProps) {
  const [mobileOpen, setMobileOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const pathname = usePathname()

  // Qualquer navegação (menu da conta, troca de workspace) fecha o menu do celular.
  useEffect(() => {
    setMobileOpen(false)
  }, [pathname])


  return (
    <>
      {/* Mobile-only header — hidden on desktop (lg+) */}
      <header
        className="sticky top-0 z-40 flex h-[52px] flex-shrink-0 items-center gap-3 px-4 lg:hidden"
        style={{
          background: 'rgb(var(--pf-bunker) / 0.92)',
          backdropFilter: 'blur(16px)',
          WebkitBackdropFilter: 'blur(16px)',
          borderBottom: '1px solid rgb(var(--pf-line)/0.08)',
        }}
      >
        {/* Hamburger */}
        <Button
          variant="ghost"
          size="icon"
          className="h-9 w-9 flex-shrink-0 rounded-xl text-slate hover:text-geyser focus-visible:ring-2 focus-visible:ring-brand-light/60"
          style={{ background: 'rgb(var(--pf-line)/0.05)' }}
          onClick={() => setMobileOpen(true)}
          aria-label="Abrir menu"
        >
          <Menu className="h-[18px] w-[18px]" />
        </Button>

        {/* App name */}
        <span className="text-[15px] font-bold text-[rgb(var(--pf-heading))] tracking-tight">WeNorth CRM</span>

        <div className="flex-1" />

        {/* Search icon */}
        <Button
          variant="ghost"
          size="icon"
          className="h-9 w-9 flex-shrink-0 rounded-xl text-slate hover:text-geyser focus-visible:ring-2 focus-visible:ring-brand-light/60"
          style={{ background: 'rgb(var(--pf-line)/0.05)' }}
          onClick={() => setSearchOpen(true)}
          aria-label="Buscar"
        >
          <Search className="h-[18px] w-[18px]" />
        </Button>

        {/* Bell (mobile) */}
        <ThemeToggle compact />
        <NotificationBell
          initialNotifications={initialNotifications}
          initialUnreadCount={initialUnreadCount}
        />
      </header>

      {/* Busca global */}
      <CommandPalette open={searchOpen} onOpenChange={setSearchOpen} />

      {/* Mobile sheet */}
      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent
          side="left"
          showCloseButton={false}
          className="flex w-[272px] flex-col gap-0 bg-bunker p-0"
          style={{ borderRight: '1px solid rgb(var(--pf-line)/0.08)' }}
        >
          <SheetHeader
            className="flex h-[72px] flex-row items-center px-5 py-0"
            style={{ borderBottom: '1px solid rgb(var(--pf-line)/0.08)' }}
          >
            <PipeFlowLogo variant="sidebar" />
            <SheetTitle className="sr-only">Menu de navegação</SheetTitle>
          </SheetHeader>

          <div className="flex flex-1 flex-col overflow-hidden">
            <div className="flex-1 overflow-y-auto py-4 scrollbar-none">
              <Suspense fallback={null}>
                <SidebarNav
                  onItemClick={() => setMobileOpen(false)}
                  pipelines={pipelines}
                  inboxUnreadCount={inboxUnreadCount}
                  isAdmin={isAdmin}
                />
              </Suspense>
            </div>

            <div className="flex-shrink-0 space-y-1 p-3" style={{ borderTop: '1px solid rgb(var(--pf-line)/0.08)' }}>
              <WorkspaceSwitcher
                workspaces={workspaces}
                currentWorkspaceId={currentWorkspaceId}
                isMaster={isMaster}
                inMasterEntry={inMasterEntry}
              />
              <div className="my-1.5 h-px" style={{ background: 'rgb(var(--pf-line)/0.07)' }} />
              <UserMenu user={user} isMaster={isMaster} />
            </div>
          </div>
        </SheetContent>
      </Sheet>
    </>
  )
}
