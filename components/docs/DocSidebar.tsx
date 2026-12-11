'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { BookOpen, Key, Shield, List, Filter, AlertCircle, Gauge, Webhook, ArrowUpRight, Zap, Code, Home, Menu, ListOrdered } from 'lucide-react'

type NavLink = { label: string; href: string; icon: React.ElementType }
type NavGroup = { group: string; items: NavLink[] }
type NavItem = NavLink | NavGroup

const NAV_ITEMS: NavItem[] = [
  { label: 'Início', href: '/developers', icon: Home },
  {
    group: 'Guias',
    items: [
      { label: 'Autenticação', href: '/developers/docs/authentication', icon: Key },
      { label: 'Tokens de API', href: '/developers/docs/api-tokens', icon: Shield },
      { label: 'Escopos', href: '/developers/docs/scopes', icon: List },
      { label: 'Paginação', href: '/developers/docs/pagination', icon: ListOrdered },
      { label: 'Filtros', href: '/developers/docs/filtering', icon: Filter },
      { label: 'Erros', href: '/developers/docs/errors', icon: AlertCircle },
      { label: 'Limite de requisições', href: '/developers/docs/rate-limits', icon: Gauge },
    ],
  },
  {
    group: 'Integrações',
    items: [
      { label: 'Webhooks de saída', href: '/developers/docs/webhooks', icon: Webhook },
      { label: 'Captura de leads', href: '/developers/docs/inbound-leads', icon: ArrowUpRight },
      { label: 'Exemplos', href: '/developers/docs/examples', icon: Zap },
    ],
  },
  {
    group: 'Referência',
    items: [
      { label: 'Referência da API', href: '/developers/reference', icon: Code },
      { label: 'Novidades', href: '/developers/changelog', icon: BookOpen },
    ],
  },
]

/** Menu da documentação: lateral fixa no computador, menu recolhível no celular. */
export function DocSidebar() {
  const pathname = usePathname()
  return (
    <>
      <details key={pathname} className="rounded-xl border border-border/30 lg:hidden">
        <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-sm font-medium text-foreground [&::-webkit-details-marker]:hidden">
          <Menu className="h-4 w-4" aria-hidden="true" />
          Menu da documentação
        </summary>
        <div className="border-t border-border/20 p-3">
          <NavLinks pathname={pathname} />
        </div>
      </details>
      <nav aria-label="Documentação" className="hidden w-60 flex-shrink-0 lg:block">
        <div className="sticky top-20">
          <NavLinks pathname={pathname} />
        </div>
      </nav>
    </>
  )
}

function NavLinks({ pathname }: { pathname: string }) {
  return (
      <div className="space-y-6">
        {NAV_ITEMS.map((item) => {
          if ('href' in item) {
            const active = pathname === item.href
            const Icon = item.icon
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                  active
                    ? 'bg-brand-light/10 text-brand-light'
                    : 'text-muted-foreground hover:bg-muted/10 hover:text-foreground'
                }`}
              >
                <Icon className="h-4 w-4" />
                {item.label}
              </Link>
            )
          }

          return (
            <div key={item.group}>
              <p className="mb-2 px-3 text-[11px] font-semibold uppercase tracking-widest text-muted-foreground/60">
                {item.group}
              </p>
              <div className="space-y-0.5">
                {item.items.map((sub) => {
                  const active = pathname === sub.href
                  const SubIcon = sub.icon
                  return (
                    <Link
                      key={sub.href}
                      href={sub.href}
                      className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors ${
                        active
                          ? 'bg-brand-light/10 font-medium text-brand-light'
                          : 'text-muted-foreground hover:bg-muted/10 hover:text-foreground'
                      }`}
                    >
                      <SubIcon className="h-3.5 w-3.5" />
                      {sub.label}
                    </Link>
                  )
                })}
              </div>
            </div>
          )
        })}
      </div>
  )
}
