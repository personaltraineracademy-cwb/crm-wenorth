'use client'

import { Suspense, useState } from 'react'
import Link from 'next/link'
import { useForm } from 'react-hook-form'
import { useSearchParams } from 'next/navigation'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Eye, EyeOff, Loader2, MailCheck } from 'lucide-react'
import { PipeFlowLogo } from '@/components/layout/PipeFlowLogo'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { signUp } from '@/lib/actions/auth'
import { emailSchema, fullNameSchema, passwordSchema, NAME_MAX, PASSWORD_MIN } from '@/app/auth/rules'

const registerSchema = z
  .object({
    name: fullNameSchema,
    email: emailSchema,
    password: passwordSchema,
    confirmPassword: z.string().min(1, 'Repita a senha.'),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'As senhas não coincidem.',
    path: ['confirmPassword'],
  })

type RegisterForm = z.infer<typeof registerSchema>

function RegisterForm() {
  const [isLoading, setIsLoading] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [serverError, setServerError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const searchParams = useSearchParams()
  const next = searchParams.get('next') ?? undefined
  // Vindo do convite: o e-mail convidado já vem preenchido (outro e-mail não vale o convite).
  const invitedEmail = searchParams.get('email')?.trim().slice(0, 254) ?? ''

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<RegisterForm>({
    resolver: zodResolver(registerSchema),
    defaultValues: invitedEmail ? { email: invitedEmail } : undefined,
  })

  async function onSubmit(data: RegisterForm) {
    setIsLoading(true)
    setServerError(null)
    setNotice(null)
    try {
      // Em caso de sucesso (sessão aberta) a ação redireciona e não volta aqui.
      const result = await signUp(data.email, data.password, data.name, next)
      if (result && 'error' in result) setServerError(result.error)
      if (result && 'notice' in result) setNotice(result.notice)
    } catch {
      setServerError('Não foi possível criar a conta agora. Confira a conexão e tente de novo.')
    }
    setIsLoading(false)
  }

  if (notice) {
    return (
      <div role="status" className="space-y-4 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-brand-light/10">
          <MailCheck className="h-6 w-6 text-brand-light" />
        </div>
        <div className="space-y-1">
          <p className="font-medium text-foreground">Confirme seu e-mail</p>
          <p className="text-sm text-muted-foreground">{notice}</p>
        </div>
        <Link
          href={next ? `/login?next=${encodeURIComponent(next)}` : '/login'}
          className="inline-flex h-10 w-full items-center justify-center rounded-md border border-input bg-background px-4 text-sm font-medium transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Ir para o login
        </Link>
      </div>
    )
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
      {serverError && (
        <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {serverError}
        </p>
      )}

      <div className="space-y-1.5">
        <Label htmlFor="name">Nome completo</Label>
        <Input
          id="name"
          type="text"
          placeholder="João Silva"
          autoComplete="name"
          maxLength={NAME_MAX}
          disabled={isLoading}
          {...register('name')}
        />
        {errors.name && (
          <p className="text-xs text-destructive">{errors.name.message}</p>
        )}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="email">E-mail</Label>
        <Input
          id="email"
          type="email"
          placeholder="você@empresa.com"
          autoComplete="email"
          disabled={isLoading}
          {...register('email')}
        />
        {errors.email && (
          <p className="text-xs text-destructive">{errors.email.message}</p>
        )}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="password">Senha</Label>
        <div className="relative">
          <Input
            id="password"
            type={showPassword ? 'text' : 'password'}
            placeholder={`Mínimo ${PASSWORD_MIN} caracteres`}
            autoComplete="new-password"
            disabled={isLoading}
            className="pr-10"
            {...register('password')}
          />
          <button
            type="button"
            onClick={() => setShowPassword((v) => !v)}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
          >
            {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
        {errors.password && (
          <p className="text-xs text-destructive">{errors.password.message}</p>
        )}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="confirmPassword">Confirmar senha</Label>
        <div className="relative">
          <Input
            id="confirmPassword"
            type={showConfirmPassword ? 'text' : 'password'}
            placeholder="••••••••"
            autoComplete="new-password"
            disabled={isLoading}
            className="pr-10"
            {...register('confirmPassword')}
          />
          <button
            type="button"
            onClick={() => setShowConfirmPassword((v) => !v)}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label={showConfirmPassword ? 'Ocultar senha' : 'Mostrar senha'}
          >
            {showConfirmPassword ? (
              <EyeOff className="h-4 w-4" />
            ) : (
              <Eye className="h-4 w-4" />
            )}
          </button>
        </div>
        {errors.confirmPassword && (
          <p className="text-xs text-destructive">{errors.confirmPassword.message}</p>
        )}
      </div>

      <Button type="submit" className="w-full" disabled={isLoading}>
        {isLoading ? (
          <>
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            Criando conta...
          </>
        ) : (
          'Criar conta grátis'
        )}
      </Button>
    </form>
  )
}

/** Leva o `next` (ex.: link de convite) para o login também. */
function LoginLink() {
  const searchParams = useSearchParams()
  const next = searchParams.get('next')
  return (
    <Link
      href={next ? `/login?next=${encodeURIComponent(next)}` : '/login'}
      className="font-medium text-brand-light hover:underline"
    >
      Entrar
    </Link>
  )
}

export default function RegisterPage() {
  return (
    <div className="mx-auto w-full max-w-sm space-y-6">
      <div className="flex flex-col items-center gap-3 text-center">
        <PipeFlowLogo />
        <div>
          <h1 className="text-lg font-semibold text-foreground">Crie sua conta</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Comece grátis. Sem cartão de crédito.
          </p>
        </div>
      </div>

      <Card className="border-border/60 shadow-sm">
        <CardContent className="pb-6 pt-6">
          <Suspense fallback={<div className="h-64 animate-pulse rounded-md bg-muted" />}>
            <RegisterForm />
          </Suspense>
        </CardContent>
      </Card>

      <p className="text-center text-sm text-muted-foreground">
        Já tem uma conta?{' '}
        <Suspense fallback={<span>Entrar</span>}>
          <LoginLink />
        </Suspense>
      </p>
    </div>
  )
}
