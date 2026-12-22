'use client'

import { useEffect, useLayoutEffect, useRef } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { getActiveWorkspaceForSync } from '@/lib/actions/collaboration'
import { bindScreenWorkspace } from '@/lib/workspace-screen'
import { LEFT_TO_MASTER_PANEL, TAB_ID, WORKSPACE_CHANNEL, type WorkspaceChangeMessage } from '@/lib/workspace-broadcast'

// No servidor não há tela: o React avisa se useLayoutEffect rodar lá.
const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect

/** Aviso que precisa aparecer depois de recarregar a página. */
const NOTICE_KEY = 'pf_aviso_troca'

/**
 * A conta mudou em outra aba: recarrega esta por inteiro. Só atualizar os dados
 * deixaria um salvamento já iniciado terminar com a conta nova na tela.
 */
function reloadScreen(notice?: string): void {
  try {
    if (notice) sessionStorage.setItem(NOTICE_KEY, notice)
  } catch {
    // Sem sessionStorage: recarrega sem o aviso.
  }
  window.location.reload()
}

/**
 * O layout do app (menu, seletor, funis) não é refeito a cada navegação.
 * Se em outra aba a pessoa saiu do workspace, foi removida ou trocou de
 * workspace, esta aba ficaria mostrando o menu antigo com dados do novo.
 * A cada navegação e ao voltar para a aba, confere no servidor e, se mudou,
 * recarrega a tela (ou cai no onboarding/login pelo caminho normal).
 * No login mestre vale o mesmo para a conta do cliente: se a entrada venceu ou
 * foi fechada em outra aba, esta sai das telas do cliente e vai ao painel mestre.
 */
export function WorkspaceSync({
  currentWorkspaceId,
  isMaster = false,
}: {
  currentWorkspaceId: string
  /** Login mestre: o aviso fala em "conta", que é a palavra do painel dele. */
  isMaster?: boolean
}) {
  const router = useRouter()
  const pathname = usePathname()
  const firstRender = useRef(true)
  const checking = useRef(false)

  useBrowserLayoutEffect(() => bindScreenWorkspace(currentWorkspaceId), [currentWorkspaceId])

  useEffect(() => {
    try {
      const notice = sessionStorage.getItem(NOTICE_KEY)
      if (!notice) return
      sessionStorage.removeItem(NOTICE_KEY)
      toast.message(notice)
    } catch {
      // Sem sessionStorage não há aviso guardado.
    }
  }, [])

  useEffect(() => {
    async function check() {
      if (checking.current) return
      checking.current = true
      try {
        // Resposta 500 chega sem valor: não dá para concluir nada, confere depois.
        const active: string | null | undefined = await getActiveWorkspaceForSync()
        if (active !== undefined && active !== currentWorkspaceId) reloadScreen()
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
        if (event.data?.workspaceId === LEFT_TO_MASTER_PANEL) {
          // Vai direto ao painel: só atualizar mostraria a conta própria de um
          // mestre que também tenha uma. O painel não ouve este canal: sem laço.
          toast.message('Você saiu da conta em outra aba.')
          router.replace('/master')
          router.refresh()
          return
        }
        if (event.data?.workspaceId && event.data.workspaceId !== currentWorkspaceId) {
          reloadScreen(`Você trocou de ${isMaster ? 'conta' : 'workspace'} em outra aba. Esta tela foi atualizada.`)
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
  }, [pathname, currentWorkspaceId, isMaster, router])

  return null
}
