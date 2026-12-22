/**
 * Aviso entre abas do mesmo navegador de que a empresa ativa mudou.
 * A empresa ativa fica num cookie, que vale para todas as abas: sem este aviso,
 * uma aba antiga continuava mostrando a empresa A e gravava na B.
 */
export const WORKSPACE_CHANNEL = 'wenorth-workspace'

/**
 * Valor que chega no lugar do id quando o login mestre sai da conta do cliente
 * (enviado por components/platform/useExitAccount.ts): não há conta nova.
 */
export const LEFT_TO_MASTER_PANEL = 'painel-mestre'

/** Identifica esta aba: o aviso também chega à própria aba, que deve ignorá-lo. */
export const TAB_ID = Math.random().toString(36).slice(2)

export interface WorkspaceChangeMessage {
  workspaceId: string
  from: string
}

export function announceWorkspaceChange(workspaceId: string): void {
  if (typeof BroadcastChannel === 'undefined') return
  try {
    const channel = new BroadcastChannel(WORKSPACE_CHANNEL)
    channel.postMessage({ workspaceId, from: TAB_ID } satisfies WorkspaceChangeMessage)
    channel.close()
  } catch {
    // Navegador sem suporte: as outras abas conferem ao ganhar foco.
  }
}
