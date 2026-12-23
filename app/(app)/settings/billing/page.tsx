import { redirect } from 'next/navigation'
import { getBillingInfo, startUpgrade, openBillingPortal } from '@/lib/actions/billing'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { Progress } from '@/components/ui/progress'
import { CheckCircle2, Zap, Users, BarChart2, AlertTriangle } from 'lucide-react'
import { SubmitButton } from './SubmitButton'
import { formatDate } from '@/lib/utils/formatters'

export const metadata = { title: 'Plano e faturamento' }
export const dynamic = 'force-dynamic'

const PRO_PRICE_LABEL = 'R$ 49'

const PRO_FEATURES = [
  'Pessoas ilimitadas no workspace',
  'Leads ilimitados',
  'Suporte prioritário',
  'Acesso a todas as integrações futuras',
]

const ERROR_MESSAGES: Record<string, string> = {
  checkout: 'Não foi possível abrir o pagamento agora. Tente de novo em alguns minutos.',
  portal: 'Não foi possível abrir o gerenciamento da assinatura agora. Tente de novo em alguns minutos.',
  permissao: 'Apenas administradores podem alterar o plano ou a assinatura.',
  assinatura: 'Este workspace já tem uma assinatura. Use “Gerenciar assinatura” para pagar, trocar o cartão ou cancelar.',
}

export default async function BillingPage({
  searchParams,
}: {
  searchParams: Promise<{ success?: string; canceled?: string; erro?: string }>
}) {
  const params = await searchParams
  const info = await getBillingInfo()
  if (!info) redirect(`/login?next=${encodeURIComponent('/settings/billing')}`)

  const isPro = info.plan === 'pro'
  const memberPct = Math.min((info.memberCount / info.freeMemberLimit) * 100, 100)
  const leadPct = Math.min((info.leadCount / info.freeLeadLimit) * 100, 100)
  const atMemberLimit = !isPro && info.memberCount >= info.freeMemberLimit
  const atLeadLimit = !isPro && info.leadCount >= info.freeLeadLimit
  const errorMessage = params.erro ? ERROR_MESSAGES[params.erro] ?? ERROR_MESSAGES.checkout : null
  const limitHint = info.isAdmin
    ? 'Limite atingido — assine o Pro para liberar mais'
    : 'Limite atingido — peça a um administrador para assinar o Pro'
  // Portal: sempre que houver cliente no Stripe (inclusive pagamento atrasado
  // ou pendente), para trocar o cartão, pagar a fatura ou cancelar.
  const showPortal = info.isAdmin && info.hasStripeCustomer
  const canSubscribe = info.isAdmin && !isPro && !info.hasSubscription
  const grantEnd = info.granted?.expiresOn ? formatDate(info.granted.expiresOn) : null

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[20px] font-semibold tracking-[-0.02em] text-[rgb(var(--pf-heading))]">Plano e faturamento</h1>
        <p className="mt-0.5 text-sm text-slate">
          Veja o uso do seu workspace e gerencie a assinatura do WeNorth CRM.
        </p>
      </div>

      {errorMessage && (
        <div role="alert" className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          {errorMessage}
        </div>
      )}

      {params.success && isPro && (
        <div role="status" className="rounded-lg border border-primary/40 bg-primary/15 px-4 py-3 text-sm text-brand-light">
          Assinatura confirmada! Seu workspace agora é Pro.
        </div>
      )}

      {params.success && !isPro && (
        <div role="status" className="rounded-lg border border-yellow-500/30 bg-yellow-500/10 px-4 py-3 text-sm text-yellow-700 dark:text-yellow-400">
          Estamos aguardando a confirmação do pagamento. O plano Pro é ativado assim que o pagamento for confirmado —
          recarregue esta página em alguns instantes.
        </div>
      )}

      {params.canceled && (
        <div role="status" className="rounded-lg border border-yellow-500/30 bg-yellow-500/10 px-4 py-3 text-sm text-yellow-700 dark:text-yellow-400">
          Pagamento cancelado. Você permanece no plano atual.
        </div>
      )}

      {/* Plano atual */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-3">
            <div>
              <CardTitle className="text-base">Plano atual</CardTitle>
              <CardDescription>Situação da assinatura deste workspace</CardDescription>
            </div>
            <Badge variant={isPro ? 'default' : 'secondary'}>
              {isPro ? 'Pro' : 'Free'}
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-5">
          {!isPro && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span className="flex items-center gap-1.5 text-muted-foreground">
                    <Users className="h-3.5 w-3.5" />
                    Pessoas (membros e convites pendentes)
                  </span>
                  <span className={`shrink-0 whitespace-nowrap tabular-nums ${atMemberLimit ? 'font-medium text-destructive' : ''}`}>
                    {info.memberCount} / {info.freeMemberLimit}
                  </span>
                </div>
                <Progress value={memberPct} className="h-1.5" />
                {atMemberLimit && (
                  <p className="flex items-center gap-1 text-xs text-destructive">
                    <AlertTriangle className="h-3 w-3" />
                    {limitHint}
                  </p>
                )}
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span className="flex items-center gap-1.5 text-muted-foreground">
                    <BarChart2 className="h-3.5 w-3.5" />
                    Leads
                  </span>
                  <span className={`shrink-0 whitespace-nowrap tabular-nums ${atLeadLimit ? 'font-medium text-destructive' : ''}`}>
                    {info.leadCount} / {info.freeLeadLimit}
                  </span>
                </div>
                <Progress value={leadPct} className="h-1.5" />
                {atLeadLimit && (
                  <p className="flex items-center gap-1 text-xs text-destructive">
                    <AlertTriangle className="h-3 w-3" />
                    {limitHint}
                  </p>
                )}
              </div>
            </div>
          )}

          {isPro && (
            <div className="text-sm text-muted-foreground">
              Pessoas e leads ilimitados. Hoje são {info.memberCount}{' '}
              {info.memberCount === 1 ? 'pessoa' : 'pessoas'} e {info.leadCount}{' '}
              {info.leadCount === 1 ? 'lead' : 'leads'}.
            </div>
          )}

          {!isPro && info.hasSubscription && (
            <p className="flex items-start gap-1.5 text-sm text-yellow-700 dark:text-yellow-400">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              Há uma assinatura aguardando pagamento.{' '}
              {info.isAdmin
                ? 'Use “Gerenciar assinatura” para concluir o pagamento ou cancelar.'
                : 'Fale com um administrador do workspace.'}
            </p>
          )}

          {showPortal && (
            <form action={openBillingPortal}>
              <SubmitButton variant="outline" className="w-full" pendingLabel="Abrindo...">
                Gerenciar assinatura
              </SubmitButton>
            </form>
          )}

          {!info.isAdmin && (
            <p className="text-xs text-muted-foreground">
              Apenas administradores do workspace podem alterar o plano ou a assinatura.
            </p>
          )}
        </CardContent>
      </Card>

      {/* Comparação de planos — só no Free */}
      {!isPro && (
        <>
          <Separator />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Free</CardTitle>
                <CardDescription>
                  <span className="text-2xl font-bold text-foreground">R$ 0</span>
                  <span className="text-muted-foreground"> /mês</span>
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                <div className="flex items-center gap-2 text-sm">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-muted-foreground" />
                  Até {info.freeMemberLimit} pessoas (membros e convites)
                </div>
                <div className="flex items-center gap-2 text-sm">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-muted-foreground" />
                  Até {info.freeLeadLimit} leads
                </div>
                <div className="flex items-center gap-2 text-sm">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-muted-foreground" />
                  Funil de vendas (Kanban) completo
                </div>
                <div className="flex items-center gap-2 text-sm">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-muted-foreground" />
                  Painel de métricas
                </div>
                <Button variant="outline" className="mt-4 w-full" disabled>
                  Plano atual
                </Button>
              </CardContent>
            </Card>

            <Card className="border-brand-light/40 bg-canary/[0.04]">
              <CardHeader>
                <div className="flex items-center justify-between">
                  <CardTitle className="text-base">Pro</CardTitle>
                  <Badge variant="default" className="text-xs">Recomendado</Badge>
                </div>
                <CardDescription>
                  <span className="text-2xl font-bold text-foreground">{PRO_PRICE_LABEL}</span>
                  <span className="text-muted-foreground"> /mês</span>
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {PRO_FEATURES.map((f) => (
                  <div key={f} className="flex items-center gap-2 text-sm">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-brand-light" />
                    {f}
                  </div>
                ))}
                {canSubscribe ? (
                  <form action={startUpgrade} className="mt-4">
                    <SubmitButton className="w-full gap-2" pendingLabel="Abrindo pagamento...">
                      <Zap className="h-4 w-4" />
                      Assinar Pro — {PRO_PRICE_LABEL}/mês
                    </SubmitButton>
                  </form>
                ) : (
                  <p className="mt-4 text-xs text-muted-foreground">
                    {info.isAdmin
                      ? 'Conclua ou cancele a assinatura pendente em “Gerenciar assinatura”.'
                      : 'Peça a um administrador do workspace para assinar o Pro.'}
                  </p>
                )}
              </CardContent>
            </Card>
          </div>
        </>
      )}

      {isPro && (
        <Card className="border-brand-light/30 bg-canary/[0.04]">
          <CardContent className="flex items-center gap-4 pt-6">
            <div className="rounded-full bg-brand-light/15 p-3">
              <Zap className="h-5 w-5 text-brand-light" />
            </div>
            <div>
              <p className="font-semibold">Você está no plano Pro</p>
              {info.granted ? (
                <p className="text-sm text-muted-foreground">
                  Pro liberado pela equipe do WeNorth CRM{grantEnd ? ` até ${grantEnd}. Depois disso a conta volta para o Free e nada é apagado.` : '.'}
                </p>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Pessoas e leads ilimitados por {PRO_PRICE_LABEL}/mês. Obrigado por apoiar o WeNorth CRM!
                </p>
              )}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
