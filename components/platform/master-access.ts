import { cache } from 'react'
import { notFound, redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'

/** Quem está olhando o painel mestre. Memoizado por requisição. */
export const getMasterViewer = cache(async () => {
  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  const claims = data?.claims
  if (!claims?.sub) return { signedIn: false as const, isMaster: false as const, supabase }

  const { data: isMaster, error } = await supabase.rpc('platform_is_admin')
  // Na dúvida, não mostra: para quem não é mestre o painel nem existe.
  if (error) console.error('[platform] platform_is_admin', error.code, error.message)

  return {
    signedIn: true as const,
    isMaster: !error && isMaster === true,
    email: (claims.email as string | undefined) ?? '',
    supabase,
  }
})

/** Sem sessão vai para o login; quem não é mestre recebe 404. */
export async function requireMaster() {
  const viewer = await getMasterViewer()
  if (!viewer.signedIn) redirect('/login?next=/master')
  if (!viewer.isMaster) notFound()
  return viewer
}
