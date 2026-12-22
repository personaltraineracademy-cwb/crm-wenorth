import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/supabase'

/**
 * Regras do login mestre (conta da equipe do CRM que entra nas contas dos
 * clientes, uma por vez). Só lógica, sem cookies nem sessão, para valer igual
 * no middleware, nas páginas e nos testes (tests/unit/platform-access.test.mjs).
 */

export type PlatformAccess = {
  /** Está em `platform_admins`. */
  isPlatformAdmin: boolean
  /** Conta da entrada aberta e não vencida; null = fora de qualquer conta. */
  activeWorkspaceId: string | null
}

const NO_ACCESS: PlatformAccess = { isPlatformAdmin: false, activeWorkspaceId: null }

/**
 * Cookie com o id da entrada que ESTE navegador abriu. No banco a entrada é do
 * login; sem o cookie, o mesmo login em outro aparelho entraria em outra conta e
 * uma tela antiga daqui gravaria os dados de um cliente na conta do outro.
 */
export const MASTER_ENTRY_COOKIE = 'pf_master_entry'
/** Igual à validade da entrada no banco (12 horas). */
export const MASTER_ENTRY_MAX_AGE = 60 * 60 * 12

/** Conta de uma entrada ainda não encerrada, se ela não venceu (e a conta ainda existe). */
export function openEntryWorkspaceId(
  entry: { workspace_id: string | null; expires_at: string } | null,
  nowMs: number
): string | null {
  if (!entry) return null
  return new Date(entry.expires_at).getTime() > nowMs ? entry.workspace_id : null
}

/**
 * Lê se o usuário é mestre e em qual conta está. Recebe o cliente service role:
 * as duas tabelas não aceitam leitura do usuário. Quem não é mestre custa uma
 * consulta só. A entrada só conta no navegador que a abriu (`entryId`, do
 * cookie). Qualquer erro vira "sem acesso mestre", nunca acesso a mais.
 */
export async function loadPlatformAccess(
  service: SupabaseClient<Database>,
  userId: string,
  entryId: string | null,
  nowMs: number = Date.now()
): Promise<PlatformAccess> {
  try {
    // Juntas, porque isto roda a cada clique. Sem o cookie não há entrada neste navegador.
    const [{ data: admin, error: adminError }, { data: entry, error: entryError }] = await Promise.all([
      service.from('platform_admins').select('user_id').eq('user_id', userId).maybeSingle(),
      entryId
        ? service
            .from('platform_access_sessions')
            .select('id, workspace_id, expires_at')
            .eq('admin_id', userId)
            .is('ended_at', null)
            .maybeSingle()
        : { data: null, error: null },
    ])
    if (adminError || !admin || entryError) return NO_ACCESS

    const openedHere = entry && entry.id === entryId ? entry : null
    return { isPlatformAdmin: true, activeWorkspaceId: openEntryWorkspaceId(openedHere, nowMs) }
  } catch {
    return NO_ACCESS
  }
}

/**
 * Conta ativa. A entrada mestre aberta vence tudo, inclusive o cookie de quem
 * também tem conta própria. `cookieWorkspaceId` já chega conferido no banco.
 */
export function chooseActiveWorkspace(input: {
  entryWorkspaceId: string | null
  cookieWorkspaceId: string | null
  firstWorkspaceId: string | null
  isPlatformAdmin: boolean
}): { workspaceId: string } | { redirectTo: '/master' | '/onboarding' } {
  const workspaceId = input.entryWorkspaceId ?? input.cookieWorkspaceId ?? input.firstWorkspaceId
  if (workspaceId) return { workspaceId }
  return { redirectTo: input.isPlatformAdmin ? '/master' : '/onboarding' }
}

/**
 * Para onde o middleware manda quem abre uma tela do app ou o cadastro da
 * empresa. null = pode seguir. Botão clicado (ação do servidor) por quem acabou
 * de ficar sem conta (entrada mestre vencida, acesso retirado) também segue: a
 * própria ação confere e responde com um aviso; o desvio devolveria uma página no
 * lugar do resultado e a tela quebraria.
 */
export function appRouteTarget(
  area: 'app' | 'onboarding',
  person: { isMember: boolean; isPlatformAdmin: boolean; hasOpenEntry: boolean },
  { isServerAction = false }: { isServerAction?: boolean } = {}
): '/dashboard' | '/master' | '/onboarding' | null {
  const hasAccount = person.isMember || person.hasOpenEntry
  if (area === 'app') {
    if (hasAccount) return null
    if (isServerAction) return null
    return person.isPlatformAdmin ? '/master' : '/onboarding'
  }
  if (hasAccount) return '/dashboard'
  return person.isPlatformAdmin ? '/master' : null
}

/** Primeira tela depois do login. O mestre sempre começa no painel mestre. */
export function postLoginTarget(input: { next: string | null; isMember: boolean; isPlatformAdmin: boolean }): string {
  if (input.isPlatformAdmin) return '/master'
  if (!input.isMember) return '/onboarding'
  return input.next ?? '/dashboard'
}

/**
 * Quem vira responsável pelo que o mestre criar na conta do cliente: o dono da
 * conta, se fizer parte da equipe; senão o admin mais antigo. null = ninguém.
 */
export function pickDefaultOwner(
  ownerId: string | null,
  members: { user_id: string; role: string; joined_at: string }[]
): string | null {
  if (ownerId && members.some((m) => m.user_id === ownerId)) return ownerId
  const admins = members.filter((m) => m.role === 'admin')
  admins.sort((a, b) => new Date(a.joined_at).getTime() - new Date(b.joined_at).getTime())
  return admins[0]?.user_id ?? null
}
