'use client'

import { Suspense, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { ArrowLeft, Loader2, MailCheck } from 'lucide-react'
import { PipeFlowLogo } from '@/components/layout/PipeFlowLogo'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { resetPassword } from '@/lib/actions/auth'
import { emailSchema, INVALID_LINK_MESSAGE } from '@/app/auth/rules'

const forgotPasswordSchema = z.object({
  email: emailSchema,
})

type ForgotPasswordForm = z.infer<typeof forgotPasswordSchema>

function ForgotPasswordContent() {
  const searchParams = useSearchParams()
  const linkError = searchParams.get('erro') === 'link'
  const [isLoading, setIsLoading] = useState(false)
  const [submittedTo, setSubmittedTo] = useState<string | null>(null)
  const [serverError, setServerError] = useState<string | null>(null)

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<ForgotPasswordForm>({
    resolver: zodResolver(forgotPasswordSchema),
  })

  async function onSubmit(data: ForgotPasswordForm) {
    setIsLoading(true)
    setServerError(null)
    try {
      const { error } = await resetPassword(data.email)
      if (error) setServerError(error)
      else setSubmittedTo(data.email)
    } catch {
      setServerError('Não foi possível enviar o link agora. Confira a conexão e tente de novo.')
    }
    setIsLoading(false)
  }

  return (
    <Card className="border-border/60 shadow-sm">
      <CardContent className="pb-6 pt-6">
        {submittedTo ? (
          <div className="space-y-4 text-center" role="status">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-brand-light/10">
              <MailCheck className="h-6 w-6 text-brand-light" />
            </div>
            <div className="space-y-1">
              <p className="font-medium text-foreground">Verifique seu e-mail</p>
              <p className="text-sm text-muted-foreground">
                Se houver uma conta com <strong className="text-foreground">{submittedTo}</strong>, você receberá
                um link para criar uma nova senha. Abra-o neste mesmo navegador. Não chegou? Veja o spam ou peça de novo
                em alguns minutos.
              </p>
            </div>
            <Link
              href="/login"
              className="inline-flex h-10 w-full items-center justify-center rounded-md border border-input bg-background px-4 text-sm font-medium transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Voltar para o login
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
            {linkError && !serverError && (
              <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {INVALID_LINK_MESSAGE}
              </p>
            )}
            {serverError && (
              <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {serverError}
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
              {errors.email && (
                <p className="text-xs text-destructive">{errors.email.message}</p>
              )}
            </div>

            <Button type="submit" className="w-full" disabled={isLoading}>
              {isLoading ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Enviando...
                </>
              ) : (
                'Enviar link de recuperação'
              )}
            </Button>
          </form>
        )}
      </CardContent>
    </Card>
  )
}

export default function ForgotPasswordPage() {
  return (
    <div className="mx-auto w-full max-w-sm space-y-6">
      <div className="flex flex-col items-center gap-3 text-center">
        <PipeFlowLogo />
        <div>
          <h1 className="text-lg font-semibold text-foreground">Recuperar senha</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Enviaremos um link para você criar uma nova senha
          </p>
        </div>
      </div>

      <Suspense fallback={<div className="h-40 animate-pulse rounded-xl bg-white/[0.04]" />}>
        <ForgotPasswordContent />
      </Suspense>

      <Link
        href="/login"
        className="flex items-center justify-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Voltar para o login
      </Link>
    </div>
  )
}
