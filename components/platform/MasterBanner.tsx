'use client'

import { ArrowLeft, ShieldAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useExitAccount } from './useExitAccount'

/**
 * Faixa de "você está dentro da conta de um cliente", no topo de todas as telas
 * do app enquanto a entrada mestre está aberta.
 */
export function MasterBanner({ workspaceName }: { workspaceName: string }) {
  const { exit, pending } = useExitAccount()

  return (
    <section
      aria-label="Aviso do login mestre"
      className="sticky top-0 z-40 flex w-full flex-shrink-0 items-center gap-2 border-b-2 border-warning/70 px-3 py-1.5 sm:gap-3 sm:px-4"
      // Fundo opaco por baixo do tom de aviso: a tela não aparece através da faixa.
      style={{
        background:
          'linear-gradient(rgb(var(--pf-warning) / 0.16), rgb(var(--pf-warning) / 0.16)), rgb(var(--pf-bunker))',
      }}
    >
      <ShieldAlert className="h-4 w-4 flex-shrink-0 text-warning" aria-hidden />

      {/* Computador: uma linha só */}
      <p className="hidden min-w-0 flex-1 items-baseline gap-1.5 whitespace-nowrap text-[13px] text-geyser md:flex">
        <span>Você está na conta</span>
        <strong className="min-w-0 truncate font-bold text-heading" title={workspaceName}>
          {workspaceName}
        </strong>
        <span>· As mudanças valem de verdade.</span>
      </p>

      {/* Celular: compacto */}
      <p className="min-w-0 flex-1 leading-tight md:hidden">
        <span className="block truncate text-[13px] text-geyser">
          Na conta <strong className="font-bold text-heading">{workspaceName}</strong>
        </span>
        <span className="block truncate text-[11px] text-geyser">Mudanças valem de verdade</span>
      </p>

      <Button
        type="button"
        variant="secondary"
        size="sm"
        className="flex-shrink-0"
        onClick={exit}
        loading={pending}
        aria-label="Voltar ao painel mestre"
      >
        {!pending && <ArrowLeft aria-hidden />}
        <span className="sm:hidden">Voltar</span>
        <span className="hidden sm:inline">Voltar ao painel mestre</span>
      </Button>
      <span className="sr-only" aria-live="polite">
        {pending ? 'Saindo da conta…' : ''}
      </span>
    </section>
  )
}
