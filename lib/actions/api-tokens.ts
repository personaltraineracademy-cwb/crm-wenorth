'use server'

import { randomBytes } from 'crypto'
import { z } from 'zod'
import { revalidatePath } from 'next/cache'
import { requireAdmin } from '@/lib/auth/guards'
import { createServiceClient } from '@/lib/supabase/service'
import { toUserMessage } from '@/lib/utils/errors'
import { isDayKey, todayKey, zonedTimeToUtc, addDays } from '@/lib/utils/locale'
import { getWorkspaceLocaleById } from '@/lib/supabase/workspace-locale'
import { hashApiToken } from '@/lib/api/auth'
import { isScope } from '@/lib/api/scopes'
import type { Database } from '@/types/supabase'

/**
 * Tokens de API: só administradores criam, veem, revogam e excluem.
 * O token aparece em claro UMA vez (no retorno de createApiToken); no banco
 * fica só o hash SHA-256.
 */

export interface ApiTokenListItem {
  id: string
  name: string
  scopes: string[]
  last_used_at: string | null
  expires_at: string | null
  revoked_at: string | null
  created_at: string
}

const TOKEN_COLUMNS = 'id, name, scopes, last_used_at, expires_at, revoked_at, created_at'

export async function listApiTokens(): Promise<ApiTokenListItem[]> {
  const guard = await requireAdmin()
  if (!guard.ok) return []
  const { supabase, workspaceId } = guard.ctx

  const { data, error } = await supabase
    .from('api_tokens')
    .select(TOKEN_COLUMNS)
    .eq('workspace_id', workspaceId)
    .order('created_at', { ascending: false })

  if (error) return []
  return data
}

const ScopesSchema = z
  .array(z.string())
  .min(1, 'Selecione pelo menos um escopo.')
  .refine((list) => list.every(isScope), 'Há um escopo desconhecido na lista.')
  .transform((list) => Array.from(new Set(list)))

const CreateTokenSchema = z.object({
  name: z.string().trim().min(1, 'Informe o nome do token.').max(100, 'Nome com no máximo 100 caracteres.'),
  scopes: ScopesSchema,
  /** Último dia de validade, 'AAAA-MM-DD' no fuso do workspace. Vazio ou null = nunca vence. */
  expires_on: z.string().trim().nullable().optional(),
})

export async function createApiToken(input: {
  name: string
  scopes: string[]
  expires_on?: string | null
}): Promise<{ token?: string; data?: ApiTokenListItem; error?: string }> {
  const guard = await requireAdmin('Apenas administradores podem criar tokens de API.')
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId, isPlatformAdmin, defaultOwnerId } = guard.ctx

  const parsed = CreateTokenSchema.safeParse(input)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Dados inválidos.' }

  // Validade: vale até o fim do dia escolhido, no fuso do workspace.
  let expiresAt: string | null = null
  const day = parsed.data.expires_on || null
  if (day) {
    if (!isDayKey(day)) return { error: 'Data de validade inválida.' }
    const { timezone } = await getWorkspaceLocaleById(workspaceId)
    if (day < todayKey(timezone)) return { error: 'A data de validade precisa ser hoje ou uma data futura.' }
    const end = zonedTimeToUtc(addDays(day, 1), '00:00:00', timezone)
    if (Number.isNaN(end.getTime())) return { error: 'Data de validade inválida.' }
    expiresAt = new Date(end.getTime() - 1000).toISOString()
  }

  const rawToken = 'pf_' + randomBytes(32).toString('base64url')

  // O token só funciona enquanto quem o criou for admin da equipe. Pelo login
  // mestre ele fica em nome do dono da conta; como o banco só deixa cada pessoa
  // criar token em nome próprio, esse caso grava com a chave de serviço (o
  // papel e o workspace já foram conferidos acima).
  const writer = isPlatformAdmin ? createServiceClient() : supabase
  const { data, error } = await writer
    .from('api_tokens')
    .insert({
      workspace_id: workspaceId,
      created_by: defaultOwnerId,
      name: parsed.data.name,
      token_hash: hashApiToken(rawToken),
      scopes: parsed.data.scopes,
      expires_at: expiresAt,
    })
    .select(TOKEN_COLUMNS)
    .single()

  if (error) return { error: toUserMessage(error, 'Não foi possível criar o token.') }

  revalidatePath('/settings/developers')
  return { token: rawToken, data }
}

const IdSchema = z.string().uuid()

export async function revokeApiToken(id: string): Promise<{ error?: string }> {
  const guard = await requireAdmin('Apenas administradores podem revogar tokens de API.')
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId } = guard.ctx
  if (!IdSchema.safeParse(id).success) return { error: 'Token não encontrado.' }

  const { data, error } = await supabase
    .from('api_tokens')
    .update({ revoked_at: new Date().toISOString() })
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .is('revoked_at', null)
    .select('id')

  if (error) return { error: toUserMessage(error, 'Não foi possível revogar o token.') }
  if (!data || data.length === 0) return { error: 'Token não encontrado ou já revogado.' }

  revalidatePath('/settings/developers')
  return {}
}

export async function deleteApiToken(id: string): Promise<{ error?: string }> {
  const guard = await requireAdmin('Apenas administradores podem excluir tokens de API.')
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId } = guard.ctx
  if (!IdSchema.safeParse(id).success) return { error: 'Token não encontrado.' }

  const { data, error } = await supabase
    .from('api_tokens')
    .delete()
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .select('id')

  if (error) return { error: toUserMessage(error, 'Não foi possível excluir o token.') }
  if (!data || data.length === 0) return { error: 'Token não encontrado.' }

  revalidatePath('/settings/developers')
  return {}
}

const UpdateTokenSchema = z
  .object({
    name: z.string().trim().min(1, 'Informe o nome do token.').max(100).optional(),
    scopes: ScopesSchema.optional(),
  })
  .strict()

export async function updateApiToken(
  id: string,
  input: { name?: string; scopes?: string[] }
): Promise<{ error?: string }> {
  const guard = await requireAdmin('Apenas administradores podem alterar tokens de API.')
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId } = guard.ctx
  if (!IdSchema.safeParse(id).success) return { error: 'Token não encontrado.' }

  const parsed = UpdateTokenSchema.safeParse(input)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Dados inválidos.' }

  type ApiTokenUpdate = Database['public']['Tables']['api_tokens']['Update']
  const update: ApiTokenUpdate = {}
  if (parsed.data.name !== undefined) update.name = parsed.data.name
  if (parsed.data.scopes !== undefined) update.scopes = parsed.data.scopes
  if (Object.keys(update).length === 0) return {}

  const { data, error } = await supabase
    .from('api_tokens')
    .update(update)
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .select('id')

  if (error) return { error: toUserMessage(error, 'Não foi possível alterar o token.') }
  if (!data || data.length === 0) return { error: 'Token não encontrado.' }

  revalidatePath('/settings/developers')
  return {}
}
