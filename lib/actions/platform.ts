'use server'

/**
 * Login mestre: entrar e sair de uma conta de cliente, e trocar o plano dela.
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
import { NOTE_MAX } from '@/lib/platform/plan-rules'
import { MASTER_ENTRY_COOKIE, MASTER_ENTRY_MAX_AGE } from '@/lib/platform/rules'
import { isDayKey } from '@/lib/utils/locale'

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

const planChangeSchema = z.object({
  workspaceId: workspaceIdSchema,
  plan: z.enum(['free', 'pro']),
  reason: z.string().min(1).max(40),
  note: z.string().max(NOTE_MAX),
  /** Último dia de Pro ('AAAA-MM-DD'); null = sem prazo. */
  expiresOn: z.string().refine(isDayKey).nullable(),
  /** A última troca que a tela conhecia: se o plano mudou depois, o banco recusa. */
  seenEvent: z.number().int().nullable(),
})

export type PlanChange = z.infer<typeof planChangeSchema>

const PLAN_ERRORS: Record<string, string> = {
  '42501': 'Seu login não tem permissão para trocar planos. Entre de novo.',
  P0002: 'Essa conta não existe mais. Volte para a lista de contas.',
  PF011: 'Esta conta tem uma assinatura paga. Para trocar ou cancelar, use o painel do Stripe.',
  PF012: 'O plano desta conta mudou depois que você abriu a ficha. Feche esta janela, confira o plano atual e tente de novo.',
  PF013: 'O plano já está assim: não havia nada para mudar.',
}

/** Troca o plano de um cliente. As regras e o registro da troca ficam no banco (platform_set_plan). */
export async function changeAccountPlan(input: PlanChange): Promise<{ error?: string }> {
  const parsed = planChangeSchema.safeParse(input)
  if (!parsed.success) return { error: 'Confira os dados da troca e tente de novo.' }
  const change = parsed.data

  const supabase = await createClient()
  const { error } = await supabase.rpc('platform_set_plan', {
    p_workspace_id: change.workspaceId,
    p_plan: change.plan,
    p_reason: change.reason,
    p_note: change.note,
    p_expires_on: change.plan === 'pro' ? change.expiresOn : null,
    p_seen_event: change.seenEvent,
  })
  // Também quando deu erro de tela antiga: a ficha volta com o plano atual.
  if (!error || error.code === 'PF012' || error.code === 'PF013') revalidatePath('/master', 'layout')
  if (!error) return {}
  if (error.code === 'PF010') return { error: error.message }
  if (PLAN_ERRORS[error.code]) return { error: PLAN_ERRORS[error.code] }
  console.error('[platform] platform_set_plan', error.code, error.message)
  return { error: 'Não foi possível trocar o plano agora. Tente de novo em instantes.' }
}
