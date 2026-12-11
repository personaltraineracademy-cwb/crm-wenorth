'use server'

import { revalidatePath } from 'next/cache'
import { cookies } from 'next/headers'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { getActiveWorkspaceId, ACTIVE_WORKSPACE_COOKIE } from '@/lib/supabase/workspace'
import { sendInviteEmail } from '@/lib/resend/invite'
import { requireAdmin, requireMember, NOT_AUTHENTICATED } from '@/lib/auth/guards'
import { getMemberQuota, getPlanLimitMessage, MEMBER_LIMIT_MESSAGE } from '@/lib/limits'
import { toUserMessage } from '@/lib/utils/errors'
import { getAppUrl } from '@/lib/app-url'

/** Cookie que o middleware usa para saber que o usuário já tem workspace. */
const HAS_WORKSPACE_COOKIE = 'pf_has_workspace'
const COOKIE_OPTIONS = { httpOnly: true, sameSite: 'lax' as const, path: '/' }
const ACTIVE_COOKIE_MAX_AGE = 60 * 60 * 24 * 30 // 30 dias
const HAS_WORKSPACE_MAX_AGE = 60 * 60 // 1 hora (o middleware confere de novo depois)

const OWNER_PROTECTED_MESSAGE =
  'O dono do workspace não pode ser removido nem deixar de ser administrador.'

// Formato de uuid sem exigir versão (há ids de teste/legado fora do padrão v4).
const uuidSchema = z
  .string()
  .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, 'Identificador inválido.')
const roleSchema = z.enum(['admin', 'member'], { message: 'Papel inválido.' })
const inviteEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, 'Informe o e-mail.')
  .max(254, 'E-mail longo demais.')
  .email('Informe um e-mail válido.')

function inviteUrlFor(token: string): string {
  return `${getAppUrl()}/invite/${token}`
}

async function setActiveWorkspaceCookies(workspaceId: string | null) {
  const cookieStore = await cookies()
  if (workspaceId) {
    cookieStore.set(ACTIVE_WORKSPACE_COOKIE, workspaceId, { ...COOKIE_OPTIONS, maxAge: ACTIVE_COOKIE_MAX_AGE })
    cookieStore.set(HAS_WORKSPACE_COOKIE, '1', { ...COOKIE_OPTIONS, maxAge: HAS_WORKSPACE_MAX_AGE })
  } else {
    cookieStore.delete(ACTIVE_WORKSPACE_COOKIE)
    cookieStore.delete(HAS_WORKSPACE_COOKIE)
  }
}

/** Nome que aparece no e-mail de convite: o nome do perfil, ou o e-mail. */
async function getInviterName(userId: string, fallbackEmail: string): Promise<string> {
  const service = createServiceClient()
  const { data } = await service.from('profiles').select('full_name').eq('id', userId).maybeSingle()
  const name = data?.full_name?.trim()
  return name || fallbackEmail || 'Um administrador'
}

/** Envia o e-mail do convite sem nunca lançar erro. */
async function trySendInvite(params: {
  to: string
  workspaceName: string
  inviteUrl: string
  inviterName: string
}): Promise<boolean> {
  try {
    const { error } = await sendInviteEmail(params)
    if (error) console.error('[convite] falha ao enviar e-mail:', error)
    return !error
  } catch (err) {
    console.error('[convite] falha ao enviar e-mail:', err)
    return false
  }
}

// ─── Trocar o workspace ativo ─────────────────────────────────────────────────

export async function switchWorkspace(workspaceId: string): Promise<{ error: string | null }> {
  const parsed = uuidSchema.safeParse(workspaceId)
  if (!parsed.success) return { error: 'Workspace inválido.' }

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: NOT_AUTHENTICATED }

  // Confere o vínculo com service role (a checagem é nossa, pelo id do usuário logado).
  const service = createServiceClient()
  const { count, error } = await service
    .from('workspace_members')
    .select('*', { count: 'exact', head: true })
    .eq('workspace_id', parsed.data)
    .eq('user_id', user.id)

  if (error) return { error: toUserMessage(error, 'Não foi possível trocar de workspace.') }
  if (!count) return { error: 'Você não faz parte deste workspace.' }

  await setActiveWorkspaceCookies(parsed.data)
  revalidatePath('/', 'layout')
  return { error: null }
}

// ─── Convidar ─────────────────────────────────────────────────────────────────

export type InviteResult = {
  error: string | null
  /** true quando o convite foi criado mas o e-mail não saiu. */
  emailFailed?: boolean
  /** Link do convite, para o admin copiar e enviar por outro meio. */
  inviteUrl?: string
}

export async function inviteCollaborator(
  email: string,
  role: 'admin' | 'member'
): Promise<InviteResult> {
  const parsedEmail = inviteEmailSchema.safeParse(email)
  if (!parsedEmail.success) return { error: parsedEmail.error.issues[0]?.message ?? 'Informe um e-mail válido.' }
  const parsedRole = roleSchema.safeParse(role)
  if (!parsedRole.success) return { error: 'Papel inválido.' }
  const normalizedEmail = parsedEmail.data

  const guard = await requireAdmin('Apenas administradores podem convidar pessoas.')
  if (!guard.ok) return { error: guard.error }
  const { workspaceId, userId, email: inviterEmail } = guard.ctx
  const service = createServiceClient()

  const { data: workspace } = await service
    .from('workspaces')
    .select('name')
    .eq('id', workspaceId)
    .maybeSingle()
  if (!workspace) return { error: 'Workspace não encontrado.' }

  // Já é membro? (o e-mail fica em auth.users; o time costuma ser pequeno)
  const { data: memberRows, error: membersError } = await service
    .from('workspace_members')
    .select('user_id')
    .eq('workspace_id', workspaceId)
  if (membersError) return { error: toUserMessage(membersError, 'Não foi possível enviar o convite.') }

  const memberEmails = await Promise.all(
    (memberRows ?? []).map(async (row) => {
      const { data } = await service.auth.admin.getUserById(row.user_id)
      return data.user?.email?.toLowerCase() ?? null
    })
  )
  if (memberEmails.includes(normalizedEmail)) {
    return { error: 'Esta pessoa já faz parte do workspace.' }
  }

  // Já tem convite pendente e válido? (o banco grava o e-mail em minúsculas)
  const { data: pending } = await service
    .from('workspace_invites')
    .select('id')
    .eq('workspace_id', workspaceId)
    .eq('email', normalizedEmail)
    .is('accepted_at', null)
    .gt('expires_at', new Date().toISOString())
    .maybeSingle()
  if (pending) {
    return { error: 'Já existe um convite pendente para este e-mail. Use "Reenviar" ou "Copiar link" na lista de convites.' }
  }

  // Aviso antecipado do limite do plano (o banco também barra: PF002).
  const quota = await getMemberQuota(workspaceId)
  if (quota.remaining !== null && quota.remaining <= 0) return { error: MEMBER_LIMIT_MESSAGE }

  const { data: invite, error: inviteError } = await service
    .from('workspace_invites')
    .insert({
      workspace_id: workspaceId,
      email: normalizedEmail,
      role: parsedRole.data,
      invited_by: userId,
    })
    .select('token')
    .single()

  if (inviteError || !invite) {
    const limit = getPlanLimitMessage(inviteError)
    if (limit) return { error: limit }
    if (inviteError?.code === '23505') {
      return { error: 'Já existe um convite pendente para este e-mail.' }
    }
    return { error: toUserMessage(inviteError, 'Não foi possível criar o convite.') }
  }

  const inviteUrl = inviteUrlFor(invite.token)
  const sent = await trySendInvite({
    to: normalizedEmail,
    workspaceName: workspace.name,
    inviteUrl,
    inviterName: await getInviterName(userId, inviterEmail),
  })

  // O convite existe de qualquer jeito: a lista precisa mostrá-lo.
  revalidatePath('/settings/workspace')

  if (!sent) return { error: null, emailFailed: true, inviteUrl }
  return { error: null, inviteUrl }
}

// ─── Reenviar convite ─────────────────────────────────────────────────────────

/** Reenvia o e-mail do convite e renova a validade por mais 7 dias. */
export async function resendInvite(inviteId: string): Promise<InviteResult> {
  const parsed = uuidSchema.safeParse(inviteId)
  if (!parsed.success) return { error: 'Convite inválido.' }

  const guard = await requireAdmin('Apenas administradores podem reenviar convites.')
  if (!guard.ok) return { error: guard.error }
  const { workspaceId, userId, email: inviterEmail } = guard.ctx
  const service = createServiceClient()

  // Convite vencido não conta no limite do plano: renová-lo ocupa uma vaga de novo.
  // O gatilho do banco só confere o limite no INSERT, então a checagem fica aqui.
  const { data: current } = await service
    .from('workspace_invites')
    .select('expires_at')
    .eq('id', parsed.data)
    .eq('workspace_id', workspaceId)
    .is('accepted_at', null)
    .maybeSingle()
  if (!current) return { error: 'Convite não encontrado. Ele pode ter sido aceito ou cancelado.' }
  if (new Date(current.expires_at).getTime() <= Date.now()) {
    const quota = await getMemberQuota(workspaceId)
    if (quota.remaining !== null && quota.remaining <= 0) return { error: MEMBER_LIMIT_MESSAGE }
  }

  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString()
  const { data: invite, error } = await service
    .from('workspace_invites')
    .update({ expires_at: expiresAt })
    .eq('id', parsed.data)
    .eq('workspace_id', workspaceId)
    .is('accepted_at', null)
    .select('email, token')
    .maybeSingle()

  if (error) return { error: toUserMessage(error, 'Não foi possível reenviar o convite.') }
  if (!invite) return { error: 'Convite não encontrado. Ele pode ter sido aceito ou cancelado.' }

  const { data: workspace } = await service
    .from('workspaces')
    .select('name')
    .eq('id', workspaceId)
    .maybeSingle()

  const inviteUrl = inviteUrlFor(invite.token)
  const sent = await trySendInvite({
    to: invite.email,
    workspaceName: workspace?.name ?? 'WeNorth CRM',
    inviteUrl,
    inviterName: await getInviterName(userId, inviterEmail),
  })

  revalidatePath('/settings/workspace')
  if (!sent) return { error: null, emailFailed: true, inviteUrl }
  return { error: null, inviteUrl }
}

// ─── Aceitar convite ──────────────────────────────────────────────────────────

export type AcceptInviteErrorCode =
  | 'nao-logado'
  | 'invalido'
  | 'usado'
  | 'vencido'
  | 'outro-email'
  | 'limite'
  | 'falha'

export type AcceptInviteResult = {
  error: string | null
  /** Motivo da recusa, para a tela do convite mostrar a mensagem certa. */
  code?: AcceptInviteErrorCode
}

/** Conta recém-criada (cadastro feito agora pelo link do convite). */
const NEW_ACCOUNT_WINDOW_MS = 15 * 60 * 1000

export async function acceptInvite(
  token: string,
  overrideUserId?: string
): Promise<AcceptInviteResult> {
  if (typeof token !== 'string' || !/^[a-zA-Z0-9_-]{16,128}$/.test(token)) {
    return { error: 'Convite inválido ou não encontrado.', code: 'invalido' }
  }

  const supabase = await createClient()
  const service = createServiceClient()
  const { data: { user: sessionUser } } = await supabase.auth.getUser()

  // Quem está aceitando. O id vindo de fora (cadastro feito agora) só vale para
  // uma conta criada há poucos minutos e nunca no lugar de outro usuário logado:
  // assim ninguém coloca uma conta antiga de outra pessoa num workspace.
  let userId: string
  let userEmail: string | undefined
  if (sessionUser) {
    if (overrideUserId && overrideUserId !== sessionUser.id) {
      return { error: 'Não foi possível aceitar o convite com esta conta.', code: 'falha' }
    }
    userId = sessionUser.id
    userEmail = sessionUser.email
  } else if (overrideUserId && uuidSchema.safeParse(overrideUserId).success) {
    const { data } = await service.auth.admin.getUserById(overrideUserId)
    const created = data.user?.created_at ? new Date(data.user.created_at).getTime() : 0
    if (!data.user || Date.now() - created > NEW_ACCOUNT_WINDOW_MS) {
      return { error: 'Entre na sua conta para aceitar o convite.', code: 'nao-logado' }
    }
    userId = data.user.id
    userEmail = data.user.email
  } else {
    return { error: 'Entre na sua conta para aceitar o convite.', code: 'nao-logado' }
  }

  // O convite é lido com service role: quem aceita ainda não é membro.
  const { data: invite } = await service
    .from('workspace_invites')
    .select('id, workspace_id, email, role, accepted_at, expires_at')
    .eq('token', token)
    .maybeSingle()

  if (!invite) return { error: 'Convite inválido ou não encontrado.', code: 'invalido' }
  if (invite.accepted_at) return { error: 'Este convite já foi utilizado.', code: 'usado' }
  if (new Date(invite.expires_at).getTime() < Date.now()) {
    return { error: 'Este convite expirou. Peça um novo convite ao administrador do workspace.', code: 'vencido' }
  }

  if (!userEmail || userEmail.trim().toLowerCase() !== invite.email.trim().toLowerCase()) {
    return {
      error: `Este convite foi enviado para ${invite.email}. Entre com essa conta para aceitar.`,
      code: 'outro-email',
    }
  }

  const { data: existing } = await service
    .from('workspace_members')
    .select('user_id')
    .eq('workspace_id', invite.workspace_id)
    .eq('user_id', userId)
    .maybeSingle()

  if (!existing) {
    const { error: memberError } = await service
      .from('workspace_members')
      .insert({ workspace_id: invite.workspace_id, user_id: userId, role: invite.role })

    if (memberError) {
      const limit = getPlanLimitMessage(memberError)
      if (limit) {
        return {
          error: 'O workspace atingiu o limite de pessoas do plano Free. Peça ao administrador para liberar uma vaga ou fazer upgrade para o Pro.',
          code: 'limite',
        }
      }
      return { error: toUserMessage(memberError, 'Não foi possível aceitar o convite.'), code: 'falha' }
    }
  }

  // Só marca se ainda estiver pendente (dois cliques ao mesmo tempo não duplicam nada).
  const { error: markError } = await service
    .from('workspace_invites')
    .update({ accepted_at: new Date().toISOString() })
    .eq('id', invite.id)
    .is('accepted_at', null)
  if (markError) console.error('[convite] não marcou como aceito:', markError.message)

  await setActiveWorkspaceCookies(invite.workspace_id)
  revalidatePath('/', 'layout')
  return { error: null }
}

// ─── Mudar papel ──────────────────────────────────────────────────────────────

async function getWorkspaceOwnerId(workspaceId: string): Promise<string | null> {
  const service = createServiceClient()
  const { data } = await service.from('workspaces').select('owner_id').eq('id', workspaceId).maybeSingle()
  return data?.owner_id ?? null
}

export async function updateMemberRole(
  memberId: string,
  newRole: 'admin' | 'member'
): Promise<{ error: string | null }> {
  const parsedId = uuidSchema.safeParse(memberId)
  const parsedRole = roleSchema.safeParse(newRole)
  if (!parsedId.success || !parsedRole.success) return { error: 'Dados inválidos.' }

  const guard = await requireAdmin('Apenas administradores podem alterar papéis.')
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId } = guard.ctx

  const ownerId = await getWorkspaceOwnerId(workspaceId)
  if (parsedId.data === ownerId && parsedRole.data !== 'admin') {
    return { error: OWNER_PROTECTED_MESSAGE }
  }

  const { data, error } = await supabase
    .from('workspace_members')
    .update({ role: parsedRole.data })
    .eq('workspace_id', workspaceId)
    .eq('user_id', parsedId.data)
    .select('user_id')

  if (error) return { error: toUserMessage(error, 'Não foi possível alterar o papel.') }
  if (!data || data.length === 0) return { error: 'Membro não encontrado neste workspace.' }

  revalidatePath('/', 'layout')
  return { error: null }
}

// ─── Remover membro ───────────────────────────────────────────────────────────

/**
 * Admin remove outra pessoa do workspace. Os leads, negócios e atividades
 * abertas dela passam para o dono do workspace (gatilho no banco).
 * Para sair do workspace, use leaveWorkspace().
 */
export async function removeMember(memberId: string): Promise<{ error: string | null }> {
  const parsed = uuidSchema.safeParse(memberId)
  if (!parsed.success) return { error: 'Membro inválido.' }

  const guard = await requireAdmin('Apenas administradores podem remover membros.')
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId, userId } = guard.ctx

  if (parsed.data === userId) {
    return { error: 'Para sair do workspace, use o botão "Sair do workspace".' }
  }

  const ownerId = await getWorkspaceOwnerId(workspaceId)
  if (parsed.data === ownerId) return { error: OWNER_PROTECTED_MESSAGE }

  const { data, error } = await supabase
    .from('workspace_members')
    .delete()
    .eq('workspace_id', workspaceId)
    .eq('user_id', parsed.data)
    .select('user_id')

  if (error) return { error: toUserMessage(error, 'Não foi possível remover o membro.') }
  if (!data || data.length === 0) return { error: 'Membro não encontrado neste workspace.' }

  revalidatePath('/', 'layout')
  return { error: null }
}

// ─── Sair do workspace ────────────────────────────────────────────────────────

/**
 * O próprio usuário sai do workspace ativo. Os leads, negócios e atividades
 * abertas dele passam para o dono. Devolve para onde a tela deve ir: outro
 * workspace do usuário (/dashboard) ou o onboarding, com os cookies já certos.
 */
export async function leaveWorkspace(): Promise<{ error: string | null; redirectTo?: string }> {
  const guard = await requireMember()
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId, userId } = guard.ctx

  const ownerId = await getWorkspaceOwnerId(workspaceId)
  if (ownerId === userId) {
    return { error: 'Você é o dono deste workspace e não pode sair dele.' }
  }

  const { data, error } = await supabase
    .from('workspace_members')
    .delete()
    .eq('workspace_id', workspaceId)
    .eq('user_id', userId)
    .select('user_id')

  if (error) return { error: toUserMessage(error, 'Não foi possível sair do workspace.') }
  if (!data || data.length === 0) return { error: 'Você já não faz parte deste workspace.' }

  const service = createServiceClient()
  const { data: next } = await service
    .from('workspace_members')
    .select('workspace_id')
    .eq('user_id', userId)
    .order('joined_at', { ascending: true })
    .limit(1)
    .maybeSingle()

  await setActiveWorkspaceCookies(next?.workspace_id ?? null)
  revalidatePath('/', 'layout')
  return { error: null, redirectTo: next ? '/dashboard' : '/onboarding' }
}

// ─── Cancelar convite ─────────────────────────────────────────────────────────

export async function cancelInvite(inviteId: string): Promise<{ error: string | null }> {
  const parsed = uuidSchema.safeParse(inviteId)
  if (!parsed.success) return { error: 'Convite inválido.' }

  const guard = await requireAdmin('Apenas administradores podem cancelar convites.')
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId } = guard.ctx

  const { data, error } = await supabase
    .from('workspace_invites')
    .delete()
    .eq('id', parsed.data)
    .eq('workspace_id', workspaceId)
    .is('accepted_at', null)
    .select('id')

  if (error) return { error: toUserMessage(error, 'Não foi possível cancelar o convite.') }
  if (!data || data.length === 0) {
    return { error: 'Convite não encontrado. Ele pode ter sido aceito ou cancelado.' }
  }

  revalidatePath('/settings/workspace')
  return { error: null }
}

// ─── Membros e convites pendentes ─────────────────────────────────────────────

export type WorkspaceMember = {
  user_id: string
  role: 'admin' | 'member'
  joined_at: string
  profiles: { full_name: string | null; avatar_url: string | null } | null
}

export type PendingInvite = {
  id: string
  email: string
  role: 'admin' | 'member'
  created_at: string
  expires_at: string
  /** Link do convite (só administradores leem convites). */
  invite_url: string
  /** Venceu: não vale mais nem ocupa vaga, mas pode ser reenviado ou cancelado. */
  expired: boolean
}

export async function getWorkspaceMembers() {
  const supabase = await createClient()
  const workspaceId = await getActiveWorkspaceId()

  const [{ data: rawMembers }, { data: rawInvites }, { data: workspace }] = await Promise.all([
    supabase
      .from('workspace_members')
      .select('user_id, role, joined_at')
      .eq('workspace_id', workspaceId)
      .order('joined_at', { ascending: true }),

    // A RLS só deixa administradores lerem convites (Membro recebe lista vazia).
    supabase
      .from('workspace_invites')
      .select('id, email, role, token, created_at, expires_at')
      .eq('workspace_id', workspaceId)
      .is('accepted_at', null)
      .order('created_at', { ascending: false }),

    supabase
      .from('workspaces')
      .select('id, name, plan, owner_id')
      .eq('id', workspaceId)
      .single(),
  ])

  const memberList = rawMembers ?? []
  const userIds = memberList.map((m) => m.user_id)

  const profileMap: Record<string, { full_name: string | null; avatar_url: string | null }> = {}
  if (userIds.length > 0) {
    const { data: profiles } = await supabase
      .from('profiles')
      .select('id, full_name, avatar_url')
      .in('id', userIds)

    for (const p of profiles ?? []) {
      profileMap[p.id] = { full_name: p.full_name, avatar_url: p.avatar_url }
    }
  }

  const members: WorkspaceMember[] = memberList.map((m) => ({
    user_id: m.user_id,
    role: m.role,
    joined_at: m.joined_at,
    profiles: profileMap[m.user_id] ?? null,
  }))

  const now = Date.now()
  const invites: PendingInvite[] = (rawInvites ?? []).map((i) => ({
    id: i.id,
    email: i.email,
    role: i.role,
    created_at: i.created_at,
    expires_at: i.expires_at,
    invite_url: inviteUrlFor(i.token),
    expired: new Date(i.expires_at).getTime() <= now,
  }))

  return { members, invites, workspace }
}

// ─── Conferir o workspace ativo (abas abertas) ────────────────────────────────

/**
 * Workspace ativo de verdade agora (cookie conferido no banco). O menu lateral
 * usa para perceber, numa aba antiga, que a pessoa saiu, foi removida ou trocou
 * de workspace em outra aba. null = sem sessão ou sem workspace.
 */
export async function getActiveWorkspaceForSync(): Promise<string | null> {
  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  if (!claimsData?.claims?.sub) return null
  try {
    return await getActiveWorkspaceId()
  } catch {
    // Sem workspace, getActiveWorkspaceId redireciona (lança): aqui só informamos.
    return null
  }
}
