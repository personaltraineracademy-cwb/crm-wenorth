'use server'

/**
 * Entrar e sair de uma conta de cliente pelo login mestre.
 * Sempre com a sessão da própria pessoa: quem decide se pode é o banco.
 */
import { revalidatePath } from 'next/cache'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { ACTIVE_WORKSPACE_COOKIE } from '@/lib/supabase/workspace'
import { HAS_WORKSPACE_COOKIE } from '@/lib/supabase/middleware'
import { getPlatformAccess } from '@/lib/platform/access'
import { MASTER_ENTRY_COOKIE, MASTER_ENTRY_MAX_AGE } from '@/lib/platform/rules'

const workspaceIdSchema = z.guid()

/**
 * Abre a conta. Quem chama leva a pessoa ao /dashboard com uma navegação completa
 * (useEnterAccount): com `redirect()` o servidor busca a tela por dentro, e se
 * outra aba abrir outra conta no mesmo instante ele traz a tela de login.
 */
export async function enterAccount(workspaceId: string): Promise<{ error?: string }> {
  const parsed = workspaceIdSchema.safeParse(workspaceId)
  if (!parsed.success) return { error: 'Conta inválida. Atualize a página e tente de novo.' }

  const supabase = await createClient()
  const { data: entryId, error } = await supabase.rpc('platform_enter', { p_workspace_id: parsed.data })
  if (error || !entryId) {
    if (error?.code === '42501') return { error: 'Seu login não tem permissão para entrar em contas. Entre de novo.' }
    if (error?.code === 'P0002') return { error: 'Essa conta não existe mais. Atualize a página.' }
    console.error('[platform] platform_enter', error?.code, error?.message)
    return { error: 'Não foi possível entrar na conta agora. Tente de novo em instantes.' }
  }

  // A entrada fica presa a este navegador: o mesmo login em outro aparelho não
  // muda a conta desta tela (ver MASTER_ENTRY_COOKIE).
  const cookieStore = await cookies()
  cookieStore.set(MASTER_ENTRY_COOKIE, entryId, {
    maxAge: MASTER_ENTRY_MAX_AGE,
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
  })
  return {}
}

/**
 * Sai da conta. Pela faixa, fecha só a entrada aberta neste navegador: numa tela
 * antiga, o botão não derruba quem entrou em outra conta por outro aparelho.
 * Pelo aviso do painel (`anyDevice`), fecha a que estiver aberta, seja onde for.
 */
export async function exitAccount(anyDevice = false): Promise<{ error: string } | void> {
  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  const userId = data?.claims?.sub
  if (userId && (anyDevice === true || (await getPlatformAccess(userId)).activeWorkspaceId)) {
    const { error } = await supabase.rpc('platform_exit')
    if (error) {
      console.error('[platform] platform_exit', error.code, error.message)
      return { error: 'Não foi possível sair da conta agora. Tente de novo em instantes.' }
    }
  }

  const cookieStore = await cookies()
  cookieStore.delete(MASTER_ENTRY_COOKIE)
  cookieStore.delete(ACTIVE_WORKSPACE_COOKIE)
  cookieStore.delete(HAS_WORKSPACE_COOKIE)
  revalidatePath('/', 'layout')
  redirect('/master')
}
