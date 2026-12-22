import { cache } from 'react'
import { cookies, headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { HAS_WORKSPACE_COOKIE, safeNextPath } from '@/lib/supabase/middleware'
import { getPlatformAccess, type PlatformAccess } from '@/lib/platform/access'
import { chooseActiveWorkspace } from '@/lib/platform/rules'
import { SCREEN_WORKSPACE_HEADER, isScreenOfWorkspace } from '@/lib/workspace-screen'

/** A tela que mandou gravar é de uma conta e a ativa já é outra (trocada em outra aba). */
export class ScreenOfAnotherWorkspaceError extends Error {}

export const ACTIVE_WORKSPACE_COOKIE = 'pf_active_workspace'
export const ACTIVE_WORKSPACE_MAX_AGE = 60 * 60 * 24 * 30

/** Tenta gravar/apagar cookie; em Server Component isso não é permitido e é ignorado. */
async function trySetActiveCookie(workspaceId: string | null): Promise<void> {
  try {
    const cookieStore = await cookies()
    if (workspaceId) {
      cookieStore.set(ACTIVE_WORKSPACE_COOKIE, workspaceId, {
        maxAge: ACTIVE_WORKSPACE_MAX_AGE,
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
      })
    } else {
      cookieStore.delete(ACTIVE_WORKSPACE_COOKIE)
      cookieStore.delete(HAS_WORKSPACE_COOKIE)
    }
  } catch {
    // Server Component: cookies só podem ser escritos em Server Actions/Route Handlers.
  }
}

/** Caminho da tela de onde veio a ação (para voltar a ela depois do login). */
async function currentPathFromReferer(): Promise<string | null> {
  try {
    const h = await headers()
    const referer = h.get('referer')
    if (!referer) return null
    const url = new URL(referer)
    const host = h.get('x-forwarded-host') ?? h.get('host')
    if (host && url.host !== host) return null
    return safeNextPath(`${url.pathname}${url.search}`)
  } catch {
    return null
  }
}

/**
 * Workspace ativo do usuário logado, e se ele está ali pelo login mestre.
 * Memoizado por requisição nas telas; nas ações o cache do React não vale, e
 * por isso o acesso mestre já lido volta junto, para ninguém consultar de novo.
 *
 * - O cookie é só uma preferência: o vínculo é sempre conferido no banco.
 *   Se o usuário saiu ou foi removido daquele workspace, cai no primeiro
 *   workspace dele (e o cookie é corrigido quando possível).
 * - Sem sessão: vai para o login, voltando depois para a tela de onde veio.
 * - Sem nenhum workspace: vai para o onboarding (nunca para a tela de erro).
 * - Login mestre: a entrada aberta na conta de um cliente vence o cookie, e sem
 *   entrada nem conta própria vai para o painel mestre (nunca o onboarding).
 *
 * Quem chama dentro de try/catch continua recebendo um erro (o redirecionamento
 * do Next é lançado como exceção) e pode tratar como antes.
 */
export const resolveActiveWorkspace = cache(async (): Promise<{ workspaceId: string; platform: PlatformAccess }> => {
  const cookieStore = await cookies()
  const fromCookie = cookieStore.get(ACTIVE_WORKSPACE_COOKIE)?.value

  const supabase = await createClient()
  // getClaims valida o JWT localmente — evita um round-trip ao servidor de
  // auth em cada server action (getUser fazia chamada de rede sempre).
  const { data: claimsData } = await supabase.auth.getClaims()
  const userId = claimsData?.claims?.sub
  if (!userId) {
    const next = await currentPathFromReferer()
    redirect(next ? `/login?next=${encodeURIComponent(next)}` : '/login')
  }

  // Service role só para ler o vínculo; a identidade já foi conferida acima.
  const service = createServiceClient()

  // Ao mesmo tempo: a consulta do login mestre não atrasa quem não é mestre.
  const [platform, fromCookieIsMember] = await Promise.all([
    getPlatformAccess(userId),
    fromCookie
      ? service
          .from('workspace_members')
          .select('*', { count: 'exact', head: true })
          .eq('user_id', userId)
          .eq('workspace_id', fromCookie)
          .then(({ count }) => (count ?? 0) > 0)
      : false,
  ])

  const cookieWorkspaceId = fromCookie && fromCookieIsMember ? fromCookie : null

  // Só procura a primeira conta quando nem a entrada mestre nem o cookie resolveram.
  let firstWorkspaceId: string | null = null
  if (!platform.activeWorkspaceId && !cookieWorkspaceId) {
    const { data, error } = await service
      .from('workspace_members')
      .select('workspace_id')
      .eq('user_id', userId)
      .order('joined_at', { ascending: true })
      .limit(1)
      .maybeSingle()

    if (error) throw new Error('Não foi possível carregar o workspace.')
    firstWorkspaceId = data?.workspace_id ?? null
  }

  const choice = chooseActiveWorkspace({
    entryWorkspaceId: platform.activeWorkspaceId,
    cookieWorkspaceId,
    firstWorkspaceId,
    isPlatformAdmin: platform.isPlatformAdmin,
  })
  if ('redirectTo' in choice) {
    await trySetActiveCookie(null)
    redirect(choice.redirectTo)
  }

  if (!isScreenOfWorkspace((await headers()).get(SCREEN_WORKSPACE_HEADER), choice.workspaceId)) {
    throw new ScreenOfAnotherWorkspaceError('A tela é de outra conta.')
  }

  // O cookie guarda só a conta da própria pessoa; a do cliente nunca vai para ele.
  if (firstWorkspaceId) await trySetActiveCookie(firstWorkspaceId)
  return { workspaceId: choice.workspaceId, platform }
})

/** Só o id do workspace ativo (mesmas regras de `resolveActiveWorkspace`). */
export async function getActiveWorkspaceId(): Promise<string> {
  return (await resolveActiveWorkspace()).workspaceId
}
