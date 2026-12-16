import Link from 'next/link'
import { ArrowRight } from 'lucide-react'
import { buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export function CtaSection() {
  return (
    <section className="relative overflow-hidden bg-bunker py-20 sm:py-28">
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_80%_70%_at_50%_50%,rgb(var(--pf-brand-light)/0.13),transparent_70%)]" />
        <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-ink/[0.08] to-transparent" />
        <div
          className="absolute inset-0 opacity-[0.08]"
          style={{
            backgroundImage: 'radial-gradient(circle, rgb(var(--pf-brand-light)/0.6) 1px, transparent 1px)',
            backgroundSize: '28px 28px',
          }}
        />
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_30%,rgb(var(--pf-bunker))_80%)]" />
      </div>

      <div className="relative mx-auto max-w-3xl px-4 text-center sm:px-6">
        <div className="landing-fade-up">
          <p className="mb-4 text-xs font-semibold uppercase tracking-[0.2em] text-brand-light">
            Comece hoje
          </p>
          <h2 className="text-[clamp(1.9rem,5vw,3.5rem)] font-extrabold leading-tight tracking-tight text-white">
            Tire suas vendas
            <br className="hidden sm:block" />
            {' '}das planilhas.
          </h2>
          <p className="mx-auto mt-5 max-w-md text-base leading-relaxed text-ink/70">
            Crie sua conta, monte seu funil e cadastre seus primeiros leads. O plano Free não pede cartão de
            crédito.
          </p>

          <div className="mt-10 flex flex-col items-stretch gap-3 sm:flex-row sm:items-center sm:justify-center">
            <Link
              href="/register"
              className={cn(
                buttonVariants({ size: 'lg' }),
                'h-12 px-10 text-base font-semibold shadow-[0_0_30px_rgb(var(--pf-brand-light)/0.35)] transition-all hover:scale-[1.02] hover:shadow-[0_0_45px_rgb(var(--pf-brand-light)/0.5)]'
              )}
            >
              Criar conta grátis
              <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
            </Link>
            <Link
              href="/login"
              className={cn(
                buttonVariants({ variant: 'ghost', size: 'lg' }),
                'h-12 border border-ink/[0.14] bg-transparent px-8 text-base text-ink/80 hover:bg-ink/[0.06] hover:text-white'
              )}
            >
              Já tenho uma conta
            </Link>
          </div>
        </div>
      </div>
    </section>
  )
}
