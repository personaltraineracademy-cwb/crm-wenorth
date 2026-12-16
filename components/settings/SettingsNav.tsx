'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import {
  Bell,
  Code2,
  CreditCard,
  Database,
  Lock,
  Megaphone,
  MessageSquare,
  Sliders,
  Tag,
  User,
  Users,
} from 'lucide-react'
import { cn } from '@/lib/utils'

/**
 * access:
 *  - 'all'      → qualquer pessoa do workspace usa.
 *  - 'readonly' → Membro abre só para consulta (a tela mostra o aviso).
 *  - 'admin'    → só administradores; para Membro aparece como restrito.
 */
type NavItem = {
  href: string
  icon: React.ElementType
  label: string
  access: 'all' | 'readonly' | 'admin'
}

const groups: { label: string; items: NavItem[] }[] = [
  {
    label: 'Conta',
    items: [
      { href: '/settings/account', icon: User, label: 'Perfil', access: 'all' },
      { href: '/settings/notifications', icon: Bell, label: 'Notificações', access: 'all' },
    ],
  },
  {
    label: 'Workspace',
    items: [
      { href: '/settings/workspace', icon: Users, label: 'Membros e geral', access: 'readonly' },
      { href: '/settings/billing', icon: CreditCard, label: 'Faturamento', access: 'admin' },
    ],
  },
  {
    label: 'Personalização',
    items: [
      { href: '/settings/custom-fields', icon: Sliders, label: 'Campos personalizados', access: 'admin' },
      { href: '/settings/tags', icon: Tag, label: 'Etiquetas', access: 'admin' },
    ],
  },
  {
    label: 'Integrações',
    items: [
      { href: '/settings/channels', icon: MessageSquare, label: 'Canais de mensagens', access: 'admin' },
      // "Modelos do WhatsApp" volta quando o WhatsApp oficial sair do "Em breve":
      // hoje o item levava a uma tela que pede um canal impossível de conectar.
      { href: '/settings/meta-ads', icon: Megaphone, label: 'Meta Ads', access: 'readonly' },
      { href: '/settings/developers', icon: Code2, label: 'Desenvolvedores', access: 'admin' },
    ],
  },
  {
    label: 'Dados',
    items: [
      { href: '/settings/data', icon: Database, label: 'Importar e exportar', access: 'admin' },
    ],
  },
]

interface SettingsNavProps {
  /** Papel lido no servidor (layout de Configurações). */
  isAdmin: boolean
  /** 'sidebar' = coluna lateral (telas grandes); 'tabs' = abas roláveis (celular/tablet). */
  variant?: 'sidebar' | 'tabs'
}

export function SettingsNav({ isAdmin, variant = 'sidebar' }: SettingsNavProps) {
  const pathname = usePathname()

  function isActive(href: string) {
    if (href === '/settings/channels') return pathname === href
    return pathname === href || pathname.startsWith(href + '/')
  }

  function isRestricted(item: NavItem) {
    return !isAdmin && item.access === 'admin'
  }

  if (variant === 'tabs') {
    // No celular, Membro vê só o que pode abrir (o restrito fica de fora para não poluir).
    const items = groups.flatMap((g) => g.items).filter((item) => !isRestricted(item))
    return (
      <nav aria-label="Seções das configurações" className="-mx-5 overflow-x-auto px-5 scrollbar-none">
        <ul className="flex w-max gap-1.5 pb-1">
          {items.map((item) => {
            const active = isActive(item.href)
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex h-9 items-center gap-2 whitespace-nowrap rounded-xl px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-light/60',
                    active ? 'text-brand-light' : 'text-slate hover:text-geyser'
                  )}
                  style={active
                    ? { background: 'rgb(var(--pf-brand-light)/0.10)', border: '1px solid rgb(var(--pf-brand-light)/0.16)' }
                    : { background: 'rgb(var(--pf-line)/0.04)', border: '1px solid rgb(var(--pf-line)/0.08)' }}
                >
                  <item.icon className="h-4 w-4 shrink-0" aria-hidden />
                  {item.label}
                </Link>
              </li>
            )
          })}
        </ul>
      </nav>
    )
  }

  return (
    <nav aria-label="Seções das configurações" className="flex w-[220px] shrink-0 flex-col gap-6">
      {groups.map((group) => (
        <div key={group.label} className="flex flex-col gap-0.5">
          <p className="mb-1.5 px-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate">
            {group.label}
          </p>
          {group.items.map((item) => {
            const active = isActive(item.href)

            if (isRestricted(item)) {
              return (
                <div
                  key={item.href}
                  aria-disabled="true"
                  title="Disponível só para administradores"
                  className="flex h-9 cursor-not-allowed items-center gap-2.5 rounded-xl px-3 text-sm font-medium text-slate/80"
                >
                  <item.icon className="h-4 w-4 shrink-0" aria-hidden />
                  <span className="truncate">{item.label}</span>
                  <Lock className="ml-auto h-3.5 w-3.5 shrink-0" aria-hidden />
                  <span className="sr-only">(só administradores)</span>
                </div>
              )
            }

            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'group relative flex h-9 items-center gap-2.5 rounded-xl px-3 text-sm font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-light/60',
                  active ? 'text-brand-light' : 'text-slate hover:text-geyser'
                )}
                style={active ? {
                  background: 'rgb(var(--pf-brand-light)/0.10)',
                  border: '1px solid rgb(var(--pf-brand-light)/0.16)',
                } : undefined}
              >
                {!active && (
                  <span
                    className="absolute inset-0 rounded-xl opacity-0 transition-opacity duration-150 group-hover:opacity-100"
                    style={{ background: 'rgb(var(--pf-line)/0.05)' }}
                  />
                )}
                {active && (
                  <span className="absolute left-0 inset-y-1.5 w-[3px] rounded-full bg-canary" />
                )}
                <item.icon
                  className={cn(
                    'relative h-4 w-4 shrink-0',
                    active ? 'text-brand-light' : 'text-slate group-hover:text-geyser'
                  )}
                />
                <span className="relative truncate">{item.label}</span>
                {!isAdmin && item.access === 'readonly' && (
                  <span className="relative ml-auto text-[10px] text-slate">consulta</span>
                )}
              </Link>
            )
          })}
        </div>
      ))}
      {!isAdmin && (
        <p className="flex items-start gap-2 px-3 text-xs text-slate">
          <Lock className="mt-0.5 h-3 w-3 shrink-0" aria-hidden />
          Itens com cadeado são só para administradores.
        </p>
      )}
    </nav>
  )
}
