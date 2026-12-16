'use client'

import Link from 'next/link'
import Image from 'next/image'
import { useState, useEffect } from 'react'
import { Menu, X } from 'lucide-react'
import { buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'

const NAV_LINKS = [
  { href: '#features', label: 'Funcionalidades' },
  { href: '#pricing', label: 'Preços' },
  { href: '/developers', label: 'Desenvolvedores' },
] as const

const linkClass =
  'rounded-md text-sm text-ink/70 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-light'

export function Navbar() {
  const [scrolled, setScrolled] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)

  useEffect(() => {
    const handler = () => setScrolled(window.scrollY > 20)
    handler()
    window.addEventListener('scroll', handler, { passive: true })
    return () => window.removeEventListener('scroll', handler)
  }, [])

  // Esc fecha o menu do celular.
  useEffect(() => {
    if (!mobileOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [mobileOpen])

  const closeMenu = () => setMobileOpen(false)

  return (
    <header
      className={cn(
        'fixed inset-x-0 top-0 z-50 transition-all duration-300',
        scrolled || mobileOpen
          ? 'border-b border-ink/[0.06] bg-bunker/90 backdrop-blur-xl'
          : 'bg-transparent'
      )}
    >
      <nav
        className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6"
        aria-label="Navegação principal"
      >
        {/* Logo */}
        <Link
          href="/"
          className="flex items-center gap-2.5 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-light"
          aria-label="WeNorth CRM, ir para o início"
        >
          <Image
            src="/brand/wenorth-icon.svg"
            alt=""
            width={32}
            height={32}
            className="h-8 w-8 flex-shrink-0 rounded-lg shadow-[0_0_16px_rgb(var(--pf-brand-light)/0.4)]"
          />
          <div className="flex items-baseline gap-1">
            <span className="text-sm font-bold tracking-tight text-white">WeNorth</span>
            <span className="text-[10px] font-medium uppercase tracking-widest text-ink/60">crm</span>
          </div>
        </Link>

        {/* Links (computador) */}
        <div className="hidden items-center gap-8 md:flex">
          {NAV_LINKS.map((l) =>
            l.href.startsWith('#') ? (
              <a key={l.href} href={l.href} className={linkClass}>
                {l.label}
              </a>
            ) : (
              <Link key={l.href} href={l.href} className={linkClass}>
                {l.label}
              </Link>
            )
          )}
        </div>

        {/* Botões (computador) */}
        <div className="hidden items-center gap-3 md:flex">
          <Link
            href="/login"
            className={cn(
              buttonVariants({ variant: 'ghost', size: 'sm' }),
              'text-ink/70 hover:bg-ink/[0.07] hover:text-white'
            )}
          >
            Entrar
          </Link>
          <Link
            href="/register"
            className={cn(
              buttonVariants({ size: 'sm' }),
              'px-5 font-semibold shadow-[0_0_20px_rgb(var(--pf-brand-light)/0.3)] transition-all hover:shadow-[0_0_28px_rgb(var(--pf-brand-light)/0.45)]'
            )}
          >
            Começar grátis
          </Link>
        </div>

        {/* Botão do menu (celular) */}
        <button
          type="button"
          className="flex h-11 w-11 items-center justify-center rounded-md text-ink/70 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-light md:hidden"
          onClick={() => setMobileOpen((v) => !v)}
          aria-label={mobileOpen ? 'Fechar menu' : 'Abrir menu'}
          aria-expanded={mobileOpen}
          aria-controls="landing-mobile-menu"
        >
          {mobileOpen ? <X className="h-5 w-5" aria-hidden="true" /> : <Menu className="h-5 w-5" aria-hidden="true" />}
        </button>
      </nav>

      {/* Menu (celular) */}
      {mobileOpen && (
        <div
          id="landing-mobile-menu"
          className="max-h-[calc(100dvh-4rem)] overflow-y-auto border-t border-ink/[0.06] bg-bunker/95 px-4 py-4 backdrop-blur-xl md:hidden"
        >
          <div className="flex flex-col gap-1">
            {NAV_LINKS.map((l) =>
              l.href.startsWith('#') ? (
                <a
                  key={l.href}
                  href={l.href}
                  className="flex min-h-11 items-center rounded-md px-2 text-base text-ink/80 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-light"
                  onClick={closeMenu}
                >
                  {l.label}
                </a>
              ) : (
                <Link
                  key={l.href}
                  href={l.href}
                  className="flex min-h-11 items-center rounded-md px-2 text-base text-ink/80 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-light"
                  onClick={closeMenu}
                >
                  {l.label}
                </Link>
              )
            )}
            <div className="flex flex-col gap-2 pt-3">
              <Link
                href="/login"
                className={cn(buttonVariants({ variant: 'outline' }), 'w-full text-white')}
                onClick={closeMenu}
              >
                Entrar
              </Link>
              <Link
                href="/register"
                className={cn(buttonVariants(), 'w-full font-semibold')}
                onClick={closeMenu}
              >
                Começar grátis
              </Link>
            </div>
          </div>
        </div>
      )}
    </header>
  )
}
