'use client'

import { useEffect, useRef } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { getActiveWorkspaceForSync } from '@/lib/actions/collaboration'
import { TAB_ID, WORKSPACE_CHANNEL, type WorkspaceChangeMessage } from '@/lib/workspace-broadcast'

/**
 * O layout do app (menu, seletor, funis) não é refeito a cada navegação.
 * Se em outra aba a pessoa saiu do workspace, foi removida ou trocou de
 * workspace, esta aba ficaria mostrando o menu antigo com dados do novo.
 * A cada navegação e ao voltar para a aba, confere no servidor e, se mudou,
 * atualiza o layout (ou cai no onboarding/login pelo caminho normal).
 */
export function WorkspaceSync({ currentWorkspaceId }: { currentWorkspaceId: string }) {
  const router = useRouter()
  const pathname = usePathname()
  const firstRender = useRef(true)
  const checking = useRef(false)

  useEffect(() => {
    async function check() {
      if (checking.current) return
      checking.current = true
      try {
        // Resposta 500 chega sem valor: não dá para concluir nada, confere depois.
        const active: string | null | undefined = await getActiveWorkspaceForSync()
        if (active !== undefined && active !== currentWorkspaceId) router.refresh()
      } catch {
        // Sem rede: confere de novo na próxima navegação.
      } finally {
        checking.current = false
      }
    }

    if (firstRender.current) {
      firstRender.current = false
    } else {
      void check()
    }

    function onVisible() {
      if (document.visibilityState === 'visible') void check()
    }
    // Janelas lado a lado não disparam visibilitychange: confere ao ganhar foco.
    function onFocus() {
      void check()
    }
    // Troca feita em outra aba: atualiza esta na hora, para não gravar na empresa errada.
    let channel: BroadcastChannel | null = null
    if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel(WORKSPACE_CHANNEL)
      channel.onmessage = (event: MessageEvent<Partial<WorkspaceChangeMessage>>) => {
        if (event.data?.from === TAB_ID) return
        if (event.data?.workspaceId && event.data.workspaceId !== currentWorkspaceId) {
          toast.message('Você trocou de workspace em outra aba. Esta tela foi atualizada.')
          router.refresh()
        }
      }
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onFocus)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onFocus)
      channel?.close()
    }
  }, [pathname, currentWorkspaceId, router])

  return null
}
