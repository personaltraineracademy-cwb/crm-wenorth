import { type NextRequest, NextResponse } from 'next/server'
import { createClient as createServiceClient } from '@supabase/supabase-js'
import {
  updateSession,
  safeNextPath,
  HAS_WORKSPACE_COOKIE,
  HAS_WORKSPACE_MAX_AGE,
} from '@/lib/supabase/middleware'
import { appRouteTarget, loadPlatformAccess, MASTER_ENTRY_COOKIE } from '@/lib/platform/rules'
import { SCREEN_WORKSPACE_HEADER } from '@/lib/workspace-screen'
import type { Database } from '@/types/supabase'

// Rotas que exigem sessão.
const AUTH_REQUIRED = [
  '/dashboard',
  '/design-system',
  '/leads',
  '/pipeline',
  '/settings',
  '/onboarding',
  '/calendar',
  '/inbox',
  '/master',
]
// Rotas que, além da sessão, exigem pertencer a algum workspace. O painel
// mestre confere sozinho quem pode abrir (404 para quem não é mestre).
const WORKSPACE_REQUIRED = AUTH_REQUIRED.filter((r) => r !== '/onboarding' && r !== '/master')

// Rotas de máquina: autenticam sozinhas (token da API, segredo do cron,
// assinatura do webhook) e não usam cookie de sessão. Passam direto.
const MACHINE_ROUTES = ['/api/v1', '/api/cron', '/api/webhooks']

function matches(pathname: string, route: string): boolean {
  return pathname === route || pathname.startsWith(`${route}/`)
}

function serviceClient() {
  return createServiceClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    // Sem o relógio de renovação: ele prenderia na memória um cliente por clique.
    { auth: { persistSession: false, autoRefreshToken: false } }
  )
}

async function userHasWorkspace(userId: string): Promise<boolean> {
  const { count, error } = await serviceClient()
    .from('workspace_members')
    .select('*', { count: 'exact', head: true })
    .eq('user_id', userId)
  // Na dúvida (erro de rede), deixa seguir: a página valida de novo e,
  // sem workspace, manda para o onboarding.
  if (error) return true
  return (count ?? 0) > 0
}

/**
 * Para onde mandar quem abriu uma tela do app ou o onboarding (null = segue).
 * O login mestre só é consultado para quem não faz parte de nenhuma equipe.
 */
async function resolveTarget(
  area: 'app' | 'onboarding',
  userId: string,
  entryId: string | null,
  isServerAction: boolean
) {
  const readPlatform = () => loadPlatformAccess(serviceClient(), userId, entryId)
  // Com entrada mestre neste navegador as duas consultas vão juntas: o atalho do
  // cookie não vale para o mestre, e isto roda a cada clique dele.
  const early = entryId ? readPlatform() : null
  const isMember = await userHasWorkspace(userId)
  const platform = isMember ? null : await (early ?? readPlatform())
  return {
    isMember,
    target: appRouteTarget(
      area,
      {
        isMember,
        isPlatformAdmin: platform?.isPlatformAdmin ?? false,
        hasOpenEntry: Boolean(platform?.activeWorkspaceId),
      },
      { isServerAction }
    ),
  }
}

/**
 * Endereço por onde a pessoa abriu o app. Atrás do proxy vem em
 * x-forwarded-host/x-forwarded-proto; direto, no Host. Não usar
 * request.nextUrl para isso: no `next start`/`next dev` ele traz
 * "localhost:<porta>", e o navegador iria para outro endereço (sem os cookies
 * da sessão ou, atrás do proxy, para https://localhost:3002).
 */
function requestOrigin(request: NextRequest): string {
  const first = (v: string | null) => (v ?? '').split(',')[0].trim()
  const host = first(request.headers.get('x-forwarded-host')) || first(request.headers.get('host')) || request.nextUrl.host
  const forwardedProto = first(request.headers.get('x-forwarded-proto'))
  const proto = forwardedProto === 'http' || forwardedProto === 'https' ? forwardedProto : request.nextUrl.protocol.replace(':', '')
  try {
    return new URL(`${proto}://${host}`).origin
  } catch {
    return request.nextUrl.origin
  }
}

/** Redireciona para um caminho interno (com parâmetros), mantendo os cookies renovados da sessão. */
function redirectTo(request: NextRequest, pathAndQuery: string, from: NextResponse): NextResponse {
  const response = NextResponse.redirect(new URL(pathAndQuery, requestOrigin(request)))
  from.cookies.getAll().forEach((c) => response.cookies.set(c))
  return response
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl

  if (MACHINE_ROUTES.some((r) => matches(pathname, r))) return NextResponse.next()

  // A conta da tela só interessa para gravar. Depois de um redirect() o Next abre a
  // tela seguinte repassando os cabeçalhos da ação: ao criar uma empresa, a tela
  // da empresa nova seria recusada por ter vindo da antiga.
  if (request.method === 'GET') request.headers.delete(SCREEN_WORKSPACE_HEADER)

  const { supabaseResponse, user } = await updateSession(request)

  // Callback de autenticação e convites: sempre passam.
  if (pathname.startsWith('/auth/') || pathname.startsWith('/invite/')) return supabaseResponse

  const needsAuth = AUTH_REQUIRED.some((r) => matches(pathname, r))
  const needsWorkspace = WORKSPACE_REQUIRED.some((r) => matches(pathname, r))

  // Ação do servidor (botão salvar, criar...) com a sessão vencida: deixa passar.
  // A própria ação confere a sessão e responde "Sua sessão expirou. Entre
  // novamente."; o redirecionamento devolvia uma página de login no lugar do
  // resultado e a tela quebrava. Toda ação tem a sua guarda: nada fica aberto.
  const isServerAction = request.method === 'POST' && request.headers.has('next-action')
  if (!user && isServerAction) return supabaseResponse

  // Sem sessão → login, guardando o caminho E os parâmetros para voltar depois.
  if (needsAuth && !user) {
    const next = `${pathname}${request.nextUrl.search}`
    return redirectTo(request, `/login?next=${encodeURIComponent(next)}`, supabaseResponse)
  }

  if (!user) return supabaseResponse

  // Já logado abrindo /login ou /register: vai para o app (ou para o `next`,
  // ex.: link de convite). Sem workspace, a próxima parada é o onboarding.
  if (matches(pathname, '/login') || matches(pathname, '/register')) {
    const target = safeNextPath(request.nextUrl.searchParams.get('next')) ?? '/dashboard'
    return redirectTo(request, target, supabaseResponse)
  }

  const masterEntryId = request.cookies.get(MASTER_ENTRY_COOKIE)?.value ?? null

  // /onboarding: quem já tem workspace volta para o app, e o login mestre vai
  // para o painel dele. Aqui sempre consulta o banco (nunca o cookie), para não
  // criar laço quando o cookie está velho.
  if (matches(pathname, '/onboarding')) {
    const { target } = await resolveTarget('onboarding', user.id, masterEntryId, isServerAction)
    if (target) return redirectTo(request, target, supabaseResponse)
    supabaseResponse.cookies.delete(HAS_WORKSPACE_COOKIE)
    return supabaseResponse
  }

  // Rotas do app: precisa ter workspace. O cookie é só um atalho para não
  // consultar o banco a cada navegação; ele guarda o id do usuário e dura
  // poucos minutos. A autorização de verdade é feita nas páginas/ações.
  // Entrada mestre não grava o cookie: ela vence, e o próximo clique já percebe.
  if (needsWorkspace) {
    const cached = request.cookies.get(HAS_WORKSPACE_COOKIE)?.value === user.id
    if (!cached) {
      const { isMember, target } = await resolveTarget('app', user.id, masterEntryId, isServerAction)
      if (target) {
        const response = redirectTo(request, target, supabaseResponse)
        response.cookies.delete(HAS_WORKSPACE_COOKIE)
        return response
      }
      if (isMember) {
        supabaseResponse.cookies.set(HAS_WORKSPACE_COOKIE, user.id, {
          maxAge: HAS_WORKSPACE_MAX_AGE,
          httpOnly: true,
          sameSite: 'lax',
          path: '/',
        })
      }
    }
  }

  return supabaseResponse
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
}
