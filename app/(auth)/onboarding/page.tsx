'use client'

import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Building2, Loader2 } from 'lucide-react'
import { PipeFlowLogo } from '@/components/layout/PipeFlowLogo'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { createWorkspace } from '@/lib/actions/workspace'
import { signOut } from '@/lib/actions/auth'
import { workspaceNameSchema, WORKSPACE_NAME_MAX } from '@/app/auth/rules'

const onboardingSchema = z.object({
  workspaceName: workspaceNameSchema,
})

type OnboardingForm = z.infer<typeof onboardingSchema>

export default function OnboardingPage() {
  const [isLoading, setIsLoading] = useState(false)
  const [serverError, setServerError] = useState<string | null>(null)

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<OnboardingForm>({
    resolver: zodResolver(onboardingSchema),
  })

  async function onSubmit(data: OnboardingForm) {
    setIsLoading(true)
    setServerError(null)
    try {
      // Em caso de sucesso a ação redireciona para o dashboard.
      const error = await createWorkspace(data.workspaceName)
      if (error) {
        setServerError(error)
        setIsLoading(false)
      }
    } catch {
      setServerError('Não foi possível criar o workspace. Confira a conexão e tente de novo.')
      setIsLoading(false)
    }
  }

  return (
    <div className="mx-auto w-full max-w-sm space-y-6">
      <div className="flex flex-col items-center gap-3 text-center">
        <PipeFlowLogo />
        <div>
          <h1 className="text-lg font-semibold text-foreground">Crie seu workspace</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Seu espaço onde você gerencia leads, negócios e sua equipe.
          </p>
        </div>
      </div>

      <Card className="border-border/60 shadow-sm">
        <CardContent className="pb-6 pt-6">
          <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
            {serverError && (
              <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {serverError}
              </p>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="workspaceName">Nome do workspace</Label>
              <div className="relative">
                <Building2 className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="workspaceName"
                  type="text"
                  placeholder="Minha Empresa"
                  className="pl-9"
                  autoComplete="organization"
                  maxLength={WORKSPACE_NAME_MAX}
                  disabled={isLoading}
                  {...register('workspaceName')}
                />
              </div>
              {errors.workspaceName ? (
                <p className="text-xs text-destructive">{errors.workspaceName.message}</p>
              ) : (
                <p className="text-xs text-muted-foreground">
                  Pode ser o nome da sua empresa, time ou projeto.
                </p>
              )}
            </div>

            <Button type="submit" className="w-full" disabled={isLoading}>
              {isLoading ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Criando workspace...
                </>
              ) : (
                'Criar workspace e entrar →'
              )}
            </Button>
          </form>
        </CardContent>
      </Card>

      <p className="text-center text-xs text-muted-foreground">
        Você pode criar outros workspaces ou convidar membros depois.
      </p>

      <form action={signOut} className="text-center">
        <button
          type="submit"
          className="rounded text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Entrar com outra conta
        </button>
      </form>
    </div>
  )
}
