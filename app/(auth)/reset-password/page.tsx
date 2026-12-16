import Link from 'next/link'
import { cookies } from 'next/headers'
import { KeyRound, LinkIcon } from 'lucide-react'
import { PipeFlowLogo } from '@/components/layout/PipeFlowLogo'
import { Card, CardContent } from '@/components/ui/card'
import { createClient } from '@/lib/supabase/server'
import { RECOVERY_COOKIE } from '@/app/auth/rules'
import { ResetPasswordForm } from './ResetPasswordForm'

export const metadata = { title: 'Nova senha' }
export const dynamic = 'force-dynamic'

export default async function ResetPasswordPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  const cookieStore = await cookies()
  const recoveryFor = cookieStore.get(RECOVERY_COOKIE)?.value
  const valid = Boolean(user && recoveryFor && recoveryFor === user.id)

  return (
    <div className="mx-auto w-full max-w-sm space-y-6">
      <div className="flex flex-col items-center gap-3 text-center">
        <PipeFlowLogo />
        <div>
          <h1 className="text-lg font-semibold text-foreground">Definir nova senha</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {valid && user?.email
              ? <>Escolha a nova senha da conta <strong className="text-foreground">{user.email}</strong>.</>
              : 'Recuperação de senha'}
          </p>
        </div>
      </div>

      <Card className="border-border/60 shadow-sm">
        <CardContent className="pb-6 pt-6">
          {valid ? (
            <ResetPasswordForm />
          ) : (
            <div className="space-y-4 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-destructive/10">
                <LinkIcon className="h-6 w-6 text-destructive" />
              </div>
              <div className="space-y-1">
                <p className="font-medium text-foreground">Link vencido ou já usado</p>
                <p className="text-sm text-muted-foreground">
                  O link de recuperação vale por pouco tempo e só uma vez. Peça um novo e abra-o no mesmo
                  navegador em que fez o pedido.
                </p>
              </div>
              <Link
                href="/forgot-password"
                className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-white transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <KeyRound className="h-4 w-4" />
                Pedir novo link
              </Link>
              <Link href="/login" className="block text-sm text-muted-foreground hover:text-foreground">
                Voltar para o login
              </Link>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
