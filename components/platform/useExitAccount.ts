'use client'

import { useTransition } from 'react'
import { toast } from 'sonner'
import { exitAccount } from '@/lib/actions/platform'
import { announceWorkspaceChange } from '@/lib/workspace-broadcast'

/** Sair da conta do cliente e avisar as outras abas. `anyDevice`: também a aberta em outro aparelho. */
export function useExitAccount({ anyDevice = false }: { anyDevice?: boolean } = {}) {
  const [pending, startTransition] = useTransition()

  function exit() {
    startTransition(async () => {
      try {
        const result = await exitAccount(anyDevice)
        if (result?.error) {
          toast.error(result.error)
          return
        }
        // Qualquer valor diferente da conta que estava aberta faz a outra aba se atualizar.
        announceWorkspaceChange('painel-mestre')
      } catch {
        toast.error('Não foi possível falar com o servidor. Confira a conexão e tente de novo.')
      }
    })
  }

  return { exit, pending }
}
