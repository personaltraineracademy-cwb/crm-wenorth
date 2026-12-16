import Link from 'next/link'
import { Check, Zap } from 'lucide-react'
import { buttonVariants } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'

// Limites e preço iguais aos do produto (lib/limits.ts e settings/billing):
// Free = até 2 pessoas e 50 leads (e 1 canal de mensagens, limite da tela de canais);
// Pro = R$ 49/mês, sem esses limites.
const plans = [
  {
    name: 'Free',
    price: 'R$ 0',
    period: 'sem cartão de crédito',
    description: 'Para quem está começando e quer organizar as vendas sem pagar nada.',
    cta: 'Criar conta grátis',
    ctaHref: '/register',
    highlight: false,
    badge: undefined,
    features: [
      'Até 2 pessoas no workspace',
      'Até 50 leads',
      'Convites por e-mail com papéis Admin e Membro',
      'Funil de vendas em Kanban',
      'Atividades e calendário',
      'Painel de resultados',
      'Caixa de conversas com 1 canal conectado (WhatsApp ou Instagram)',
      'API e webhooks',
    ],
  },
  {
    name: 'Pro',
    price: 'R$ 49',
    period: 'por mês',
    description: 'Para quando o time e a base de leads crescerem além do plano Free.',
    cta: 'Começar com o Pro',
    ctaHref: '/register',
    highlight: true,
    badge: 'Sem limites',
    features: [
      'Pessoas ilimitadas no workspace',
      'Leads ilimitados',
      'Tudo do plano Free',
      'Canais de mensagens ilimitados',
      'Assinatura e cancelamento pelo painel de cobrança',
    ],
  },
]

export function PricingSection() {
  return (
    <section id="pricing" className="relative scroll-mt-16 bg-bunker py-20 sm:py-28">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_60%_50%_at_50%_60%,rgb(var(--pf-brand-light)/0.06),transparent_70%)]" />

      <div className="relative mx-auto max-w-5xl px-4 sm:px-6">
        {/* Cabeçalho */}
        <div className="landing-fade-up mb-12 text-center sm:mb-14">
          <p className="mb-3 text-xs font-semibold uppercase tracking-[0.2em] text-brand-light">
            Preços
          </p>
          <h2 className="text-[clamp(1.8rem,4vw,3rem)] font-extrabold leading-tight tracking-tight text-white">
            Comece grátis.{' '}
            <span className="text-ink/60">Assine quando precisar.</span>
          </h2>
          <p className="mx-auto mt-4 max-w-md text-base text-ink/70">
            Dois planos, sem pegadinha. Você muda para o Pro quando o plano Free ficar pequeno.
          </p>
        </div>

        {/* Planos */}
        <div className="landing-fade-up grid gap-5 md:grid-cols-2">
          {plans.map((plan) => (
            <div
              key={plan.name}
              className={cn(
                'relative flex flex-col overflow-hidden rounded-2xl border p-6 transition-all sm:p-8',
                plan.highlight
                  ? 'border-brand-light/40 bg-gradient-to-b from-brand-light/[0.07] to-brand-light/[0.02] shadow-[0_0_40px_rgb(var(--pf-brand-light)/0.12),inset_0_1px_0_rgb(var(--pf-brand-light)/0.2)]'
                  : 'border-ink/[0.1] bg-ink/[0.025]'
              )}
            >
              {plan.highlight && (
                <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-brand-light/60 to-transparent" />
              )}

              {/* Cabeçalho do plano */}
              <div className="mb-6">
                <div className="mb-3 flex items-center gap-2">
                  <h3 className="text-sm font-semibold text-ink/80">{plan.name}</h3>
                  {plan.badge && (
                    <Badge variant="outline" className="border-brand-light/40 bg-brand-light/10 text-brand-light">
                      {plan.badge}
                    </Badge>
                  )}
                </div>
                <div className="flex flex-wrap items-baseline gap-x-1">
                  <span className="text-4xl font-extrabold tracking-tight text-white">{plan.price}</span>
                  <span className="text-sm text-ink/60">/ {plan.period}</span>
                </div>
                <p className="mt-3 text-sm leading-relaxed text-ink/70">{plan.description}</p>
              </div>

              {/* Botão */}
              <Link
                href={plan.ctaHref}
                className={cn(
                  buttonVariants({ variant: plan.highlight ? 'default' : 'ghost', size: 'lg' }),
                  'mb-8 w-full justify-center font-semibold',
                  plan.highlight
                    ? 'shadow-[0_0_20px_rgb(var(--pf-brand-light)/0.25)] hover:shadow-[0_0_30px_rgb(var(--pf-brand-light)/0.4)]'
                    : 'border border-ink/[0.18] bg-ink/[0.06] text-white hover:bg-ink/[0.11]'
                )}
              >
                {plan.highlight && <Zap className="mr-2 h-4 w-4 fill-current" aria-hidden="true" />}
                {plan.cta}
              </Link>

              {/* Lista */}
              <ul className="flex flex-col gap-3">
                {plan.features.map((f) => (
                  <li key={f} className="flex items-start gap-2.5">
                    <Check className="mt-0.5 h-4 w-4 flex-shrink-0 text-brand-light" aria-hidden="true" />
                    <span className="text-sm text-ink/80">{f}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <p className="landing-fade-up mt-8 text-center text-xs leading-relaxed text-ink/60">
          Pro cobrado todo mês · Você exporta seus leads em CSV quando quiser
        </p>
      </div>
    </section>
  )
}
