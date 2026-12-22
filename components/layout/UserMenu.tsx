'use client'

import { useRouter } from 'next/navigation'
import { LogOut, Settings, ShieldCheck, UserRound } from 'lucide-react'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { signOut } from '@/lib/actions/auth'

interface UserMenuProps {
  user: { name: string; email: string } | null
  /** Menu lateral recolhido: só o avatar. */
  compact?: boolean
  /** Login mestre: mostra o atalho para o painel mestre. */
  isMaster?: boolean
}

function getInitials(name: string): string {
  return name
    .replace(/[^A-Za-z0-9À-ÖØ-öø-ÿ\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0] ?? '')
    .join('')
    .toUpperCase()
}

export function UserMenu({ user, compact = false, isMaster = false }: UserMenuProps) {
  const router = useRouter()
  const displayName = user?.name ?? 'Usuário'
  const displayEmail = user?.email ?? ''
  const initials = getInitials(displayName)

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Menu da conta de ${displayName}`}
        title={compact ? displayName : undefined}
        className={
          compact
            ? 'flex h-10 w-full items-center justify-center rounded-xl transition-all duration-200 hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-light/60'
            : 'flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left transition-all duration-200 hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-light/60'
        }
      >
        <Avatar size="sm" className="flex-shrink-0">
          <AvatarFallback
            className="text-[11px] font-bold text-bunker"
            style={{ background: '#0e5a3c', color: '#ffffff' }}
          >
            {initials}
          </AvatarFallback>
        </Avatar>
        {!compact && (
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-medium text-[rgb(var(--pf-heading))]">{displayName}</p>
            <p className="truncate text-[11px] text-slate">{displayEmail}</p>
          </div>
        )}
      </DropdownMenuTrigger>

      <DropdownMenuContent align="start" side={compact ? 'right' : 'top'} sideOffset={6} className="w-52">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate">
            Minha conta
          </DropdownMenuLabel>
          <DropdownMenuItem className="gap-2.5 py-2 text-sm" onClick={() => router.push('/settings/account')}>
            <UserRound className="h-4 w-4 text-slate" />
            <span>Perfil</span>
          </DropdownMenuItem>
          <DropdownMenuItem className="gap-2.5 py-2 text-sm" onClick={() => router.push('/settings/workspace')}>
            <Settings className="h-4 w-4 text-slate" />
            <span>Configurações</span>
          </DropdownMenuItem>
          {isMaster && (
            <DropdownMenuItem className="gap-2.5 py-2 text-sm" onClick={() => router.push('/master')}>
              <ShieldCheck className="h-4 w-4 text-slate" />
              <span>Painel mestre</span>
            </DropdownMenuItem>
          )}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          className="gap-2.5 py-2 text-sm text-danger focus:text-danger"
          onClick={() => signOut()}
        >
          <LogOut className="h-4 w-4" />
          <span>Sair</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
