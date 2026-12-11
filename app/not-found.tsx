import type { Metadata } from 'next'
import Link from 'next/link'
import { PipeFlowLogo } from '@/components/layout/PipeFlowLogo'
import { buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export const metadata: Metadata = {
  title: 'Página não encontrada',
  robots: { index: false },
}

/**
 * Página 404 do site inteiro (também usada quando uma tela chama notFound()).
 * Não depende de estado nem de sessão: serve para visitante e para usuário logado.
 */
export default function NotFound() {
  return (
    <main className="flex min-h-[70vh] w-full flex-col items-center justify-center gap-8 px-6 py-16 text-center">
      <PipeFlowLogo />

      <div className="flex max-w-md flex-col items-center gap-3">
        <p className="text-sm font-semibold uppercase tracking-[0.2em] text-brand-light">Erro 404</p>
        <h1 className="text-[28px] font-bold leading-9 tracking-tight text-foreground">
          Página não encontrada
        </h1>
        <p className="text-base leading-6 text-muted-foreground">
          O endereço pode estar digitado errado ou a página pode ter sido removida ou movida.
        </p>
      </div>

      <div className="flex w-full max-w-sm flex-col gap-3 sm:w-auto sm:max-w-none sm:flex-row">
        <Link href="/" className={cn(buttonVariants({ variant: 'default' }), 'w-full sm:w-auto')}>
          Ir para o início
        </Link>
        <Link href="/dashboard" className={cn(buttonVariants({ variant: 'outline' }), 'w-full sm:w-auto')}>
          Abrir o painel
        </Link>
      </div>
    </main>
  )
}
