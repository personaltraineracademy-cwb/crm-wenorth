'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Lock, Mail, User } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { updateProfile, updatePassword, updateEmail } from '@/lib/actions/profile'
import { NAME_MAX, PASSWORD_MIN } from '@/app/auth/rules'
import { useDensity, type Density } from '@/lib/hooks/useDensity'
import type { Profile } from '@/types/supabase'

interface AccountSettingsClientProps {
  profile: Profile | null
  email: string
  pendingEmail?: string | null
  emailConfirmed?: boolean
  /** Voltou de um link de troca de e-mail inválido, usado ou vencido. */
  emailLinkInvalid?: boolean
}

const SESSION_EXPIRED = 'Sua sessão expirou. Entre novamente.'
const NETWORK_ERROR = 'Não foi possível falar com o servidor. Confira a conexão e tente de novo.'

function Section({ title, description, children }: {
  title: string
  description: string
  children: React.ReactNode
}) {
  return (
    <div
      className="overflow-hidden rounded-[20px]"
      style={{ background: 'linear-gradient(180deg,rgb(var(--pf-surface)) 0%,rgb(var(--pf-bg-soft)) 100%)', border: '1px solid rgb(var(--pf-line)/0.09)', boxShadow: '0 12px 32px rgba(0,0,0,0.14)' }}
    >
      <div className="px-6 py-5" style={{ borderBottom: '1px solid rgb(var(--pf-line)/0.08)' }}>
        <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-[rgb(var(--pf-heading))]">{title}</h3>
        <p className="mt-0.5 text-[13px] text-slate">{description}</p>
      </div>
      <div className="px-6 py-5">
        {children}
      </div>
    </div>
  )
}

const DENSITY_OPTIONS: { value: Density; label: string; desc: string }[] = [
  { value: 'compact',  label: 'Compacto',  desc: 'Mais itens, menos espaço' },
  { value: 'normal',   label: 'Normal',    desc: 'Tamanho padrão (recomendado)' },
  { value: 'spacious', label: 'Espaçoso',  desc: 'Textos e espaçamentos maiores' },
]

export function AccountSettingsClient({ profile, email, pendingEmail, emailConfirmed, emailLinkInvalid }: AccountSettingsClientProps) {
  const router = useRouter()
  const savedName = profile?.full_name ?? ''
  const [fullName, setFullName] = useState(savedName)
  const [newEmail, setNewEmail] = useState('')
  const [emailPassword, setEmailPassword] = useState('')
  const [emailNotice, setEmailNotice] = useState<string | null>(
    emailLinkInvalid
      ? 'Este link de confirmação é inválido, já foi usado ou venceu. Confira o e-mail abaixo; se ainda não mudou, peça a troca de novo.'
      : emailConfirmed
        ? pendingEmail
          ? `Confirmação recebida. Para concluir a troca para ${pendingEmail}, abra também o link enviado ao outro endereço.`
          : `E-mail confirmado. Agora você entra com ${email}.`
        : null
  )
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [density, setDensity] = useDensity()

  const [isProfilePending, startProfileTransition] = useTransition()
  const [isPasswordPending, startPasswordTransition] = useTransition()
  const [isEmailPending, startEmailTransition] = useTransition()

  /** Mostra o erro; se a sessão expirou, leva ao login e volta para cá depois. */
  function handleError(message: string) {
    toast.error(message)
    if (message === SESSION_EXPIRED) {
      router.push(`/login?next=${encodeURIComponent('/settings/account')}`)
    }
  }

  const initials = (profile?.full_name ?? email)
    .split(' ')
    .map((w) => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase()

  const trimmedName = fullName.trim()
  const nameChanged = trimmedName !== savedName.trim()
  const nameValid = trimmedName.length >= 2 && trimmedName.length <= NAME_MAX

  function saveProfile() {
    if (!nameValid) {
      toast.error('O nome precisa ter pelo menos 2 caracteres.')
      return
    }
    startProfileTransition(async () => {
      try {
        const result = await updateProfile({ fullName: trimmedName })
        if (result.error) {
          handleError(result.error)
        } else {
          setFullName(trimmedName)
          toast.success('Nome atualizado.')
          router.refresh()
        }
      } catch {
        toast.error(NETWORK_ERROR)
      }
    })
  }

  function saveEmail() {
    setEmailNotice(null)
    startEmailTransition(async () => {
      try {
        const result = await updateEmail({ newEmail, currentPassword: emailPassword })
        if (result.error) {
          handleError(result.error)
        } else {
          setEmailNotice(result.notice ?? 'Enviamos um link de confirmação para o novo e-mail.')
          toast.success('Confirmação enviada.')
          setNewEmail('')
          setEmailPassword('')
        }
      } catch {
        toast.error(NETWORK_ERROR)
      }
    })
  }

  function savePassword() {
    if (newPassword.length < PASSWORD_MIN) {
      toast.error(`A nova senha precisa ter pelo menos ${PASSWORD_MIN} caracteres.`)
      return
    }
    if (newPassword !== confirmPassword) {
      toast.error('As senhas não coincidem.')
      return
    }
    startPasswordTransition(async () => {
      try {
        const result = await updatePassword({ currentPassword, newPassword, confirmPassword })
        if (result.error) {
          handleError(result.error)
        } else {
          toast.success('Senha alterada com sucesso.')
          setCurrentPassword('')
          setNewPassword('')
          setConfirmPassword('')
        }
      } catch {
        toast.error(NETWORK_ERROR)
      }
    })
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h2 className="text-[20px] font-semibold tracking-[-0.02em] text-[rgb(var(--pf-heading))]">Perfil</h2>
        <p className="mt-0.5 text-sm text-slate">Gerencie suas informações pessoais e segurança da conta.</p>
      </div>

      {/* Avatar + Name */}
      <Section
        title="Informações pessoais"
        description="Seu nome é exibido para outros membros do workspace."
      >
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
          {/* Avatar */}
          <div className="flex flex-col items-center gap-2">
            <div
              className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl text-lg font-bold text-bunker select-none"
              style={{ background: '#0e5a3c', color: '#ffffff' }}
            >
              {initials || '?'}
            </div>
            <span className="text-[11px] text-slate">Avatar</span>
          </div>

          {/* Fields */}
          <div className="flex flex-1 flex-col gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="full-name">Nome completo</Label>
              <div className="relative">
                <User className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate/60" />
                <Input
                  id="full-name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Seu nome"
                  className="pl-9"
                  maxLength={NAME_MAX}
                  autoComplete="name"
                  disabled={isProfilePending}
                />
              </div>
              {fullName.length > 0 && !nameValid && (
                <p className="text-[12px] text-destructive">O nome precisa ter pelo menos 2 caracteres.</p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="current-email">E-mail</Label>
              <div className="relative">
                <Mail className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate/60" />
                <Input
                  id="current-email"
                  value={email}
                  readOnly
                  className="pl-9 opacity-70"
                />
              </div>
              <p className="text-[12px] text-slate/60">Para trocar o e-mail, use a seção “E-mail de acesso” abaixo.</p>
            </div>
          </div>
        </div>

        <div className="mt-5 flex justify-end">
          <Button onClick={saveProfile} disabled={isProfilePending || !nameValid || !nameChanged}>
            {isProfilePending ? 'Salvando...' : 'Salvar alterações'}
          </Button>
        </div>
      </Section>

      {/* E-mail */}
      <Section
        title="E-mail de acesso"
        description="O e-mail que você usa para entrar. A troca só vale depois de confirmada pelo link enviado."
      >
        <div className="flex flex-col gap-4 sm:max-w-sm">
          {pendingEmail && !emailNotice && (
            <p role="status" className="rounded-md bg-primary/15 px-3 py-2 text-[13px] text-brand-light">
              Troca pendente para <strong>{pendingEmail}</strong>. Abra o link de confirmação enviado.
            </p>
          )}
          {emailNotice && (
            <p role="status" className="rounded-md bg-primary/15 px-3 py-2 text-[13px] text-brand-light">
              {emailNotice}
            </p>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="new-email">Novo e-mail</Label>
            <div className="relative">
              <Mail className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate/60" />
              <Input
                id="new-email"
                type="email"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder="novo@empresa.com"
                autoComplete="email"
                className="pl-9"
                disabled={isEmailPending}
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="email-password">Senha atual</Label>
            <div className="relative">
              <Lock className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate/60" />
              <Input
                id="email-password"
                type="password"
                value={emailPassword}
                onChange={(e) => setEmailPassword(e.target.value)}
                placeholder="••••••••"
                autoComplete="current-password"
                className="pl-9"
                disabled={isEmailPending}
              />
            </div>
          </div>
        </div>

        <div className="mt-5 flex justify-end sm:max-w-sm">
          <Button
            onClick={saveEmail}
            disabled={isEmailPending || !newEmail.trim() || !emailPassword}
          >
            {isEmailPending ? 'Enviando...' : 'Trocar e-mail'}
          </Button>
        </div>
      </Section>

      {/* Password */}
      <Section
        title="Segurança"
        description="Altere sua senha de acesso à conta."
      >
        <div className="flex flex-col gap-4 sm:max-w-sm">
          <div className="space-y-1.5">
            <Label htmlFor="current-password">Senha atual</Label>
            <div className="relative">
              <Lock className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate/60" />
              <Input
                id="current-password"
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="••••••••"
                autoComplete="current-password"
                disabled={isPasswordPending}
                className="pl-9"
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="new-password">Nova senha</Label>
            <div className="relative">
              <Lock className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate/60" />
              <Input
                id="new-password"
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder={`Mínimo ${PASSWORD_MIN} caracteres`}
                autoComplete="new-password"
                disabled={isPasswordPending}
                className="pl-9"
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="confirm-password">Confirmar nova senha</Label>
            <div className="relative">
              <Lock className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate/60" />
              <Input
                id="confirm-password"
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Repetir nova senha"
                autoComplete="new-password"
                disabled={isPasswordPending}
                className="pl-9"
              />
            </div>
          </div>
        </div>

        <div className="mt-5 flex justify-end sm:max-w-sm">
          <Button
            onClick={savePassword}
            disabled={isPasswordPending || !currentPassword || !newPassword || !confirmPassword}
          >
            {isPasswordPending ? 'Alterando...' : 'Alterar senha'}
          </Button>
        </div>
      </Section>

      {/* Appearance */}
      <Section
        title="Aparência"
        description="Ajuste o tamanho dos textos e o espaçamento do layout."
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {DENSITY_OPTIONS.map((opt) => {
            const active = density === opt.value
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  setDensity(opt.value)
                  toast.success(`Layout alterado para ${opt.label}`)
                }}
                className="flex flex-col gap-1.5 rounded-xl p-4 text-left transition-all"
                style={{
                  background: active ? 'rgb(var(--pf-brand-light)/0.08)' : 'rgb(var(--pf-line)/0.03)',
                  border: active
                    ? '1px solid rgb(var(--pf-brand-light)/0.30)'
                    : '1px solid rgb(var(--pf-line)/0.08)',
                }}
              >
                {/* Mini preview */}
                <div className="flex flex-col gap-1 opacity-70">
                  {[
                    opt.value === 'compact'  ? 'h-2.5' : opt.value === 'spacious' ? 'h-4' : 'h-3',
                    opt.value === 'compact'  ? 'h-2'   : opt.value === 'spacious' ? 'h-3' : 'h-2.5',
                    opt.value === 'compact'  ? 'h-2'   : opt.value === 'spacious' ? 'h-3' : 'h-2.5',
                  ].map((h, i) => (
                    <div
                      key={i}
                      className={`w-full rounded-full ${h}`}
                      style={{ background: active ? 'rgb(var(--pf-brand-light)/0.5)' : 'rgb(var(--pf-line)/0.2)' }}
                    />
                  ))}
                </div>
                <div>
                  <p className={`text-[13px] font-semibold ${active ? 'text-brand-light' : 'text-geyser'}`}>
                    {opt.label}
                  </p>
                  <p className="text-[11px] text-slate">{opt.desc}</p>
                </div>
              </button>
            )
          })}
        </div>
      </Section>
    </div>
  )
}
