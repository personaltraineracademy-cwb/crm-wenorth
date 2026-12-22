'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { enterAccount } from '@/lib/actions/platform'
import { announceWorkspaceChange } from '@/lib/workspace-broadcast'

/** Entrar na conta de um cliente e avisar as outras abas. `enteringId`: a conta sendo aberta. */
export function useEnterAccount() {
  const [enteringId, setEnteringId] = useState<string | null>(null)

  async function enter(workspaceId: string) {
    if (enteringId) return
    setEnteringId(workspaceId)
    try {
      const { error } = await enterAccount(workspaceId)
      if (!error) {
        announceWorkspaceChange(workspaceId)
        // Carrega a página de novo: nada da conta anterior sobra na tela. O botão
        // continua ocupado até a conta abrir.
        window.location.assign('/dashboard')
        return
      }
      toast.error(error)
    } catch {
      toast.error('Não foi possível falar com o servidor. Confira a conexão e tente de novo.')
    }
    setEnteringId(null)
  }

  return { enter, enteringId }
}
