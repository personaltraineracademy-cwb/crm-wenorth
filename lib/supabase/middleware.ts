import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

/**
 * Cookie que só serve de atalho para o middleware não consultar o banco a cada
 * navegação. Guarda o id do usuário (não "1"), para não valer para outra conta
 * que entre no mesmo navegador. Não é autorização: as páginas e ações sempre
 * validam o vínculo com o workspace em getActiveWorkspaceId.
 */
export const HAS_WORKSPACE_COOKIE = 'pf_has_workspace'
export const HAS_WORKSPACE_MAX_AGE = 60 * 5

/**
 * Aceita só caminho interno: começa com "/" e não com "//" nem "/\"; sem
 * caracteres de controle nem barra invertida (o navegador remove tab e quebra
 * de linha e trataria "/\t/site.com" como "//site.com"). Devolve caminho +
 * parâmetros + âncora, ou null se o destino não for seguro.
 * Recusa destinos de autenticação para não criar laço de redirecionamento.
 */
export function safeNextPath(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null
  if (raw.length > 2048) return null
  if (!raw.startsWith('/') || raw.startsWith('//')) return null
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i)
    if (code < 0x20 || code === 0x7f || code === 0x5c /* \ */) return null
  }

  const base = 'http://destino.invalid'
  let url: URL
  try {
    url = new URL(raw, base)
  } catch {
    return null
  }
  if (url.origin !== base) return null

  const path = url.pathname
  // "/..//site.com" vira "//site.com" depois de normalizado: confere de novo.
  if (!path.startsWith('/') || path.startsWith('//')) return null
  if (['/login', '/register', '/forgot-password', '/auth/callback'].some((p) => path === p || path.startsWith(`${p}/`))) {
    return null
  }
  return `${url.pathname}${url.search}${url.hash}`
}

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          )
          supabaseResponse = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  // Refresha a sessão — não remover, é obrigatório para o SSR funcionar.
  // getClaims() valida o JWT localmente (sem round-trip ao servidor de auth
  // a cada requisição, ao contrário do getUser) e ainda renova o token
  // quando expirado.
  const { data } = await supabase.auth.getClaims()
  const user = data?.claims?.sub ? { id: data.claims.sub } : null

  return { supabaseResponse, user }
}
