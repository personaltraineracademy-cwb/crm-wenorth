'use client'

import { useEffect, useRef } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { getActiveWorkspaceForSync } from '@/lib/actions/collaboration'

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
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [pathname, currentWorkspaceId, router])

  return null
}
