import { createServerClient } from '@supabase/ssr'
import { cookies, headers } from 'next/headers'
import type { Database } from '@/types/supabase'
import { getAppUrl } from '@/lib/app-url'

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]'])

/**
 * Endereço do app para os links enviados por e-mail (recuperar senha,
 * confirmar cadastro, trocar e-mail). Usa o endereço por onde a pessoa abriu
 * o app (atrás do proxy, o host público em x-forwarded-host), mas só se for o
 * endereço oficial (NEXT_PUBLIC_APP_URL) ou um endereço local (127.0.0.1,
 * localhost). Qualquer outro host (cabeçalho forjado) cai no endereço oficial,
 * para ninguém receber um link apontando para um site de terceiros. O Supabase
 * ainda confere a lista de endereços permitidos.
 */
export async function getRequestAppUrl(): Promise<string> {
  const official = getAppUrl()
  try {
    const h = await headers()
    const host = (h.get('x-forwarded-host') ?? h.get('host') ?? '').split(',')[0].trim()
    if (!host) return official
    const officialUrl = new URL(official)
    const proto = (h.get('x-forwarded-proto') ?? '').split(',')[0].trim() || 'http'
    if (proto !== 'http' && proto !== 'https') return official
    const candidate = new URL(`${proto}://${host}`)
    if (candidate.host === officialUrl.host) return official
    if (LOOPBACK_HOSTS.has(candidate.hostname)) return candidate.origin
  } catch {
    // Fora de uma requisição ou cabeçalho malformado: endereço oficial.
  }
  return official
}

export async function createClient() {
  const cookieStore = await cookies()

  return createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll()
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            )
          } catch {
            // Server Component — cookies só podem ser escritos em Server Actions/Route Handlers
          }
        },
      },
    }
  )
}
