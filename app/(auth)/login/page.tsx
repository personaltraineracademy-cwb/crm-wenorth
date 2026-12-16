'use client'

import { Suspense, useState } from 'react'
import Link from 'next/link'
import { useForm } from 'react-hook-form'
import { useSearchParams } from 'next/navigation'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Eye, EyeOff, Loader2 } from 'lucide-react'
import { PipeFlowLogo } from '@/components/layout/PipeFlowLogo'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { signIn } from '@/lib/actions/auth'
import { emailSchema } from '@/app/auth/rules'

const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Informe a senha.'),
})

const URL_MESSAGES: Record<string, string> = {
  auth_callback_failed:
    'Este link é inválido, já foi usado ou venceu. Entre com seu e-mail e senha ou peça um novo link.',
}

type LoginForm = z.infer<typeof loginSchema>

function LoginForm() {
  const [isLoading, setIsLoading] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [serverError, setServerError] = useState<string | null>(null)
  const searchParams = useSearchParams()
  const next = searchParams.get('next') ?? undefined
  const urlError = URL_MESSAGES[searchParams.get('error') ?? ''] ?? null
  const passwordReset = searchParams.get('senha') === 'redefinida'

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginForm>({
    resolver: zodResolver(loginSchema),
    // Vindo do convite: o e-mail convidado já vem preenchido.
    defaultValues: searchParams.get('email') ? { email: searchParams.get('email')!.trim().slice(0, 254) } : undefined,
  })

  async function onSubmit(data: LoginForm) {
    setIsLoading(true)
    setServerError(null)
    try {
      // Em caso de sucesso a ação redireciona e não volta aqui.
      const result = await signIn(data.email, data.password, next)
      if (result && 'error' in result) {
        setServerError(result.error)
        setIsLoading(false)
      }
    } catch {
      setServerError('Não foi possível entrar agora. Confira a conexão e tente de novo.')
      setIsLoading(false)
    }
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
      {passwordReset && !serverError && (
        <p role="status" className="rounded-lg bg-primary/15 px-3 py-2 text-sm text-brand-light">
          Senha alterada. Entre com a nova senha.
        </p>
      )}
      {(serverError ?? urlError) && (
        <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {serverError ?? urlError}
        </p>
      )}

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
        {errors.email && <p className="text-xs text-destructive">{errors.email.message}</p>}
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <Label htmlFor="password">Senha</Label>
          <Link
            href="/forgot-password"
            className="text-xs text-muted-foreground transition-colors hover:text-[rgb(var(--pf-brand-light))]"
          >
            Esqueceu a senha?
          </Link>
        </div>
        <div className="relative">
          <Input
            id="password"
            type={showPassword ? 'text' : 'password'}
            placeholder="••••••••"
            autoComplete="current-password"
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
        {errors.password && <p className="text-xs text-destructive">{errors.password.message}</p>}
      </div>

      <Button
        type="submit"
        disabled={isLoading}
        className="h-11 w-full text-base font-semibold shadow-[0_0_24px_hsl(158_50%_53%/0.35)] transition-all hover:shadow-[0_0_36px_hsl(158_50%_53%/0.5)]"
      >
        {isLoading ? (
          <>
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            Entrando...
          </>
        ) : (
          'Entrar'
        )}
      </Button>
    </form>
  )
}

/** Leva o `next` (ex.: link de convite) para o cadastro também. */
function RegisterLink() {
  const searchParams = useSearchParams()
  const next = searchParams.get('next')
  const href = next ? `/register?next=${encodeURIComponent(next)}` : '/register'
  return (
    <Link href={href} className="font-semibold text-[rgb(var(--pf-brand-light))] transition-opacity hover:opacity-80">
      Criar conta grátis
    </Link>
  )
}

export default function LoginPage() {
  return (
    <div className="auth-fade-in mx-auto w-full max-w-[400px]">
      {/* Cabeçalho */}
      <div className="mb-7 flex flex-col items-center gap-4 text-center">
        <PipeFlowLogo />
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Bem-vindo de volta</h1>
          <p className="mt-1.5 text-sm text-muted-foreground">
            Entre com seu e-mail e senha para continuar
          </p>
        </div>
      </div>

      {/* Card glass com acento verde no topo */}
      <div className="relative overflow-hidden rounded-3xl border border-ink/[0.08] bg-ink/[0.03] p-7 shadow-[0_30px_80px_rgba(0,0,0,0.55),0_0_60px_hsl(158_50%_53%/0.06)] backdrop-blur-xl sm:p-8">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#0e5a3c]/60 to-transparent" />
        <Suspense fallback={<div className="h-52 animate-pulse rounded-xl bg-ink/[0.04]" />}>
          <LoginForm />
        </Suspense>
      </div>

      {/* Rodapé */}
      <p className="mt-6 text-center text-sm text-muted-foreground">
        Não tem uma conta?{' '}
        <Suspense fallback={<span>Criar conta grátis</span>}>
          <RegisterLink />
        </Suspense>
      </p>
    </div>
  )
}
