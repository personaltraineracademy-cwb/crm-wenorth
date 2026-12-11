'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { getActiveWorkspaceId } from '@/lib/supabase/workspace'
import { requireAdmin } from '@/lib/auth/guards'
import { toUserMessage } from '@/lib/utils/errors'
import { isValidCurrency, isValidTimezone } from '@/lib/utils/locale'
import { WORKSPACE_NAME_MAX } from '@/app/auth/rules'

export async function getWorkspaceInfo() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return null

  let workspaceId: string
  try {
    workspaceId = await getActiveWorkspaceId()
  } catch {
    return null
  }

  const { data } = await supabase
    .from('workspaces')
    .select('id, name, slug, timezone, currency, owner_id')
    .eq('id', workspaceId)
    .single()

  return data
}

const workspaceInfoSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'O nome do workspace precisa ter pelo menos 2 caracteres.')
    .max(WORKSPACE_NAME_MAX, `O nome do workspace pode ter no máximo ${WORKSPACE_NAME_MAX} caracteres.`),
  timezone: z.string().refine((v) => isValidTimezone(v), 'Escolha um fuso horário válido.'),
  currency: z.string().refine((v) => isValidCurrency(v), 'Escolha uma moeda válida.'),
})

export async function updateWorkspaceInfo(input: {
  name: string
  timezone: string
  currency: string
}): Promise<{ error: string | null }> {
  const parsed = workspaceInfoSchema.safeParse(input)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Dados inválidos.' }

  const guard = await requireAdmin('Apenas administradores podem editar o workspace.')
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId } = guard.ctx

  // O banco só deixa o usuário alterar name, timezone e currency (e updated_at).
  const { data, error } = await supabase
    .from('workspaces')
    .update({
      name: parsed.data.name,
      timezone: parsed.data.timezone,
      currency: parsed.data.currency,
      updated_at: new Date().toISOString(),
    })
    .eq('id', workspaceId)
    .select('id')

  if (error) return { error: toUserMessage(error, 'Não foi possível salvar as configurações do workspace.') }
  if (!data || data.length === 0) return { error: 'Você não tem permissão para editar este workspace.' }

  // Nome, fuso e moeda aparecem no app inteiro (menu, valores e datas).
  revalidatePath('/', 'layout')
  return { error: null }
}
