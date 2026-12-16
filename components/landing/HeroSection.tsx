import Link from 'next/link'
import { ArrowRight, Play } from 'lucide-react'
import { buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'

// Etapas do funil padrão criado em todo workspace novo. O desenho abaixo é só uma
// ilustração: não mostra números, clientes nem valores.
const MOCK_STAGES = [
  { label: 'Novo Lead', dot: 'bg-blue-400', cards: 3 },
  { label: 'Contato Realizado', dot: 'bg-cyan-400', cards: 2 },
  { label: 'Proposta Enviada', dot: 'bg-amber-400', cards: 2 },
  { label: 'Negociação', dot: 'bg-orange-400', cards: 1 },
  { label: 'Ganho', dot: 'bg-emerald-400', cards: 2 },
  { label: 'Perdido', dot: 'bg-rose-400', cards: 1 },
] as const

export function HeroSection() {
  return (
    <section className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden px-4 pb-24 pt-32 sm:px-6">
      {/* Fundo em camadas */}
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute inset-0 bg-bunker" />
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_80%_60%_at_50%_-10%,rgb(var(--pf-brand-light)/0.16),transparent_70%)]" />
        <div className="absolute -right-40 -top-40 h-[600px] w-[600px] rounded-full bg-brand-light/[0.06] blur-3xl" />
        <div
          className="absolute inset-0 opacity-[0.15]"
          style={{
            backgroundImage: 'radial-gradient(circle, rgb(var(--pf-brand-light)/0.5) 1px, transparent 1px)',
            backgroundSize: '32px 32px',
          }}
        />
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_40%,rgb(var(--pf-bunker))_100%)]" />
      </div>

      {/* Selo */}
      <div className="landing-fade-up relative mb-8" style={{ animationDelay: '0ms' }}>
        <div className="inline-flex items-center gap-2 rounded-full border border-ink/[0.14] bg-ink/[0.04] px-4 py-1.5 backdrop-blur-sm">
          <span className="h-1.5 w-1.5 rounded-full bg-brand-light shadow-[0_0_6px_rgb(var(--pf-brand-light))]" aria-hidden="true" />
          <span className="text-xs font-medium text-ink/70">CRM para pequenas e médias empresas</span>
        </div>
      </div>

      {/* Título */}
      <div className="landing-fade-up relative max-w-4xl text-center" style={{ animationDelay: '80ms' }}>
        <h1 className="text-[clamp(2.2rem,6vw,5rem)] font-extrabold leading-[1.05] tracking-tight text-white">
          Organize suas vendas.{' '}
          <br className="hidden sm:block" />
          <span className="bg-gradient-to-r from-brand-light via-brand-light to-tidal bg-clip-text text-transparent">
            Sem complicação.
          </span>
        </h1>
      </div>

      {/* Subtítulo */}
      <p
        className="landing-fade-up relative mt-6 max-w-xl text-center text-[1.05rem] leading-relaxed text-ink/70"
        style={{ animationDelay: '160ms' }}
      >
        Funil de vendas em Kanban, cadastro de leads, calendário de atividades, painel de resultados e
        caixa de conversas do WhatsApp e do Instagram — tudo num só lugar.
      </p>

      {/* Botões */}
      <div
        className="landing-fade-up relative mt-10 flex w-full flex-col items-stretch gap-3 sm:w-auto sm:flex-row sm:items-center"
        style={{ animationDelay: '240ms' }}
      >
        <Link
          href="/register"
          className={cn(
            buttonVariants({ size: 'lg' }),
            'h-12 px-8 text-base font-semibold shadow-[0_0_30px_rgb(var(--pf-brand-light)/0.35)] transition-all hover:scale-[1.02] hover:shadow-[0_0_40px_rgb(var(--pf-brand-light)/0.5)]'
          )}
        >
          Começar grátis
          <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
        </Link>
        <a
          href="#features"
          className={cn(
            buttonVariants({ variant: 'ghost', size: 'lg' }),
            'h-12 gap-2 border border-ink/[0.14] bg-ink/[0.04] px-7 text-base text-ink/80 backdrop-blur-sm hover:bg-ink/[0.08] hover:text-white'
          )}
        >
          <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
          Ver funcionalidades
        </a>
      </div>

      {/* Linha de apoio */}
      <p
        className="landing-fade-up relative mt-6 max-w-md text-center text-xs leading-relaxed text-ink/60"
        style={{ animationDelay: '320ms' }}
      >
        Plano Free sem cartão de crédito, com até 2 pessoas e 50 leads.
      </p>

      {/* Ilustração do funil */}
      <div
        className="landing-fade-up relative mt-16 w-full max-w-5xl"
        style={{ animationDelay: '400ms' }}
        role="img"
        aria-label="Ilustração de um funil de vendas em Kanban com as etapas Novo Lead, Contato Realizado, Proposta Enviada, Negociação, Ganho e Perdido."
      >
        <div className="relative rounded-2xl border border-ink/[0.08] bg-ink/[0.03] p-1 shadow-[0_0_0_1px_rgb(var(--pf-ink)/0.04),0_40px_80px_rgba(0,0,0,0.6),0_0_60px_rgb(var(--pf-brand-light)/0.08)] backdrop-blur-sm">
          {/* Barra de janela */}
          <div className="flex h-9 items-center gap-2 rounded-t-xl border-b border-ink/[0.06] px-4">
            <div className="flex gap-1.5" aria-hidden="true">
              <div className="h-2.5 w-2.5 rounded-full bg-ink/10" />
              <div className="h-2.5 w-2.5 rounded-full bg-ink/10" />
              <div className="h-2.5 w-2.5 rounded-full bg-ink/10" />
            </div>
            <div className="mx-auto flex h-5 items-center justify-center rounded-md bg-ink/[0.05] px-3">
              <span className="text-[10px] text-ink/60">Funil de vendas · ilustração</span>
            </div>
          </div>
          {/* Quadro */}
          <div className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-3 lg:grid-cols-6" aria-hidden="true">
            {MOCK_STAGES.map((col) => (
              <div key={col.label} className="flex min-w-0 flex-col gap-1.5">
                <div className="flex items-center gap-1.5 rounded-md border border-ink/[0.08] bg-ink/[0.04] px-2 py-1.5">
                  <span className={cn('h-2 w-2 flex-shrink-0 rounded-full', col.dot)} />
                  <p className="truncate text-[10px] font-semibold text-ink/80">{col.label}</p>
                </div>
                {Array.from({ length: col.cards }).map((_, i) => (
                  <div
                    key={i}
                    className="flex h-10 flex-col justify-center gap-1.5 rounded-md border border-ink/[0.06] bg-ink/[0.03] px-2"
                  >
                    <div className="h-1.5 w-3/4 rounded-full bg-ink/15" />
                    <div className="h-1.5 w-1/2 rounded-full bg-ink/10" />
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
        <div className="absolute -bottom-10 left-1/2 h-32 w-3/4 -translate-x-1/2 rounded-full bg-brand-light/10 blur-3xl" aria-hidden="true" />
      </div>
    </section>
  )
}
