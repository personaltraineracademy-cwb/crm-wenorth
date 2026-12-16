import Link from 'next/link'
import { ArrowLeft, LifeBuoy } from 'lucide-react'
import { PipeFlowLogo } from '@/components/layout/PipeFlowLogo'
import { Card, CardContent } from '@/components/ui/card'

/**
 * "Esqueci a senha". O CRM ainda não envia e-mail, então não há link de
 * recuperação automático: a pessoa fala com o suporte, que pode gerar um link
 * de nova senha (a tela /reset-password continua funcionando para ele).
 */
export default async function ForgotPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ erro?: string }>
}) {
  const { erro } = await searchParams
  const linkExpired = erro === 'link'

  return (
    <div className="mx-auto w-full max-w-sm space-y-6">
      <div className="flex flex-col items-center gap-3 text-center">
        <PipeFlowLogo />
        <h1 className="text-lg font-semibold text-foreground">Recuperar senha</h1>
      </div>

      <Card className="border-border/60 shadow-sm">
        <CardContent className="space-y-4 pb-6 pt-6 text-center" role="status">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-brand-light/10">
            <LifeBuoy className="h-6 w-6 text-brand-light" />
          </div>
          <div className="space-y-1">
            <p className="font-medium text-foreground">
              {linkExpired ? 'Este link venceu ou já foi usado' : 'Ainda não temos essa opção por aqui'}
            </p>
            <p className="text-sm text-muted-foreground">
              {linkExpired
                ? 'Fale com o suporte para receber um novo link de troca de senha.'
                : 'A recuperação de senha pelo site ainda não está disponível. Fale com o suporte para recuperar o acesso à sua conta.'}
            </p>
          </div>
          <Link
            href="/login"
            className="inline-flex h-10 w-full items-center justify-center rounded-md border border-input bg-background px-4 text-sm font-medium transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Voltar para o login
          </Link>
        </CardContent>
      </Card>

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
