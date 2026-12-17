'use client'

import { Flame, Snowflake, ThermometerSun } from 'lucide-react'
import { cn } from '@/lib/utils'
import { SCORE_LEVEL_LABELS, type LeadScore, type ScoreLevel } from '@/lib/leads/score'

const LEVEL_STYLE: Record<ScoreLevel, { icon: typeof Flame; badge: string; bar: string }> = {
  frio: { icon: Snowflake, badge: 'bg-sky-500/10 text-sky-600 dark:text-sky-400', bar: 'bg-sky-500' },
  morno: { icon: ThermometerSun, badge: 'bg-amber-500/10 text-amber-600 dark:text-amber-400', bar: 'bg-amber-500' },
  quente: { icon: Flame, badge: 'bg-red-500/10 text-red-600 dark:text-red-400', bar: 'bg-red-500' },
}

/** Pontuação do lead (0 a 100) com a explicação de cada ponto. */
export function LeadScoreCard({ score }: { score: LeadScore }) {
  const style = LEVEL_STYLE[score.level]
  const Icon = style.icon
  return (
    <div className="space-y-3 px-4 py-3 sm:px-5" aria-label={`Pontuação do lead: ${score.total} de 100, ${SCORE_LEVEL_LABELS[score.level]}`}>
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-baseline gap-1.5">
          <span className="text-2xl font-bold tabular-nums text-foreground">{score.total}</span>
          <span className="text-xs text-muted-foreground">de 100</span>
        </div>
        <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold', style.badge)}>
          <Icon className="h-3.5 w-3.5" aria-hidden />
          {SCORE_LEVEL_LABELS[score.level]}
        </span>
      </div>

      <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted/40" aria-hidden>
        <div className={cn('h-full rounded-full transition-all', style.bar)} style={{ width: `${score.total}%` }} />
      </div>

      <div className="grid grid-cols-2 gap-2 text-xs">
        <div className="rounded-lg bg-muted/10 px-3 py-2">
          <p className="text-muted-foreground">Perfil</p>
          <p className="font-semibold tabular-nums text-foreground">{score.profile} de 40</p>
        </div>
        <div className="rounded-lg bg-muted/10 px-3 py-2">
          <p className="text-muted-foreground">Interesse</p>
          <p className="font-semibold tabular-nums text-foreground">{score.interest} de 60</p>
        </div>
      </div>

      {score.items.length > 0 ? (
        <ul className="space-y-1 text-xs">
          {score.items.map((item) => (
            <li key={item.label} className="flex items-center justify-between gap-3 text-muted-foreground">
              <span>{item.label}</span>
              <span className={cn('font-semibold tabular-nums', item.points < 0 ? 'text-red-500' : 'text-foreground')}>
                {item.points > 0 ? `+${item.points}` : item.points}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-muted-foreground">Ainda sem pontos: preencha os dados do contato ou aguarde um cadastro pelo formulário.</p>
      )}

      <p className="text-[11px] leading-relaxed text-muted-foreground/80">
        Frio até 39, morno de 40 a 69, quente a partir de 70. O interesse cai pela metade a cada 90 dias sem cadastro novo.
      </p>
    </div>
  )
}
