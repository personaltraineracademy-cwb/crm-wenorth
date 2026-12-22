/**
 * De qual conta é a tela que está pedindo para gravar.
 *
 * A conta ativa fica em cookie, que vale para todas as abas do navegador. Sem
 * isto, uma aba ainda mostrando a conta A, com a B recém-aberta em outra aba,
 * gravava na B o que a pessoa digitou para a A. Agora toda gravação leva o id da
 * conta da tela, e o servidor recusa se ela não for a ativa
 * (resolveActiveWorkspace). O cabeçalho só serve para recusar: nunca dá acesso.
 */
export const SCREEN_WORKSPACE_HEADER = 'x-wenorth-tela'

/** A tela que pediu é da conta ativa? Sem o cabeçalho (navegação, outros sistemas) não há o que conferir. */
export function isScreenOfWorkspace(screenWorkspaceId: string | null, activeWorkspaceId: string): boolean {
  return !screenWorkspaceId || screenWorkspaceId === activeWorkspaceId
}

let screenWorkspaceId = ''
let installed = false

/** Só no navegador: daqui em diante as gravações desta aba dizem de qual conta são. */
export function bindScreenWorkspace(workspaceId: string): void {
  screenWorkspaceId = workspaceId
  if (installed) return
  installed = true
  const original = window.fetch.bind(window)
  window.fetch = (input, init) => {
    const method = init?.method?.toUpperCase() ?? 'GET'
    // Só endereços do próprio CRM (as ações do Next chamam fetch('')): o banco e
    // outros sites recusariam um cabeçalho que não conhecem.
    const own = typeof input === 'string' && !/^([a-z][a-z\d+.-]*:|\/\/)/i.test(input)
    if (!own || method === 'GET' || !screenWorkspaceId) return original(input, init)
    const headers = new Headers(init?.headers)
    headers.set(SCREEN_WORKSPACE_HEADER, screenWorkspaceId)
    return original(input, { ...init, headers })
  }
}
