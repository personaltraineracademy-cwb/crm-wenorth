'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import {
  CalendarDays,
  ChevronRight,
  Columns3,
  LayoutDashboard,
  MessageSquare,
  Plus,
  Settings,
  Users,
} from 'lucide-react'
import { PipelineSettingsModal } from '@/components/pipeline/PipelineSettingsModal'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'

const mainNavItems = [
  { href: '/dashboard', icon: LayoutDashboard, label: 'Dashboard' },
  { href: '/inbox', icon: MessageSquare, label: 'Caixa de entrada', badge: true },
  { href: '/leads', icon: Users, label: 'Leads' },
  { href: '/calendar', icon: CalendarDays, label: 'Calendário' },
]

const settingsNavItems = [
  { href: '/settings/account', icon: Settings, label: 'Configurações' },
]

interface SidebarNavProps {
  onItemClick?: () => void
  pipelines?: { id: string; name: string }[]
  inboxUnreadCount?: number
  /** Modo rail (sidebar colapsada): só ícones, com tooltip nativo. */
  collapsed?: boolean
  /** Papel lido no servidor: só admin cria funil. */
  isAdmin?: boolean
}

export function SidebarNav({ onItemClick, pipelines = [], inboxUnreadCount = 0, collapsed = false, isAdmin = false }: SidebarNavProps) {
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const router = useRouter()
  const [pipelinesExpanded, setPipelinesExpanded] = useState(pathname === '/pipeline')
  const [createModalOpen, setCreateModalOpen] = useState(false)

  const activePipelineId = searchParams.get('id') || pipelines[0]?.id

  useEffect(() => {
    if (pathname === '/pipeline') {
      setPipelinesExpanded(true)
    }
  }, [pathname])

  function isActive(href: string) {
    if (href === '/dashboard') return pathname === href
    // "Configurações" leva ao perfil, mas fica marcado em qualquer tela de /settings.
    if (href.startsWith('/settings')) return pathname === '/settings' || pathname.startsWith('/settings/')
    return pathname === href || pathname.startsWith(href + '/')
  }
  const pipelineActive = pathname === '/pipeline'
  const focusRing = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-light/60'

  function renderLink(item: { href: string; icon: React.ElementType; label: string; badge?: boolean }) {
    const active = isActive(item.href)

    return (
      <Link
        key={item.href}
        href={item.href}
        onClick={onItemClick}
        title={collapsed ? item.label : undefined}
        aria-label={collapsed ? (item.badge && inboxUnreadCount > 0 ? `${item.label} (${inboxUnreadCount} não lidas)` : item.label) : undefined}
        aria-current={active ? 'page' : undefined}
        className={cn(
          'group relative flex items-center rounded-xl font-medium transition-all duration-200 ease-out',
          focusRing,
          collapsed ? 'justify-center px-0' : 'gap-3 px-3',
          active
            ? 'text-brand-light'
            : 'text-slate hover:text-geyser'
        )}
        style={{
          height: 'var(--nav-h)',
          fontSize: 'var(--nav-font)',
          ...(active ? {
            background: 'rgb(var(--pf-brand-light)/0.10)',
            border: '1px solid rgb(var(--pf-brand-light)/0.18)',
          } : {}),
        }}
      >
        {!active && (
          <span
            className="absolute inset-0 rounded-xl opacity-0 transition-opacity duration-200 group-hover:opacity-100"
            style={{ background: 'rgb(var(--pf-line)/0.05)' }}
          />
        )}
        {active && !collapsed && (
          <span className="absolute left-0 inset-y-2.5 w-[3px] rounded-full bg-canary" />
        )}
        <span className="relative flex-shrink-0">
          <item.icon
            className={cn(
              'transition-colors',
              active ? 'text-brand-light' : 'text-slate group-hover:text-geyser'
            )}
            style={{ width: 'var(--nav-icon)', height: 'var(--nav-icon)' }}
          />
          {/* No modo colapsado o badge vira um ponto sobre o ícone */}
          {collapsed && item.badge && inboxUnreadCount > 0 && (
            <span className="absolute -right-1 -top-1 h-2 w-2 rounded-full bg-red-500" />
          )}
        </span>
        {!collapsed && <span className="relative truncate">{item.label}</span>}
        {!collapsed && item.badge && inboxUnreadCount > 0 && (
          <Badge
            aria-label={`${inboxUnreadCount} não lidas`} className="ml-auto flex h-5 min-w-[20px] px-1 items-center justify-center rounded-full bg-red-500 hover:bg-red-600 text-white border-0 text-[10px] font-bold">
            {inboxUnreadCount > 99 ? '99+' : inboxUnreadCount}
          </Badge>
        )}
      </Link>
    )
  }

  if (collapsed) {
    return (
      <nav className="flex flex-col px-3" style={{ gap: 'var(--nav-gap)' }}>
        {mainNavItems.map(renderLink)}

        {/* Funis (rail): ícone único que navega para o funil */}
        <button
          type="button"
          title="Funis de vendas"
          aria-label="Funis de vendas"
          aria-current={pipelineActive ? 'page' : undefined}
          onClick={() => {
            router.push('/pipeline' + (pipelines[0] ? `?id=${pipelines[0].id}` : ''))
            onItemClick?.()
          }}
          className={cn(
            'group relative flex w-full items-center justify-center rounded-xl font-medium transition-all duration-200 ease-out',
            focusRing,
            pathname === '/pipeline' ? 'text-brand-light' : 'text-slate hover:text-geyser'
          )}
          style={{
            height: 'var(--nav-h)',
            fontSize: 'var(--nav-font)',
            ...(pathname === '/pipeline' ? {
              background: 'rgb(var(--pf-brand-light)/0.10)',
              border: '1px solid rgb(var(--pf-brand-light)/0.18)',
            } : {}),
          }}
        >
          <Columns3 style={{ width: 'var(--nav-icon)', height: 'var(--nav-icon)' }} />
        </button>

        <div className="mx-auto my-3 h-px w-8" style={{ background: 'rgb(var(--pf-line)/0.10)' }} />

        {settingsNavItems.map(renderLink)}
      </nav>
    )
  }

  return (
    <nav className="flex flex-col px-3" style={{ gap: 'var(--nav-gap)' }}>
      {mainNavItems.map(renderLink)}

      {/* Funis section */}
      <div className="flex flex-col">
        <button
          type="button"
          onClick={() => {
            if (pathname !== '/pipeline') {
              router.push('/pipeline' + (pipelines[0] ? `?id=${pipelines[0].id}` : ''))
              setPipelinesExpanded(true)
              onItemClick?.()
            } else {
              setPipelinesExpanded((expanded) => !expanded)
            }
          }}
          aria-expanded={pipelinesExpanded}
          aria-controls="sidebar-pipelines"
          className={cn(
            'group relative flex w-full items-center justify-between rounded-xl px-3 font-medium transition-all duration-200 ease-out',
            focusRing,
            pathname === '/pipeline' ? 'text-brand-light' : 'text-slate hover:text-geyser'
          )}
          style={{
            height: 'var(--nav-h)',
            fontSize: 'var(--nav-font)',
            ...(pathname === '/pipeline' ? {
              background: 'rgb(var(--pf-brand-light)/0.10)',
              border: '1px solid rgb(var(--pf-brand-light)/0.18)',
            } : {}),
          }}
        >
          {pathname !== '/pipeline' && (
            <span
              className="absolute inset-0 rounded-xl opacity-0 transition-opacity duration-200 group-hover:opacity-100"
              style={{ background: 'rgb(var(--pf-line)/0.05)' }}
            />
          )}
          <div className="relative flex min-w-0 items-center gap-3">
            {pathname === '/pipeline' && (
              <span className="absolute -left-3 inset-y-[-10px] w-[3px] rounded-full bg-canary" />
            )}
            <Columns3
              className={cn(
                'flex-shrink-0 transition-colors',
                pathname === '/pipeline' ? 'text-brand-light' : 'text-slate group-hover:text-geyser'
              )}
              style={{ width: 'var(--nav-icon)', height: 'var(--nav-icon)' }}
            />
            <span className="truncate">Funis de vendas</span>
          </div>
          <ChevronRight
            className={cn(
              'relative h-4 w-4 shrink-0 transition-transform duration-200',
              pipelinesExpanded && 'rotate-90',
              pathname === '/pipeline' ? 'text-brand-light' : 'text-slate group-hover:text-geyser'
            )}
          />
        </button>

        {pipelinesExpanded && (
          <div id="sidebar-pipelines" className="mb-1 mt-0.5 flex flex-col gap-0.5 pl-[42px] pr-2">
            {pipelines.map((pipeline) => {
              const isActivePipeline = pathname === '/pipeline' && activePipelineId === pipeline.id

              return (
                <Link
                  key={pipeline.id}
                  href={`/pipeline?id=${pipeline.id}`}
                  onClick={onItemClick}
                  aria-current={isActivePipeline ? 'page' : undefined}
                  className={cn(
                    'truncate rounded-lg px-3 py-2 text-xs font-medium transition-colors duration-150',
                    focusRing,
                    isActivePipeline
                      ? 'text-geyser'
                      : 'text-slate hover:text-geyser'
                  )}
                  style={isActivePipeline ? { background: 'rgb(var(--pf-line)/0.07)' } : undefined}
                >
                  {pipeline.name}
                </Link>
              )
            })}

            {pipelines.length === 0 && (
              <p className="px-3 py-2 text-xs text-slate">
                {isAdmin ? 'Nenhum funil criado ainda.' : 'Nenhum funil liberado para você ainda.'}
              </p>
            )}

            {isAdmin && (
              <button
                type="button"
                onClick={() => setCreateModalOpen(true)}
                className={cn('flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-slate transition-colors hover:text-geyser', focusRing)}
              >
                <Plus className="h-3.5 w-3.5" />
                Criar novo funil
              </button>
            )}
          </div>
        )}
      </div>

      {/* Settings section */}
      <div className="mb-1.5 mt-5 px-3">
        <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate">
          Configurações
        </span>
      </div>

      {settingsNavItems.map(renderLink)}

      {isAdmin && (
      <PipelineSettingsModal
        open={createModalOpen}
        onOpenChange={setCreateModalOpen}
        pipeline={null}
        onSaveSuccess={() => router.refresh()}
      />
      )}
    </nav>
  )
}
