import Link from 'next/link'
import { Check, ExternalLink } from 'lucide-react'
import { Bar, EmptyState, Panel } from '@/components/dashboard/dashboard-ui'
import type { AccountDetail } from '@/lib/platform/account-detail'
import { reasonLabel, type PlanLimits, type Usage } from '@/lib/platform/plan-rules'
import { TIMEZONE_OPTIONS } from '@/lib/utils/locale'
import { accessOutcome, durationText } from '../accounts-view'
import type { PlanSource, Step } from '../account-view'
import { ChangePlanDialog, type ChangePlanProps } from './ChangePlanDialog'
import { CopyButton } from './CopyButton'
import { ShowMore } from './ShowMore'
import { PlanBadge, Row, When, type PanelContext } from './ui'

// ─── Plano ───────────────────────────────────────────────────────────────────

export function PlanPanel({
  detail,
  source,
  usage,
  limits,
  change,
  ctx,
}: {
  detail: AccountDetail
  source: PlanSource
  usage: Usage
  limits: PlanLimits
  change: ChangePlanProps
  ctx: PanelContext
}) {
  const { grant } = detail
  const pending = source !== 'paid' && detail.account.stripe_subscription_id !== null
  return (
    <Panel title="Plano" aside={<PlanBadge plan={detail.account.plan} />}>
      <div className="space-y-5 px-5 py-4">
        <div className="space-y-1 text-sm text-geyser [overflow-wrap:anywhere]">
          {source === 'paid' && <p>Assinatura ativa no Stripe.</p>}
          {source === 'free' && <p>Conta no plano Grátis.</p>}
          {source === 'granted' && (
            <p>
              Liberado pela equipe{' '}
              <strong className="font-semibold text-heading">{grant?.expires_on ? `até ${ctx.format.date(grant.expires_on)}` : 'sem prazo para acabar'}</strong>.
            </p>
          )}
          {source === 'paid' && grant && (
            <p className="text-xs text-slate">
              Também tem o Pro liberado pela equipe {grant.expires_on ? `até ${ctx.format.date(grant.expires_on)}` : 'sem prazo'}, que vale se a assinatura acabar.
            </p>
          )}
          {source === 'granted' && grant && (
            <p className="text-xs text-slate">
              {[reasonLabel(grant.reason), grant.note].filter(Boolean).join(' · ')}
              {grant.granted_by && <> · por {grant.granted_by}</>} · <When value={grant.granted_at} ctx={ctx} />
            </p>
          )}
          {pending && <p className="text-xs text-warning">Há uma assinatura no Stripe sem pagamento em dia.</p>}
        </div>

        <div className="space-y-3.5">
          <UsageBar label="Leads" used={usage.leads} limit={detail.account.plan === 'pro' ? null : limits.leads} ctx={ctx} />
          <UsageBar label="Pessoas e convites" used={usage.people} limit={detail.account.plan === 'pro' ? null : limits.people} ctx={ctx} />
          <UsageBar label="Canais conectados" used={usage.channels} limit={detail.account.plan === 'pro' ? null : limits.channels} ctx={ctx} />
        </div>

        <ChangePlanDialog {...change} className="w-full" />
      </div>
    </Panel>
  )
}

function UsageBar({ label, used, limit, ctx }: { label: string; used: number; limit: number | null; ctx: PanelContext }) {
  const over = limit !== null && used > limit
  const full = limit !== null && used === limit
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="text-slate">{label}</span>
        <span className="tabular-nums text-geyser">
          <strong className="font-semibold text-heading">{ctx.format.number(used)}</strong>
          {limit === null ? ' · sem limite' : ` de ${ctx.format.number(limit)}`}
        </span>
      </div>
      {limit !== null && (
        <div className="mt-1.5" aria-hidden>
          <Bar fraction={used / limit} color={over ? 'rgb(var(--pf-danger))' : full ? 'rgb(var(--pf-warning))' : undefined} />
        </div>
      )}
      {(over || full) && <p className={`mt-1 text-xs ${over ? 'text-danger' : 'text-warning'}`}>{over ? 'Acima do limite do Grátis' : 'No limite do Grátis'}</p>}
    </div>
  )
}

// ─── Primeiros passos ────────────────────────────────────────────────────────

export function StepsPanel({ steps, ctx }: { steps: Step[]; ctx: PanelContext }) {
  const done = steps.filter((s) => s.done).length
  return (
    <Panel title="Primeiros passos" subtitle={`${done} de ${steps.length} feitos`}>
      <ul className="space-y-0.5 px-5 py-3">
        {steps.map((step) => (
          <li key={step.id} className="flex items-center gap-2.5 py-1.5 text-sm">
            <span className={`grid h-4 w-4 shrink-0 place-items-center rounded-full ${step.done ? 'bg-brand-light text-surface' : 'border border-line/25'}`} aria-hidden>
              {step.done && <Check className="h-3 w-3" strokeWidth={3} />}
            </span>
            <span className={`min-w-0 flex-1 ${step.done ? 'text-geyser' : 'text-slate'}`}>
              {step.label}
              <span className="sr-only">{step.done ? ': feito' : ': ainda não'}</span>
            </span>
            {step.at && <span className="shrink-0 text-xs tabular-nums text-slate">{ctx.format.date(step.at)}</span>}
          </li>
        ))}
      </ul>
    </Panel>
  )
}

// ─── Dono e cadastro ─────────────────────────────────────────────────────────

export function ProfilePanel({ detail, stripeUrl, ctx }: { detail: AccountDetail; stripeUrl: string | null; ctx: PanelContext }) {
  const { owner, account } = detail
  return (
    <Panel title="Cadastro">
      <dl className="px-5 py-2 [&>div+div]:border-t [&>div+div]:border-line/[0.07]">
        <Row label="Dono">{owner ? owner.name ?? 'Sem nome' : 'Sem dono'}</Row>
        {owner?.email && (
          <Row label="E-mail">
            <span className="inline-flex max-w-full items-center gap-1">
              <a href={`mailto:${owner.email}`} className="min-w-0 break-all underline decoration-slate/40 underline-offset-4 hover:text-brand-light">{owner.email}</a>
              <CopyButton value={owner.email} label="Copiar e-mail" />
            </span>
          </Row>
        )}
        {owner && <Row label="E-mail confirmado">{owner.email_confirmed ? 'Sim' : 'Não'}</Row>}
        {owner?.registered_at && <Row label="Login criado em">{ctx.format.date(owner.registered_at)}</Row>}
        <Row label="Conta criada em">{ctx.format.date(account.created_at)}</Row>
        {owner && owner.other_accounts.length > 0 && (
          <Row label="Outras contas do dono">
            <span className="flex flex-col items-end gap-1">
              {owner.other_accounts.map((other) => (
                <Link key={other.id} href={`/master/contas/${other.id}`} prefetch={false} className="underline decoration-slate/40 underline-offset-4 hover:text-brand-light">
                  {other.name}
                </Link>
              ))}
            </span>
          </Row>
        )}
        <Row label="Horário e moeda">{TIMEZONE_OPTIONS.find((t) => t.value === account.timezone)?.label ?? account.timezone} · {account.currency}</Row>
        <Row label="Código da conta">
          <span className="inline-flex items-center gap-1">
            <code className="font-mono text-xs">{account.id.slice(0, 8)}…</code>
            <CopyButton value={account.id} label="Copiar código da conta" />
          </span>
        </Row>
        {stripeUrl && (
          <Row label="Cobrança">
            <a href={stripeUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline decoration-slate/40 underline-offset-4 hover:text-brand-light">
              Abrir no Stripe <ExternalLink className="h-3.5 w-3.5" aria-hidden />
            </a>
          </Row>
        )}
      </dl>
    </Panel>
  )
}

// ─── Quanto usa do CRM ───────────────────────────────────────────────────────

export function FeaturesPanel({ detail, ctx }: { detail: AccountDetail; ctx: PanelContext }) {
  const { features, tasks, conversations } = detail
  const n = ctx.format.number
  return (
    <Panel title="O que usa do CRM">
      <dl className="px-5 py-2 [&>div+div]:border-t [&>div+div]:border-line/[0.07]">
        <Row label="Conversas">{n(conversations.total)}{conversations.unread > 0 ? ` (${n(conversations.unread)} não lidas)` : ''}</Row>
        <Row label="Tarefas em aberto">{n(tasks.open)}{tasks.overdue > 0 ? ` (${n(tasks.overdue)} atrasadas)` : ''}</Row>
        <Row label="Tarefas feitas em 30 dias">{n(tasks.done_last30)}</Row>
        <Row label="Anotações nos leads">{n(features.activities)}</Row>
        <Row label="Empresas">{n(features.companies)}</Row>
        <Row label="Etiquetas">{n(features.tags)}</Row>
        <Row label="Campos personalizados">{n(features.custom_fields)}</Row>
        <Row label="Roteiros de atividades">{n(features.playbooks)}</Row>
        <Row label="Painéis do dashboard">{n(features.dashboards)}</Row>
        <Row label="Metas">{n(features.goals)}</Row>
      </dl>
    </Panel>
  )
}

// ─── Acessos da equipe do CRM ────────────────────────────────────────────────

export function AccessPanel({ detail, ctx }: { detail: AccountDetail; ctx: PanelContext }) {
  const { total, rows } = detail.access
  return (
    <Panel title="Acessos da nossa equipe" subtitle={total > rows.length ? `Os ${rows.length} mais recentes de ${ctx.format.number(total)}` : undefined}>
      {rows.length === 0 ? (
        <EmptyState>Ninguém da equipe entrou nesta conta.</EmptyState>
      ) : (
        <ShowMore initial={4} label="acessos">
          {rows.map((row) => {
            const outcome = accessOutcome(row, ctx.now.getTime())
            return (
              <li key={row.id} className="px-5 py-3 text-sm">
                <p className="break-all text-geyser">{row.admin_email}</p>
                <p className="mt-0.5 text-xs tabular-nums text-slate">
                  {ctx.format.dateTime(row.entered_at)} · {durationText(outcome.durationMs)} · {outcome.label}
                </p>
              </li>
            )
          })}
        </ShowMore>
      )}
    </Panel>
  )
}
