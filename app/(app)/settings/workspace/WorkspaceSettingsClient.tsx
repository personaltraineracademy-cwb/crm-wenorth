'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import {
  Copy,
  Crown,
  GitBranch,
  Globe,
  Info,
  Loader2,
  LogOut,
  MailOpen,
  MoreHorizontal,
  RotateCw,
  Shield,
  Trash2,
  UserMinus,
  UserPlus,
} from 'lucide-react'
import { toast } from 'sonner'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  inviteCollaborator,
  updateMemberRole,
  removeMember,
  leaveWorkspace,
  cancelInvite,
  resendInvite,
  type PendingInvite,
  type WorkspaceMember as Member,
} from '@/lib/actions/collaboration'
import { updateWorkspaceInfo } from '@/lib/actions/workspace-settings'
import { setMemberPipelineAccess } from '@/lib/actions/pipelines'
import { useFormatters } from '@/components/providers/workspace-locale-provider'
import { CURRENCY_OPTIONS, TIMEZONE_OPTIONS } from '@/lib/utils/locale'
import { WORKSPACE_NAME_MAX } from '@/app/auth/rules'

type Role = 'admin' | 'member'

const ROLE_ITEMS: { value: Role; label: string }[] = [
  { value: 'member', label: 'Membro' },
  { value: 'admin', label: 'Administrador' },
]

function roleLabel(role: Role): string {
  return role === 'admin' ? 'Administrador' : 'Membro'
}

function isRole(value: unknown): value is Role {
  return value === 'admin' || value === 'member'
}


type Workspace = {
  id: string
  name: string
  plan: 'free' | 'pro'
  owner_id: string
  timezone: string
  currency: string
}

interface WorkspaceSettingsClientProps {
  workspace: Workspace
  members: Member[]
  invites: PendingInvite[]
  currentUserId: string
  currentUserRole: Role
  /** Vagas restantes no plano (membros + convites pendentes). null = sem limite. */
  memberSlotsLeft: number | null
  /** Vagas ocupadas (membros + convites pendentes válidos) e o limite do plano (null = sem limite). */
  memberSlotsUsed: number
  memberSlotsLimit: number | null
  pipelines: { id: string; name: string }[]
  pipelineAccess: Record<string, string[]>
}

function getInitials(name: string | null | undefined): string {
  if (!name) return '?'
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?'
}

const CONNECTION_ERROR = 'Não foi possível falar com o servidor. Confira a conexão e tente de novo.'

/**
 * Chama a ação do servidor; se a chamada falhar (rede, servidor fora) devolve o erro
 * em vez de quebrar a tela. Com resposta 500 o Next resolve a ação sem valor, por isso
 * a resposta vazia também conta como falha.
 */
async function safeCall<T>(action: () => Promise<T>, onFail: T): Promise<T> {
  try {
    const result: T | undefined = await action()
    return result ?? onFail
  } catch {
    return onFail
  }
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

function Section({ title, description, children }: {
  title: string
  description?: string
  children: React.ReactNode
}) {
  return (
    <div
      className="overflow-hidden rounded-[20px]"
      style={{ background: 'linear-gradient(180deg,rgb(var(--pf-surface)) 0%,rgb(var(--pf-bg-soft)) 100%)', border: '1px solid rgb(var(--pf-line)/0.09)', boxShadow: '0 12px 32px rgba(0,0,0,0.14)' }}
    >
      <div className="px-4 py-5 sm:px-6" style={{ borderBottom: '1px solid rgb(var(--pf-line)/0.08)' }}>
        <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-[rgb(var(--pf-heading))]">{title}</h3>
        {description && <p className="mt-0.5 text-[13px] text-slate">{description}</p>}
      </div>
      <div className="px-4 py-5 sm:px-6">{children}</div>
    </div>
  )
}

export function WorkspaceSettingsClient({
  workspace,
  members,
  invites,
  currentUserId,
  currentUserRole,
  memberSlotsLeft,
  memberSlotsUsed,
  memberSlotsLimit,
  pipelines,
  pipelineAccess,
}: WorkspaceSettingsClientProps) {
  const router = useRouter()
  const fmt = useFormatters()
  const [activeTab, setActiveTab] = useState<'geral' | 'membros'>('geral')
  const [isPending, startTransition] = useTransition()

  const isAdmin = currentUserRole === 'admin'
  const isOwner = currentUserId === workspace.owner_id
  const owner = members.find((m) => m.user_id === workspace.owner_id)
  const ownerName = owner?.profiles?.full_name ?? 'o dono do workspace'

  // Geral
  const [wsName, setWsName] = useState(workspace.name)
  const [wsTimezone, setWsTimezone] = useState(workspace.timezone)
  const [wsCurrency, setWsCurrency] = useState(workspace.currency)
  const [isSavingWs, startSavingWs] = useTransition()
  const trimmedName = wsName.trim()
  const nameInvalid = trimmedName.length < 2 || trimmedName.length > WORKSPACE_NAME_MAX
  const wsDirty =
    trimmedName !== workspace.name || wsTimezone !== workspace.timezone || wsCurrency !== workspace.currency

  // Convite
  const [inviteEmail, setInviteEmail] = useState('')
  const [inviteRole, setInviteRole] = useState<Role>('member')
  const [inviting, setInviting] = useState(false)
  const [linkDialog, setLinkDialog] = useState<{ email: string; url: string; resent: boolean } | null>(null)
  const [busyInviteId, setBusyInviteId] = useState<string | null>(null)

  // Remover / sair
  const [confirmRemove, setConfirmRemove] = useState<Member | null>(null)
  const [removing, setRemoving] = useState(false)
  const [confirmLeave, setConfirmLeave] = useState(false)
  const [leaving, setLeaving] = useState(false)

  // Acesso a funis
  const [pipelineDialogMember, setPipelineDialogMember] = useState<Member | null>(null)
  const [pipelineSelection, setPipelineSelection] = useState<Set<string>>(new Set())
  const [savingPipelines, setSavingPipelines] = useState(false)

  const atMemberLimit = memberSlotsLeft !== null && memberSlotsLeft <= 0

  function memberPipelineIds(memberId: string): string[] {
    return pipelines.filter((p) => pipelineAccess[p.id]?.includes(memberId)).map((p) => p.id)
  }

  function openPipelineDialog(member: Member) {
    setPipelineSelection(new Set(memberPipelineIds(member.user_id)))
    setPipelineDialogMember(member)
  }

  function togglePipelineSelection(pipelineId: string) {
    setPipelineSelection((prev) => {
      const next = new Set(prev)
      if (next.has(pipelineId)) next.delete(pipelineId)
      else next.add(pipelineId)
      return next
    })
  }

  async function handleSavePipelineAccess() {
    if (!pipelineDialogMember) return
    setSavingPipelines(true)
    const { error } = await safeCall(
      () => setMemberPipelineAccess(pipelineDialogMember.user_id, Array.from(pipelineSelection)),
      { error: CONNECTION_ERROR }
    )
    setSavingPipelines(false)
    if (error) {
      toast.error(error)
    } else {
      toast.success('Acesso aos funis atualizado.')
      setPipelineDialogMember(null)
      router.refresh()
    }
  }

  function saveWorkspaceInfo(e: React.FormEvent) {
    e.preventDefault()
    if (!isAdmin || nameInvalid) return
    startSavingWs(async () => {
      const result = await safeCall(
        () => updateWorkspaceInfo({ name: trimmedName, timezone: wsTimezone, currency: wsCurrency }),
        { error: CONNECTION_ERROR }
      )
      if (result.error) {
        toast.error(result.error)
      } else {
        toast.success('Configurações do workspace salvas.')
        setWsName(trimmedName)
        router.refresh()
      }
    })
  }

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault()
    const email = inviteEmail.trim().toLowerCase()
    if (!email || inviting) return
    setInviting(true)
    const result = await safeCall(() => inviteCollaborator(email, inviteRole), { error: CONNECTION_ERROR })
    setInviting(false)
    if (result.error) {
      toast.error(result.error)
      return
    }
    setInviteEmail('')
    if (result.emailFailed && result.inviteUrl) {
      setLinkDialog({ email, url: result.inviteUrl, resent: false })
    } else {
      toast.success(`Convite enviado para ${email}.`)
    }
    router.refresh()
  }

  async function handleResend(invite: PendingInvite) {
    setBusyInviteId(invite.id)
    const result = await safeCall(() => resendInvite(invite.id), { error: CONNECTION_ERROR })
    setBusyInviteId(null)
    if (result.error) {
      toast.error(result.error)
      return
    }
    if (result.emailFailed && result.inviteUrl) {
      setLinkDialog({ email: invite.email, url: result.inviteUrl, resent: true })
    } else {
      toast.success(`Convite reenviado para ${invite.email}. A validade foi renovada por 7 dias.`)
    }
    router.refresh()
  }

  async function handleCopyLink(url: string) {
    if (await copyText(url)) toast.success('Link do convite copiado.')
    else toast.error('Não foi possível copiar. Selecione o link e copie manualmente.')
  }

  function handleRoleChange(member: Member, value: unknown) {
    if (!isRole(value) || value === member.role) return
    startTransition(async () => {
      const { error } = await safeCall(() => updateMemberRole(member.user_id, value), { error: CONNECTION_ERROR })
      if (error) {
        toast.error(error)
      } else {
        toast.success(`${member.profiles?.full_name ?? 'Membro'} agora é ${roleLabel(value)}.`)
        router.refresh()
      }
    })
  }

  async function handleRemove() {
    if (!confirmRemove) return
    setRemoving(true)
    const { error } = await safeCall(() => removeMember(confirmRemove.user_id), { error: CONNECTION_ERROR })
    setRemoving(false)
    if (error) {
      toast.error(error)
    } else {
      toast.success(`${confirmRemove.profiles?.full_name ?? 'Membro'} foi removido do workspace.`)
      setConfirmRemove(null)
      router.refresh()
    }
  }

  async function handleLeave() {
    setLeaving(true)
    const result = await safeCall(() => leaveWorkspace(), { error: CONNECTION_ERROR })
    if (result.error) {
      setLeaving(false)
      toast.error(result.error)
      return
    }
    toast.success(`Você saiu do workspace ${workspace.name}.`)
    // Recarga completa: o menu, o fuso e a moeda passam a ser do próximo workspace.
    window.location.assign(result.redirectTo ?? '/dashboard')
  }

  function handleCancelInvite(invite: PendingInvite) {
    setBusyInviteId(invite.id)
    startTransition(async () => {
      const { error } = await safeCall(() => cancelInvite(invite.id), { error: CONNECTION_ERROR })
      setBusyInviteId(null)
      if (error) toast.error(error)
      else {
        toast.success(`Convite para ${invite.email} cancelado.`)
        router.refresh()
      }
    })
  }

  const tabs = [
    { key: 'geral', label: 'Geral' },
    { key: 'membros', label: `Membros (${members.length})` },
  ] as const

  return (
    <div className="space-y-6">
      {/* Cabeçalho */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[20px] font-semibold tracking-[-0.02em] text-[rgb(var(--pf-heading))]">Workspace</h2>
          <p className="mt-0.5 break-words text-sm text-slate">
            Configurações e membros de <strong className="text-geyser">{workspace.name}</strong>
          </p>
        </div>
        <Badge variant={workspace.plan === 'pro' ? 'default' : 'secondary'} className="shrink-0 gap-1.5">
          {workspace.plan === 'pro' ? <Crown className="h-3 w-3" /> : <Shield className="h-3 w-3" />}
          Plano {workspace.plan === 'pro' ? 'Pro' : 'Free'}
        </Badge>
      </div>

      {!isAdmin && (
        <div
          role="status"
          className="flex items-start gap-3 rounded-xl px-4 py-3 text-sm text-geyser"
          style={{ background: 'rgb(var(--pf-line)/0.05)', border: '1px solid rgb(var(--pf-line)/0.12)' }}
        >
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate" aria-hidden />
          <p>
            Você é <strong>Membro</strong> deste workspace e vê esta tela só para consulta. Apenas administradores
            podem alterar o nome, o fuso, a moeda, os membros e os convites.
          </p>
        </div>
      )}

      {/* Abas */}
      <div
        role="tablist"
        aria-label="Seções do workspace"
        className="flex w-fit max-w-full rounded-xl p-1"
        style={{ background: 'rgb(var(--pf-bg-soft))', border: '1px solid rgb(var(--pf-line)/0.08)' }}
      >
        {tabs.map((tab) => (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.key}
            onClick={() => setActiveTab(tab.key)}
            className="rounded-lg px-4 py-1.5 text-sm font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-light/60"
            style={activeTab === tab.key
              ? { background: '#0e5a3c', color: '#ffffff' }
              : { color: 'rgb(var(--pf-slate))' }}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Aba: Geral */}
      {activeTab === 'geral' && (
        <div className="space-y-6">
          <Section
            title="Informações do workspace"
            description="Nome, fuso horário e moeda usados em todo o app (datas, horários e valores)."
          >
            <form onSubmit={saveWorkspaceInfo} className="flex flex-col gap-4 sm:max-w-sm">
              <div className="space-y-1.5">
                <Label htmlFor="ws-name">Nome do workspace</Label>
                <Input
                  id="ws-name"
                  value={wsName}
                  onChange={(e) => setWsName(e.target.value)}
                  placeholder="Ex.: Acme Ltda."
                  maxLength={WORKSPACE_NAME_MAX}
                  disabled={!isAdmin || isSavingWs}
                  aria-invalid={isAdmin && nameInvalid ? true : undefined}
                  aria-describedby="ws-name-help"
                />
                <p id="ws-name-help" className="text-xs text-slate">
                  {isAdmin && nameInvalid
                    ? `Use de 2 a ${WORKSPACE_NAME_MAX} caracteres.`
                    : `${trimmedName.length}/${WORKSPACE_NAME_MAX} caracteres`}
                </p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="ws-timezone">
                  <Globe className="mr-1.5 inline h-3.5 w-3.5 text-slate" aria-hidden />
                  Fuso horário
                </Label>
                <Select
                  items={TIMEZONE_OPTIONS}
                  value={wsTimezone}
                  onValueChange={(v) => { if (typeof v === 'string' && v) setWsTimezone(v) }}
                  disabled={!isAdmin || isSavingWs}
                >
                  <SelectTrigger id="ws-timezone" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TIMEZONE_OPTIONS.map((tz) => (
                      <SelectItem key={tz.value} value={tz.value}>{tz.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="ws-currency">Moeda</Label>
                <Select
                  items={CURRENCY_OPTIONS}
                  value={wsCurrency}
                  onValueChange={(v) => { if (typeof v === 'string' && v) setWsCurrency(v) }}
                  disabled={!isAdmin || isSavingWs}
                >
                  <SelectTrigger id="ws-currency" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CURRENCY_OPTIONS.map((c) => (
                      <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {isAdmin && (
                <div className="flex justify-end">
                  <Button type="submit" disabled={isSavingWs || nameInvalid || !wsDirty}>
                    {isSavingWs && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                    {isSavingWs ? 'Salvando...' : 'Salvar alterações'}
                  </Button>
                </div>
              )}
            </form>
          </Section>

          <Section
            title="Sair do workspace"
            description={isOwner
              ? 'Você é o dono deste workspace, por isso não pode sair dele.'
              : 'Você perde o acesso a este workspace. Para voltar, será preciso um novo convite.'}
          >
            {isOwner ? (
              <p className="text-sm text-slate">
                O dono continua sempre como administrador. Se não quiser mais usar este workspace, fale com o suporte.
              </p>
            ) : (
              <Button variant="outline" className="gap-2" onClick={() => setConfirmLeave(true)}>
                <LogOut className="h-4 w-4" />
                Sair do workspace
              </Button>
            )}
          </Section>
        </div>
      )}

      {/* Aba: Membros */}
      {activeTab === 'membros' && (
        <div className="space-y-6">
          {isAdmin && (
            <Section
              title="Convidar pessoa"
              description={atMemberLimit
                ? 'O plano Free permite até 2 pessoas, contando convites pendentes. Faça upgrade para o Pro, cancele um convite ou remova alguém para liberar vaga.'
                : 'Envie um convite por e-mail para adicionar alguém ao workspace.'}
            >
              {atMemberLimit ? (
                <Button variant="secondary" className="w-full sm:w-auto" nativeButton={false} render={<Link href="/settings/billing" />}>
                  Fazer upgrade para o Pro
                </Button>
              ) : (
                <form onSubmit={handleInvite} className="flex flex-col gap-2 sm:flex-row">
                  <Label htmlFor="invite-email" className="sr-only">E-mail da pessoa convidada</Label>
                  <Input
                    id="invite-email"
                    type="email"
                    autoComplete="off"
                    placeholder="email@empresa.com"
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    disabled={inviting}
                    maxLength={254}
                    required
                    className="flex-1"
                  />
                  <div className="flex gap-2">
                    <Select
                      items={ROLE_ITEMS}
                      value={inviteRole}
                      onValueChange={(v) => { if (isRole(v)) setInviteRole(v) }}
                      disabled={inviting}
                    >
                      <SelectTrigger className="w-40 shrink-0" aria-label="Papel da pessoa convidada">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {ROLE_ITEMS.map((r) => (
                          <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Button type="submit" disabled={!inviteEmail.trim() || inviting} className="shrink-0 gap-2">
                      {inviting ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}
                      Convidar
                    </Button>
                  </div>
                </form>
              )}
              {memberSlotsLimit !== null && (
                <p className="mt-3 text-xs text-slate">
                  Plano Free: {Math.min(memberSlotsUsed, memberSlotsLimit)} de {memberSlotsLimit} vagas usadas
                  {memberSlotsLeft !== null && memberSlotsLeft > 0
                    ? ` (${memberSlotsLeft === 1 ? 'resta 1' : `restam ${memberSlotsLeft}`})`
                    : ''}
                  . Membros e convites pendentes contam.
                </p>
              )}
            </Section>
          )}

          {/* Lista de membros */}
          <div
            className="overflow-hidden rounded-[20px]"
            style={{ background: 'rgb(var(--pf-surface))', border: '1px solid rgb(var(--pf-line)/0.09)' }}
          >
            <div className="px-4 py-4 sm:px-5" style={{ borderBottom: '1px solid rgb(var(--pf-line)/0.08)', background: 'rgb(var(--pf-line)/0.025)' }}>
              <h3 className="text-[11px] font-semibold uppercase tracking-[0.10em] text-slate">
                Membros · {members.length}
              </h3>
            </div>
            <ul>
              {members.map((member, idx) => {
                const name = member.profiles?.full_name
                const isCurrentUser = member.user_id === currentUserId
                const memberIsOwner = member.user_id === workspace.owner_id
                const isLast = idx === members.length - 1
                // O dono nunca pode ser rebaixado nem removido; o próprio usuário sai pela aba Geral.
                const canManage = isAdmin && !memberIsOwner
                const canRemove = canManage && !isCurrentUser

                return (
                  <li
                    key={member.user_id}
                    className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:px-5"
                    style={!isLast ? { borderBottom: '1px solid rgb(var(--pf-line)/0.06)' } : undefined}
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <Avatar className="h-8 w-8 shrink-0">
                        <AvatarFallback
                          className="text-xs font-semibold"
                          style={{ background: 'rgb(var(--pf-line)/0.10)', color: 'rgb(var(--pf-geyser))' }}
                        >
                          {getInitials(name)}
                        </AvatarFallback>
                      </Avatar>

                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-geyser">
                          {name ?? 'Usuário sem nome'}
                          {isCurrentUser && <span className="ml-1.5 text-xs text-slate">(você)</span>}
                        </p>
                        <p className="text-xs text-slate">Entrou em {fmt.date(member.joined_at)}</p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pl-11 sm:pl-0">
                      {memberIsOwner && (
                        <Badge variant="outline" className="gap-1 text-xs">
                          <Crown className="h-2.5 w-2.5" /> Dono
                        </Badge>
                      )}

                      {canManage ? (
                        <Select
                          items={ROLE_ITEMS}
                          value={member.role}
                          onValueChange={(v) => handleRoleChange(member, v)}
                          disabled={isPending}
                        >
                          <SelectTrigger size="sm" className="w-36 text-xs" aria-label={`Papel de ${name ?? 'membro'}`}>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {ROLE_ITEMS.map((r) => (
                              <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      ) : (
                        <Badge variant="secondary" className="text-xs">
                          {roleLabel(member.role)}
                        </Badge>
                      )}

                      {isAdmin && member.role === 'member' && (
                        <Button
                          variant="outline"
                          size="sm"
                          // Sem funil o vendedor não vê negócio nenhum: destaca para o admin liberar.
                          className={
                            memberPipelineIds(member.user_id).length === 0
                              ? 'h-8 gap-1.5 border-amber-500/50 text-xs text-amber-400'
                              : 'h-8 gap-1.5 text-xs'
                          }
                          title={memberPipelineIds(member.user_id).length === 0 ? 'Este membro ainda não vê nenhum funil. Clique para liberar.' : undefined}
                          onClick={() => openPipelineDialog(member)}
                        >
                          <GitBranch className="h-3.5 w-3.5" />
                          {memberPipelineIds(member.user_id).length === 0
                            ? 'Sem funil · liberar'
                            : `Funis · ${memberPipelineIds(member.user_id).length}`}
                        </Button>
                      )}

                      {member.role === 'admin' && (
                        <span className="text-xs text-slate">Acesso total</span>
                      )}

                      {canRemove && (
                        <DropdownMenu>
                          <DropdownMenuTrigger
                            render={
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8"
                                aria-label={`Mais ações para ${name ?? 'este membro'}`}
                              />
                            }
                          >
                            <MoreHorizontal className="h-4 w-4" />
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="min-w-44">
                            <DropdownMenuItem variant="destructive" onClick={() => setConfirmRemove(member)}>
                              <UserMinus className="h-4 w-4" />
                              Remover do workspace
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      )}
                    </div>
                  </li>
                )
              })}
            </ul>
          </div>

          {/* Convites pendentes (só administradores veem) */}
          {isAdmin && invites.length > 0 && (
            <div
              className="overflow-hidden rounded-[20px]"
              style={{ background: 'rgb(var(--pf-surface))', border: '1px solid rgb(var(--pf-line)/0.09)' }}
            >
              <div className="px-4 py-4 sm:px-5" style={{ borderBottom: '1px solid rgb(var(--pf-line)/0.08)', background: 'rgb(var(--pf-line)/0.025)' }}>
                <h3 className="text-[11px] font-semibold uppercase tracking-[0.10em] text-slate">
                  Convites pendentes · {invites.length}
                </h3>
              </div>
              <ul>
                {invites.map((invite, idx) => {
                  const isLast = idx === invites.length - 1
                  const busy = busyInviteId === invite.id
                  return (
                    <li
                      key={invite.id}
                      className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:px-5"
                      style={!isLast ? { borderBottom: '1px solid rgb(var(--pf-line)/0.06)' } : undefined}
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-3">
                        <div
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full"
                          style={{ background: 'rgb(var(--pf-line)/0.08)' }}
                        >
                          <MailOpen className="h-4 w-4 text-slate" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-geyser">{invite.email}</p>
                          {invite.expired ? (
                            <p className="text-xs text-amber-400">
                              Venceu em {fmt.date(invite.expires_at)}. Reenvie para renovar por 7 dias.
                            </p>
                          ) : (
                            <p className="text-xs text-slate">Vale até {fmt.date(invite.expires_at)}</p>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 pl-11 sm:pl-0">
                        <Badge variant="secondary" className="mr-1 text-xs">
                          {roleLabel(invite.role)}
                        </Badge>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8"
                          title="Copiar link do convite"
                          aria-label={`Copiar link do convite de ${invite.email}`}
                          disabled={invite.expired}
                          onClick={() => handleCopyLink(invite.invite_url)}
                        >
                          <Copy className="h-4 w-4 text-slate" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8"
                          title="Reenviar convite"
                          aria-label={`Reenviar convite para ${invite.email}`}
                          disabled={busy}
                          onClick={() => handleResend(invite)}
                        >
                          {busy ? <Loader2 className="h-4 w-4 animate-spin text-slate" /> : <RotateCw className="h-4 w-4 text-slate" />}
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8"
                          title="Cancelar convite"
                          aria-label={`Cancelar convite de ${invite.email}`}
                          disabled={busy}
                          onClick={() => handleCancelInvite(invite)}
                        >
                          <Trash2 className="h-4 w-4 text-slate hover:text-danger" />
                        </Button>
                      </div>
                    </li>
                  )
                })}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* Link do convite (e-mail não saiu) */}
      <Dialog open={!!linkDialog} onOpenChange={(open) => !open && setLinkDialog(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {linkDialog?.resent ? 'Convite renovado, mas o e-mail não saiu' : 'Convite criado, mas o e-mail não saiu'}
            </DialogTitle>
            <DialogDescription>
              Não conseguimos enviar o e-mail para <strong>{linkDialog?.email}</strong>. O convite já está valendo:
              copie o link abaixo e envie para a pessoa por outro meio (WhatsApp, chat...). Ela precisa entrar com
              esse mesmo e-mail para aceitar.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="invite-link">Link do convite</Label>
            <Input
              id="invite-link"
              readOnly
              value={linkDialog?.url ?? ''}
              onFocus={(e) => e.currentTarget.select()}
            />
          </div>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setLinkDialog(null)}>
              Fechar
            </Button>
            <Button className="gap-2" onClick={() => linkDialog && handleCopyLink(linkDialog.url)}>
              <Copy className="h-4 w-4" />
              Copiar link
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Confirmar remoção */}
      <Dialog open={!!confirmRemove} onOpenChange={(open) => { if (!open && !removing) setConfirmRemove(null) }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Remover do workspace</DialogTitle>
            <DialogDescription>
              <strong>{confirmRemove?.profiles?.full_name ?? 'Este membro'}</strong> perde o acesso a{' '}
              <strong>{workspace.name}</strong> na hora. Os leads, negócios e atividades em aberto dessa pessoa
              passam para <strong>{ownerName}</strong> (dono do workspace). Para voltar, será preciso um novo convite.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setConfirmRemove(null)} disabled={removing}>
              Cancelar
            </Button>
            <Button variant="destructive" onClick={handleRemove} disabled={removing}>
              {removing && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Remover
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Confirmar saída */}
      <Dialog open={confirmLeave} onOpenChange={(open) => { if (!leaving) setConfirmLeave(open) }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Sair do workspace</DialogTitle>
            <DialogDescription>
              Você perde o acesso a <strong>{workspace.name}</strong>. Os seus leads, negócios e atividades em aberto
              passam para <strong>{ownerName}</strong> (dono do workspace). Para voltar, será preciso um novo convite.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setConfirmLeave(false)} disabled={leaving}>
              Cancelar
            </Button>
            <Button variant="destructive" onClick={handleLeave} disabled={leaving}>
              {leaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Sair do workspace
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Acesso a funis */}
      <Dialog open={!!pipelineDialogMember} onOpenChange={(open) => { if (!open && !savingPipelines) setPipelineDialogMember(null) }}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Acesso aos funis</DialogTitle>
            <DialogDescription>
              <strong>{pipelineDialogMember?.profiles?.full_name ?? 'Este membro'}</strong> só verá os funis marcados
              abaixo e, dentro deles, só os leads e negócios atribuídos a ele.
            </DialogDescription>
          </DialogHeader>

          {pipelines.length === 0 ? (
            <p className="py-2 text-sm text-slate">Nenhum funil criado ainda.</p>
          ) : (
            <ul className="max-h-72 space-y-1 overflow-y-auto py-1">
              {pipelines.map((pipeline) => {
                const checked = pipelineSelection.has(pipeline.id)
                return (
                  <li key={pipeline.id}>
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={checked}
                      onClick={() => togglePipelineSelection(pipeline.id)}
                      className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-light/60"
                      style={{ background: checked ? 'rgb(var(--pf-brand-light)/0.08)' : 'transparent' }}
                    >
                      <span
                        className="flex h-4 w-4 shrink-0 items-center justify-center rounded"
                        style={checked
                          ? { background: '#0e5a3c', border: '1px solid #0e5a3c' }
                          : { border: '1px solid rgb(var(--pf-line)/0.3)' }}
                      >
                        {checked && <span className="h-2 w-2 rounded-[1px]" style={{ background: '#ffffff' }} />}
                      </span>
                      <span className="text-sm text-geyser">{pipeline.name}</span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}

          <DialogFooter>
            <Button variant="secondary" onClick={() => setPipelineDialogMember(null)} disabled={savingPipelines}>
              Cancelar
            </Button>
            <Button onClick={handleSavePipelineAccess} disabled={savingPipelines}>
              {savingPipelines && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Salvar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
