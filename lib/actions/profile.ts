'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { toUserMessage } from '@/lib/utils/errors'
import {
  authErrorMessage,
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
