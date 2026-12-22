'use client'

import { useTransition } from 'react'
import { ShieldAlert } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { enterAccount } from '@/lib/actions/platform'
import { announceWorkspaceChange } from '@/lib/workspace-broadcast'
import { useExitAccount } from './useExitAccount'

/** Linha no topo do painel quando uma entrada ainda está aberta. */
export function OpenEntryNotice({ workspaceId, workspaceName }: { workspaceId: string; workspaceName: string }) {
  const { exit, pending } = useExitAccount({ anyDevice: true })
  const [entering, startTransition] = useTransition()

  // "Entrar" de novo na mesma conta devolve a entrada que já existe. É o que faz
  // o botão funcionar quando ela foi aberta em outro aparelho.
  function resume() {
    startTransition(async () => {
      try {
        const result = await enterAccount(workspaceId)
        if (result?.error) {
          toast.error(result.error)
          return
        }
        announceWorkspaceChange(workspaceId)
      } catch {
        toast.error('Não foi possível falar com o servidor. Confira a conexão e tente de novo.')
      }
    })
  }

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
