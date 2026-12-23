'use client'

import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { enterAccount } from '@/lib/actions/platform'
import { announceWorkspaceChange } from '@/lib/workspace-broadcast'

/** Entrar na conta de um cliente e avisar as outras abas. `enteringId`: a conta sendo aberta. */
export function useEnterAccount() {
  const [enteringId, setEnteringId] = useState<string | null>(null)

  // O botão "voltar" do navegador traz o painel como ele estava ao sair: com o botão
  // ocupado para sempre. Voltou, solta.
  useEffect(() => {
    const release = (event: PageTransitionEvent) => {
      if (event.persisted) setEnteringId(null)
    }
    window.addEventListener('pageshow', release)
    return () => window.removeEventListener('pageshow', release)
  }, [])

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
