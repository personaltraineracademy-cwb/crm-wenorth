'use server'

import { revalidatePath } from 'next/cache'
import { createClient, getRequestAppUrl } from '@/lib/supabase/server'
import { toUserMessage } from '@/lib/utils/errors'
import {
  authErrorMessage,
  emailSchema,
  fullNameSchema,
  passwordSchema,
} from '@/app/auth/rules'

const SESSION_EXPIRED = 'Sua sessão expirou. Entre novamente.'

export async function getProfile() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null

  const { data } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .maybeSingle()

  return {
    profile: data,
    email: user.email ?? '',
    /** E-mail novo aguardando confirmação (troca de e-mail pendente). */
    pendingEmail: user.new_email ?? null,
  }
}

export async function updateProfile({ fullName }: { fullName: string }) {
  const parsed = fullNameSchema.safeParse(typeof fullName === 'string' ? fullName : '')
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Nome inválido.' }

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: SESSION_EXPIRED }

  const { error } = await supabase
    .from('profiles')
    .update({ full_name: parsed.data, updated_at: new Date().toISOString() })
    .eq('id', user.id)

  if (error) return { error: toUserMessage(error, 'Não foi possível salvar o nome.') }

  // O nome aparece no menu lateral e nas listas de membros.
  revalidatePath('/', 'layout')
  return { error: null }
}

/**
 * Troca de e-mail. O Supabase envia um link de confirmação (para o e-mail novo
 * e, com "secure email change", também para o atual); a troca só vale depois
 * de confirmada. Pede a senha atual para não deixar uma sessão esquecida
 * aberta tomar a conta.
 */
export async function updateEmail({
  newEmail,
  currentPassword,
}: {
  newEmail: string
  currentPassword: string
}): Promise<{ error: string | null; notice?: string }> {
  const parsed = emailSchema.safeParse(typeof newEmail === 'string' ? newEmail : '')
  if (!parsed.success) return { error: 'E-mail inválido.' }
  if (!currentPassword) return { error: 'Informe sua senha atual para trocar o e-mail.' }

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user?.email) return { error: SESSION_EXPIRED }
  if (parsed.data === user.email.toLowerCase()) return { error: 'Este já é o seu e-mail atual.' }

  const { error: signInError } = await supabase.auth.signInWithPassword({
    email: user.email,
    password: currentPassword,
  })
  if (signInError) {
    return {
      error: signInError.code === 'invalid_credentials'
        ? 'Senha atual incorreta.'
        : authErrorMessage(signInError),
    }
  }

  const { error } = await supabase.auth.updateUser(
    { email: parsed.data },
    { emailRedirectTo: `${await getRequestAppUrl()}/auth/callback?next=${encodeURIComponent('/settings/account?email=confirmado')}` }
  )
  if (error) {
    if (error.code === 'email_exists' || error.code === 'user_already_exists') {
      return { error: 'Não foi possível usar este e-mail. Escolha outro endereço.' }
    }
    return { error: authErrorMessage(error, 'Não foi possível trocar o e-mail. Tente de novo.') }
  }

  revalidatePath('/settings/account')
  return {
    error: null,
    notice: `Enviamos um link de confirmação para ${parsed.data}. O e-mail só muda depois que você abrir o link (confira também a caixa do e-mail atual).`,
  }
}

export async function updatePassword({
  currentPassword,
  newPassword,
  confirmPassword,
}: {
  currentPassword: string
  newPassword: string
  /** Opcional para manter compatibilidade; quando vier, precisa ser igual. */
  confirmPassword?: string
}) {
  if (!currentPassword) return { error: 'Informe a senha atual.' }
  const parsed = passwordSchema.safeParse(typeof newPassword === 'string' ? newPassword : '')
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Senha inválida.' }
  if (confirmPassword !== undefined && confirmPassword !== newPassword) {
    return { error: 'As senhas não coincidem.' }
  }
  if (currentPassword === newPassword) {
    return { error: 'A nova senha precisa ser diferente da senha atual.' }
  }

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user?.email) return { error: SESSION_EXPIRED }

  // Confere a senha atual entrando de novo com ela.
  const { error: signInError } = await supabase.auth.signInWithPassword({
    email: user.email,
    password: currentPassword,
  })
  if (signInError) {
    return {
      error: signInError.code === 'invalid_credentials'
        ? 'Senha atual incorreta.'
        : authErrorMessage(signInError),
    }
  }

  const { error } = await supabase.auth.updateUser({ password: parsed.data })
  if (error) return { error: authErrorMessage(error, 'Não foi possível alterar a senha. Tente de novo.') }

  return { error: null }
}
