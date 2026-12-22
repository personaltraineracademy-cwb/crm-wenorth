'use server'

import { redirect } from 'next/navigation'
import { cookies, headers } from 'next/headers'
import { createClient, getRequestAppUrl } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { ACTIVE_WORKSPACE_COOKIE } from '@/lib/supabase/workspace'
import { HAS_WORKSPACE_COOKIE, safeNextPath } from '@/lib/supabase/middleware'
import { acceptInvite } from '@/lib/actions/collaboration'
import { closeMasterEntry, getPlatformAccess } from '@/lib/platform/access'
import { MASTER_ENTRY_COOKIE, postLoginTarget } from '@/lib/platform/rules'
import { checkRateLimitKey, LOGIN_FAILURE_LIMIT, peekRateLimitKey, resetRateLimitKey } from '@/lib/api/rate-limit'
import {
  authErrorMessage,
  emailSchema,
  fullNameSchema,
  passwordSchema,
  GENERIC_AUTH_ERROR,
  RECOVERY_COOKIE,
} from '@/app/auth/rules'

/**
 * Resultado das ações de autenticação. Em caso de sucesso a ação redireciona
 * (não retorna). `notice` é um aviso que não é erro (ex.: "confirme seu e-mail").
 */
export type AuthActionResult = { error: string } | { notice: string }

const INVITE_PATH = /^\/invite\/([a-zA-Z0-9_-]+)$/

/** Cookies de workspace pertencem à conta anterior: limpar ao entrar/sair. */
async function clearWorkspaceCookies(): Promise<void> {
  const cookieStore = await cookies()
  cookieStore.delete(HAS_WORKSPACE_COOKIE)
  cookieStore.delete(ACTIVE_WORKSPACE_COOKIE)
  cookieStore.delete(MASTER_ENTRY_COOKIE)
}

async function hasAnyWorkspace(userId: string): Promise<boolean> {
  const service = createServiceClient()
  const { count } = await service
    .from('workspace_members')
    .select('*', { count: 'exact', head: true })
    .eq('user_id', userId)
  return (count ?? 0) > 0
}

/** Aceita o convite; se falhar, volta para a página do convite com o motivo. */
async function acceptInviteOrExplain(token: string, userId?: string): Promise<void> {
  const result = await acceptInvite(token, userId)
  // Só o código curto vai na URL (nunca texto, e-mail ou id do usuário).
  if (result.error) redirect(`/invite/${encodeURIComponent(token)}?erro=${result.code ?? 'falha'}`)
}

/**
 * Limite de tentativas erradas: depois de 5 senhas erradas em 15 minutos para
 * o mesmo e-mail a partir do mesmo endereço de rede, o login daquele e-mail
 * fica bloqueado para aquele endereço até a janela passar (mesmo com a senha
 * certa), para impedir adivinhação de senha. A contagem é por e-mail + IP, e
 * não só por e-mail, para que ninguém consiga travar a conta de outra pessoa
 * errando a senha dela de propósito. Só as tentativas erradas contam; acertar
 * a senha zera a contagem. Com Upstash configurado a contagem vale entre todas
 * as instâncias do servidor; sem ele, vale por instância (lib/api/rate-limit).
 */
const LOGIN_LOCKED_MESSAGE =
  'Muitas tentativas erradas para este e-mail. Aguarde 15 minutos e tente de novo, ou use "Esqueceu a senha?".'

/** Chave da contagem: e-mail + IP de quem tenta (o primeiro do x-forwarded-for). */
async function loginAttemptKey(email: string): Promise<string> {
  let ip = ''
  try {
    const h = await headers()
    ip = (h.get('x-forwarded-for') ?? '').split(',')[0].trim() || (h.get('x-real-ip') ?? '').trim()
  } catch {
    // Fora de uma requisição: conta só pelo e-mail.
  }
  return `login:${email}|${ip.slice(0, 64) || 'sem-ip'}`
}

export async function signIn(
  email: string,
  password: string,
  next?: string
): Promise<AuthActionResult> {
  const parsedEmail = emailSchema.safeParse(email)
  if (!parsedEmail.success) return { error: 'E-mail inválido.' }
  if (!password) return { error: 'Informe a senha.' }

  const attemptKey = await loginAttemptKey(parsedEmail.data)
  const allowed = await peekRateLimitKey(attemptKey, LOGIN_FAILURE_LIMIT)
  if (!allowed.success) return { error: LOGIN_LOCKED_MESSAGE }

  const supabase = await createClient()
  const { data, error } = await supabase.auth.signInWithPassword({
    email: parsedEmail.data,
    password,
  })
  if (error || !data.user) {
    if (error?.code === 'invalid_credentials') await checkRateLimitKey(attemptKey, LOGIN_FAILURE_LIMIT)
    return { error: authErrorMessage(error, 'E-mail ou senha incorretos.') }
  }
  await resetRateLimitKey(attemptKey, LOGIN_FAILURE_LIMIT)

  await clearWorkspaceCookies()

  const destination = safeNextPath(next)

  // Veio de um link de convite: aceita aqui (Server Action pode gravar cookies).
  const inviteMatch = destination?.match(INVITE_PATH)
  if (inviteMatch) {
    await acceptInviteOrExplain(inviteMatch[1], data.user.id)
    redirect('/dashboard')
  }

  // Direto para a tela certa (sem segundo redirecionamento do middleware):
  // sem workspace → onboarding; login mestre → painel mestre.
  const [isMember, platform] = await Promise.all([hasAnyWorkspace(data.user.id), getPlatformAccess(data.user.id)])
  redirect(postLoginTarget({ next: destination, isMember, isPlatformAdmin: platform.isPlatformAdmin }))
}

export async function signUp(
  email: string,
  password: string,
  fullName: string,
  next?: string
): Promise<AuthActionResult> {
  const parsedEmail = emailSchema.safeParse(email)
  if (!parsedEmail.success) return { error: 'E-mail inválido.' }
  const parsedPassword = passwordSchema.safeParse(password)
  if (!parsedPassword.success) return { error: parsedPassword.error.issues[0]?.message ?? 'Senha inválida.' }
  const parsedName = fullNameSchema.safeParse(fullName)
  if (!parsedName.success) return { error: parsedName.error.issues[0]?.message ?? 'Nome inválido.' }

  const destination = safeNextPath(next)
  const inviteMatch = destination?.match(INVITE_PATH)
  // Depois de confirmar o e-mail, a pessoa volta para o convite ou para o onboarding.
  const afterConfirm = inviteMatch ? destination : '/onboarding'

  const supabase = await createClient()
  const { data, error } = await supabase.auth.signUp({
    email: parsedEmail.data,
    password: parsedPassword.data,
    options: {
      data: { full_name: parsedName.data },
      emailRedirectTo: `${await getRequestAppUrl()}/auth/callback?next=${encodeURIComponent(afterConfirm ?? '/onboarding')}`,
    },
  })

  const confirmNotice = {
    notice: `Se o e-mail ${parsedEmail.data} puder ser usado, você receberá um link de confirmação. Abra-o para ativar a conta e depois entre.`,
  }

  if (error) {
    // Não dizer se o e-mail já existe: a mesma resposta serve para os dois casos.
    if (error.code === 'user_already_exists' || error.code === 'email_exists') {
      return {
        error: 'Não foi possível criar a conta com este e-mail. Se você já tem conta, entre ou use "Esqueceu a senha?".',
      }
    }
    return { error: authErrorMessage(error, GENERIC_AUTH_ERROR) }
  }

  // Confirmação de e-mail ligada: não há sessão ainda. O Supabase também
  // devolve um usuário "falso" (sem identidades) quando o e-mail já existe.
  if (!data.session || !data.user) return confirmNotice

  await clearWorkspaceCookies()

  if (inviteMatch) {
    await acceptInviteOrExplain(inviteMatch[1], data.user.id)
    redirect('/dashboard')
  }

  redirect('/onboarding')
}

export async function signOut(): Promise<void> {
  const supabase = await createClient()
  await closeMasterEntry(supabase)
  await supabase.auth.signOut()
  await clearWorkspaceCookies()
  const cookieStore = await cookies()
  cookieStore.delete(RECOVERY_COOKIE)
  redirect('/login')
}

/**
 * "Esqueci a senha". Responde igual exista ou não a conta (o Supabase também
 * não diz). Só avisa quando é limite de tentativas ou falha do servidor.
 */
export async function resetPassword(email: string): Promise<{ error: string | null }> {
  const parsedEmail = emailSchema.safeParse(email)
  if (!parsedEmail.success) return { error: 'E-mail inválido.' }

  const supabase = await createClient()
  const { error } = await supabase.auth.resetPasswordForEmail(parsedEmail.data, {
    redirectTo: `${await getRequestAppUrl()}/auth/callback?next=/reset-password`,
  })

  if (error) {
    if (error.code === 'user_not_found') return { error: null }
    console.error('[auth] resetPasswordForEmail', error.code ?? error.status)
    return { error: authErrorMessage(error, 'Não foi possível enviar o link agora. Tente de novo em instantes.') }
  }
  return { error: null }
}

/**
 * Define a nova senha depois de abrir o link de recuperação. Só vale para a
 * sessão que acabou de passar pelo link (cookie pf_recovery, gravado pelo
 * /auth/callback), para não virar um jeito de trocar a senha sem a atual.
 */
export async function completePasswordReset(
  password: string,
  confirmPassword: string
): Promise<{ error: string }> {
  const parsedPassword = passwordSchema.safeParse(password)
  if (!parsedPassword.success) return { error: parsedPassword.error.issues[0]?.message ?? 'Senha inválida.' }
  if (password !== confirmPassword) return { error: 'As senhas não coincidem.' }

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  const cookieStore = await cookies()
  const recoveryFor = cookieStore.get(RECOVERY_COOKIE)?.value

  if (!user || !recoveryFor || recoveryFor !== user.id) {
    return {
      error: 'Este link de recuperação venceu ou já foi usado. Peça um novo link em "Esqueceu a senha?".',
    }
  }

  const { error } = await supabase.auth.updateUser({ password: parsedPassword.data })
  if (error) return { error: authErrorMessage(error, 'Não foi possível salvar a nova senha. Tente de novo.') }

  // Fecha a sessão aberta pelo link e manda entrar com a senha nova.
  cookieStore.delete(RECOVERY_COOKIE)
  await closeMasterEntry(supabase)
  await supabase.auth.signOut()
  await clearWorkspaceCookies()
  redirect('/login?senha=redefinida')
}
