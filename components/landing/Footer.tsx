import Link from 'next/link'
import Image from 'next/image'

const linkClass =
  'rounded-sm text-xs text-white/70 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-light'

export function Footer() {
  return (
    <footer className="relative border-t border-white/[0.06] bg-bunker py-12">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="flex flex-col items-center justify-between gap-8 sm:flex-row sm:items-start">
          {/* Logo e frase */}
          <div className="flex flex-col items-center gap-3 sm:items-start">
            <div className="flex items-center gap-2.5">
              <Image
                src="/brand/wenorth-icon.svg"
                alt=""
                width={28}
                height={28}
                className="h-7 w-7 flex-shrink-0 rounded-lg shadow-[0_0_12px_rgba(76,195,151,0.3)]"
              />
              <div className="flex items-baseline gap-1">
                <span className="text-sm font-bold tracking-tight text-white">WeNorth</span>
                <span className="text-[10px] font-medium uppercase tracking-widest text-white/60">crm</span>
              </div>
            </div>
            <p className="max-w-[240px] text-center text-xs leading-relaxed text-white/60 sm:text-left">
              Funil de vendas, leads e conversas em um só lugar.
            </p>
          </div>

          {/* Links */}
          <nav aria-label="Rodapé" className="flex flex-wrap justify-center gap-x-8 gap-y-3 sm:justify-end">
            <a href="#features" className={linkClass}>Funcionalidades</a>
            <a href="#pricing" className={linkClass}>Preços</a>
            <Link href="/developers" className={linkClass}>Desenvolvedores</Link>
            <Link href="/login" className={linkClass}>Entrar</Link>
            <Link href="/register" className={linkClass}>Criar conta</Link>
          </nav>
        </div>

        {/* Barra inferior */}
        <div className="mt-10 flex flex-col items-center justify-between gap-3 border-t border-white/[0.06] pt-6 sm:flex-row">
          <p className="text-xs text-white/60">
            © {new Date().getFullYear()} WeNorth CRM. Todos os direitos reservados.
          </p>
          <nav aria-label="Legal" className="flex flex-wrap justify-center gap-x-6 gap-y-2">
            <Link href="/privacy" className={linkClass}>Política de Privacidade</Link>
            <Link href="/delete-user-data" className={linkClass}>Exclusão de dados</Link>
          </nav>
        </div>
      </div>
    </footer>
  )
}
