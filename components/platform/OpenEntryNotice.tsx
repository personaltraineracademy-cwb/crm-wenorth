'use client'

import { ShieldAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useEnterAccount } from './useEnterAccount'
import { useExitAccount } from './useExitAccount'

/** Linha no topo do painel quando uma entrada ainda está aberta. */
export function OpenEntryNotice({ workspaceId, workspaceName }: { workspaceId: string; workspaceName: string }) {
  const { exit, pending } = useExitAccount({ anyDevice: true })
  const { enter, enteringId } = useEnterAccount()
  const entering = enteringId !== null

  // "Entrar" de novo na mesma conta devolve a entrada que já existe. É o que faz
  // o botão funcionar quando ela foi aberta em outro aparelho.
  const resume = () => enter(workspaceId)

  return (
    <section
      aria-label="Conta ainda aberta"
      className="flex flex-col gap-3 rounded-2xl border border-warning/50 bg-warning/10 px-4 py-3 sm:flex-row sm:items-center"
    >
      <p className="flex min-w-0 flex-1 items-start gap-2.5 text-sm text-geyser">
        <ShieldAlert className="mt-0.5 h-4 w-4 flex-shrink-0 text-warning" aria-hidden />
        <span className="min-w-0 break-words">
          Você ainda está dentro da conta <strong className="font-bold text-heading">{workspaceName}</strong>.
        </span>
      </p>
      <div className="flex gap-2">
        <Button
          type="button"
          size="sm"
          className="flex-1 sm:flex-none"
          onClick={resume}
          loading={entering}
          disabled={entering || pending}
        >
          Continuar
        </Button>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="flex-1 sm:flex-none"
          onClick={exit}
          loading={pending}
          disabled={entering || pending}
        >
          Sair da conta
        </Button>
      </div>
    </section>
  )
}
