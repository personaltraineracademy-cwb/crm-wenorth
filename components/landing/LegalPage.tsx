import Link from 'next/link'
import Image from 'next/image'
import { ArrowLeft } from 'lucide-react'

/**
 * E-mail de contato das páginas legais. Vem da variável de ambiente pública
 * NEXT_PUBLIC_CONTACT_EMAIL, para o dono trocar sem mexer no código.
 * Enquanto a variável não for definida, vale o endereço abaixo (e-mail pessoal usado no
 * cadastro do app na Meta): defina a variável com um e-mail da empresa quando houver um.
 */
const DEFAULT_LEGAL_CONTACT_EMAIL = 'wesleywmb.29@gmail.com'
export const LEGAL_CONTACT_EMAIL =
  process.env.NEXT_PUBLIC_CONTACT_EMAIL?.trim() || DEFAULT_LEGAL_CONTACT_EMAIL

export const legalLinkClass =
  'rounded-sm text-brand-light underline underline-offset-4 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-light'

interface LegalPageProps {
  title: string
  updatedAt: string
  children: React.ReactNode
}

/** Moldura comum das páginas públicas de texto (privacidade e exclusão de dados). */
export function LegalPage({ title, updatedAt, children }: LegalPageProps) {
  return (
    <div className="min-h-screen bg-bunker">
      <header className="border-b border-white/[0.06]">
        <div className="mx-auto flex h-16 max-w-4xl items-center justify-between gap-4 px-4 sm:px-6">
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
              className="h-8 w-8 flex-shrink-0 rounded-lg"
            />
            <span className="text-sm font-bold tracking-tight text-white">WeNorth CRM</span>
          </Link>
          <Link
            href="/"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-md px-2 text-sm text-white/80 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-light"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Voltar ao início
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 py-10 text-sm leading-7 text-geyser sm:px-6 sm:py-12 sm:text-base">
        <h1 className="mb-2 text-2xl font-bold tracking-tight text-foreground sm:text-3xl">{title}</h1>
        <p className="mb-8 text-sm text-slate">Última atualização: {updatedAt}</p>
        <div className="space-y-8 [&_h2]:mb-3 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:text-foreground sm:[&_h2]:text-xl [&_li]:pl-1 [&_ol]:list-decimal [&_ol]:space-y-3 [&_ol]:pl-6 [&_p+p]:mt-3 [&_strong]:font-semibold [&_strong]:text-foreground [&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:pl-6 [&_ul]:mt-3">
          {children}
        </div>
      </main>

      <footer className="border-t border-white/[0.06] py-8">
        <div className="mx-auto flex max-w-4xl flex-col items-center justify-between gap-3 px-4 text-xs text-white/60 sm:flex-row sm:px-6">
          <p>© {new Date().getFullYear()} WeNorth CRM. Todos os direitos reservados.</p>
          <nav aria-label="Legal" className="flex flex-wrap justify-center gap-x-6 gap-y-2">
            <Link href="/privacy" className="hover:text-white">Política de Privacidade</Link>
            <Link href="/delete-user-data" className="hover:text-white">Exclusão de dados</Link>
          </nav>
        </div>
      </footer>
    </div>
  )
}
