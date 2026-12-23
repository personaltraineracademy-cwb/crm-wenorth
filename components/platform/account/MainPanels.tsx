import { AlertOctagon, AlertTriangle, CheckCircle2, Info, MinusCircle, XCircle } from 'lucide-react'
import { EmptyState, Panel, getInitials } from '@/components/dashboard/dashboard-ui'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import type { AccountDetail } from '@/lib/platform/account-detail'
import { createFormatters } from '@/lib/utils/locale'
import { channelLabel, type Signal, type TimelineEvent } from '../account-view'
import { ShowMore } from './ShowMore'
import { DividedList, Figure, PanelFooter, Person, When, type PanelContext } from './ui'

const ROLE = { admin: 'Administrador', member: 'Membro' } as const
const plural = (n: string, count: number, one: string, many: string) => `${n} ${count === 1 ? one : many}`

// ─── Precisa de atenção ──────────────────────────────────────────────────────

const SIGNAL_STYLE = {
  danger: { icon: AlertOctagon, color: 'text-danger', label: 'Grave' },
  warning: { icon: AlertTriangle, color: 'text-warning', label: 'Atenção' },
  info: { icon: Info, color: 'text-slate', label: 'Aviso' },
} as const

export function AttentionPanel({ signals }: { signals: Signal[] }) {
  return (
    <Panel title="Precisa de atenção">
      {signals.length === 0 ? (
        <p className="flex items-center gap-2.5 px-5 py-4 text-sm text-geyser">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-success" aria-hidden />
          Nada pedindo atenção agora.
        </p>
      ) : (
        <DividedList>
          {signals.map((signal) => {
            const { icon: Icon, color, label } = SIGNAL_STYLE[signal.level]
            return (
              <li key={signal.id} className="flex gap-3 px-5 py-3">
                <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${color}`} aria-hidden />
                <div className="min-w-0 text-sm [overflow-wrap:anywhere]">
                  <p className="font-semibold text-heading">
                    <span className="sr-only">{label}: </span>
                    {signal.title}
                  </p>
                  <p className="mt-0.5 text-slate">{signal.detail}</p>
                </div>
              </li>
            )
          })}
        </DividedList>
      )}
    </Panel>
  )
}

// ─── Vendas ──────────────────────────────────────────────────────────────────

export function SalesPanel({ detail, ctx }: { detail: AccountDetail; ctx: PanelContext }) {
  const { deals, pipelines, lead_origins: origins } = detail
  const closed = deals.won + deals.lost
  const n = ctx.format.number
  const topOrigin = Math.max(...origins.map((o) => o.total), 1)
  return (
    <Panel title="Vendas" subtitle="Desde que a conta foi criada">
      {deals.open + closed === 0 ? (
        <EmptyState>Nenhum negócio criado ainda.</EmptyState>
      ) : (
        <dl className="grid grid-cols-2 gap-x-4 gap-y-5 px-5 py-5 lg:grid-cols-4">
          <Figure label="Em aberto" value={ctx.format.currencyValue(deals.open_value)} hint={plural(n(deals.open), deals.open, 'negócio', 'negócios')} />
          <Figure label="Ganho" value={ctx.format.currencyValue(deals.won_value)} hint={plural(n(deals.won), deals.won, 'venda', 'vendas')} />
          <Figure
            label="Conversão"
            value={closed > 0 ? ctx.format.percent(deals.won / closed, 0) : '—'}
            hint={closed > 0 ? `${n(deals.won)} de ${plural(n(closed), closed, 'negócio fechado', 'negócios fechados')}` : 'Nenhum negócio fechado'}
          />
          <Figure label="Parados há 30 dias" value={n(deals.stale)} hint="Negócios sem mudar de etapa" />
        </dl>
      )}
      <div className="grid border-t border-line/[0.07] sm:grid-cols-2 sm:divide-x sm:divide-line/[0.07]">
        <div className="px-5 py-4">
          <h3 className="text-xs font-medium text-slate">Funis</h3>
          {pipelines.length === 0 ? (
            <p className="mt-2 text-sm text-slate">Nenhum funil.</p>
          ) : (
            <ul className="mt-2 space-y-2 text-sm">
              {pipelines.map((p, i) => (
                <li key={`${p.name}-${i}`} className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 truncate text-geyser" title={p.name}>{p.name}</span>
                  <span className="shrink-0 text-xs tabular-nums text-slate">
                    {plural(n(p.open), p.open, 'aberto', 'abertos')} · {plural(n(p.won), p.won, 'ganho', 'ganhos')}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="border-t border-line/[0.07] px-5 py-4 sm:border-t-0">
          <h3 className="text-xs font-medium text-slate">De onde vêm os leads</h3>
          {origins.length === 0 ? (
            <p className="mt-2 text-sm text-slate">Nenhum lead ainda.</p>
          ) : (
            <ul className="mt-2 space-y-2 text-sm">
              {origins.map((o) => (
                <li key={o.origin ?? 'sem'} className="grid grid-cols-[minmax(0,1fr)_72px_auto] items-center gap-3">
                  <span className="truncate text-geyser" title={o.origin ?? undefined}>{o.origin ?? 'Sem origem'}</span>
                  <span className="h-1.5 rounded-full bg-line/[0.08]" aria-hidden>
                    <span className="block h-full rounded-full bg-brand-light" style={{ width: `${(o.total / topOrigin) * 100}%` }} />
                  </span>
                  <span className="min-w-6 text-right text-xs tabular-nums text-slate">{n(o.total)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Panel>
  )
}

// ─── Equipe ──────────────────────────────────────────────────────────────────

export function TeamPanel({ detail, ctx }: { detail: AccountDetail; ctx: PanelContext }) {
  const { members, invites } = detail
  const n = ctx.format.number
  const person = (m: AccountDetail['members'][number]) => (
    <div className="flex min-w-0 items-center gap-3">
      <Avatar>
        {m.avatar_url && <AvatarImage src={m.avatar_url} alt="" />}
        <AvatarFallback className="bg-line/[0.08] text-xs text-geyser">{getInitials(m.name ?? m.email ?? '?')}</AvatarFallback>
      </Avatar>
      <Person name={m.name} email={m.email} />
    </div>
  )
  const role = (m: AccountDetail['members'][number]) => (
    <span className="flex flex-wrap items-center gap-1.5">
      {m.is_owner ? 'Dono' : ROLE[m.role]}
      {!m.email_confirmed && <Badge variant="warning">E-mail não confirmado</Badge>}
    </span>
  )

  return (
    <Panel title="Equipe do cliente" subtitle={plural(n(members.length), members.length, 'pessoa com acesso', 'pessoas com acesso')}>
      {members.length === 0 ? (
        <EmptyState>Ninguém tem acesso a esta conta.</EmptyState>
      ) : (
        <>
          <div className="hidden lg:block">
            <Table aria-label="Equipe do cliente">
              <TableHeader>
                <TableRow>
                  <TableHead>Pessoa</TableHead>
                  <TableHead>Papel</TableHead>
                  <TableHead>Usou o CRM</TableHead>
                  <TableHead className="text-right">Leads</TableHead>
                  <TableHead className="text-right">Vendas</TableHead>
                  <TableHead className="text-right"><abbr title="Mensagens enviadas pelo CRM em 30 dias" className="no-underline">Mensagens</abbr></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {members.map((m) => (
                  <TableRow key={m.id}>
                    <TableCell className="max-w-[320px] whitespace-normal">{person(m)}</TableCell>
                    <TableCell className="text-sm">{role(m)}</TableCell>
                    <TableCell className="text-sm"><LastSeen member={m} ctx={ctx} /></TableCell>
                    <TableCell className="text-right tabular-nums">{n(m.leads)}</TableCell>
                    <TableCell className="text-right tabular-nums">{n(m.won_deals)}</TableCell>
                    <TableCell className="text-right tabular-nums">{n(m.messages_30d)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <DividedList className="lg:hidden">
            {members.map((m) => (
              <li key={m.id} className="space-y-2 px-5 py-3.5">
                {person(m)}
                <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs text-slate [&_dd]:text-geyser">
                  <div><dt>Papel</dt><dd>{role(m)}</dd></div>
                  <div><dt>Usou o CRM</dt><dd><LastSeen member={m} ctx={ctx} /></dd></div>
                  <div><dt>Leads e vendas</dt><dd>{plural(n(m.leads), m.leads, 'lead', 'leads')}, {plural(n(m.won_deals), m.won_deals, 'venda', 'vendas')}</dd></div>
                  <div><dt>Enviadas em 30 dias</dt><dd>{plural(n(m.messages_30d), m.messages_30d, 'mensagem', 'mensagens')}</dd></div>
                </dl>
              </li>
            ))}
          </DividedList>
        </>
      )}
      {invites.length > 0 && (
        <div className="border-t border-line/[0.07] px-5 py-4">
          <h3 className="text-xs font-medium text-slate">Convites não aceitos</h3>
          <ul className="mt-2 space-y-2 text-sm">
            {invites.map((i) => (
              <li key={`${i.email}-${i.created_at}`} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                <span className="min-w-0 break-all text-geyser">{i.email}</span>
                <span className="text-xs text-slate">
                  {ROLE[i.role]} · {i.expired ? 'venceu' : 'vale até'} {i.expired ? `em ${ctx.format.date(i.expires_at)}` : ctx.format.date(i.expires_at)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {members.length > 0 && <PanelFooter>Leads e vendas são os de cada pessoa, desde que a conta foi criada. Mensagens são as que ela enviou pelo CRM em 30 dias.</PanelFooter>}
    </Panel>
  )
}

function LastSeen({ member, ctx }: { member: AccountDetail['members'][number]; ctx: PanelContext }) {
  return (
    <>
      <When value={member.last_seen_at} ctx={ctx} empty="Nunca entrou" />
      {member.last_seen_at && !member.only_here && <span className="block text-xs text-slate">talvez em outra conta</span>}
    </>
  )
}

/** O CRM guarda os 500 últimos envios de cada formulário: nesse número, pode ter havido mais. */
const FORM_CAP = 500

// ─── Canais e integrações ────────────────────────────────────────────────────

type State = 'ok' | 'off' | 'error'
const STATE = {
  ok: { icon: CheckCircle2, color: 'text-success' },
  off: { icon: MinusCircle, color: 'text-slate' },
  error: { icon: XCircle, color: 'text-danger' },
} as const

function Integration({ state, status, name, info, problem }: { state: State; status: string; name: string; info: React.ReactNode; problem?: string | null }) {
  const { icon: Icon, color } = STATE[state]
  return (
    <li className="flex flex-col gap-1 px-5 py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
      <div className="min-w-0 text-sm">
        <p className="font-medium text-heading [overflow-wrap:anywhere]">{name}</p>
        <p className="mt-0.5 text-xs text-slate [overflow-wrap:anywhere]">{info}</p>
        {problem && <p className="mt-0.5 text-xs text-danger [overflow-wrap:anywhere]">{problem}</p>}
      </div>
      <span className={`inline-flex shrink-0 items-center gap-1.5 text-sm ${color}`}>
        <Icon className="h-4 w-4" aria-hidden />
        {status}
      </span>
    </li>
  )
}

export function IntegrationsPanel({ detail, ctx }: { detail: AccountDetail; ctx: PanelContext }) {
  const { channels, forms, webhooks, api_tokens: tokens, meta_ads: meta } = detail
  const n = ctx.format.number
  const items = [
    ...channels.map((c) => (
      <Integration
        key={c.id}
        name={channelLabel(c.provider)}
        state={c.status === 'connected' ? 'ok' : c.status === 'error' ? 'error' : 'off'}
        status={c.status === 'connected' ? 'Conectado' : c.status === 'error' ? 'Com erro' : 'Desconectado'}
        info={
          <>
            {[c.account_name, c.account_handle].filter(Boolean).join(' · ')}
            {(c.account_name || c.account_handle) && ' · '}
            {c.last_message_at ? <>última mensagem <When value={c.last_message_at} ctx={ctx} /></> : 'nenhuma mensagem ainda'}
          </>
        }
        problem={c.status === 'connected' ? null : c.error}
      />
    )),
    ...forms.map((f) => (
      <Integration
        key={f.id}
        name={`Formulário: ${f.name}`}
        state={!f.is_active ? 'off' : f.failed_last7 > 0 ? 'error' : 'ok'}
        status={!f.is_active ? 'Desligado' : f.failed_last7 > 0 ? 'Com falhas' : 'Ligado'}
        info={f.total === 0 ? 'Nenhum envio recebido' : <>{f.total >= FORM_CAP ? `${n(FORM_CAP)} envios ou mais` : plural(n(f.total), f.total, 'envio', 'envios')}, {n(f.last30)}{f.last30 >= FORM_CAP ? ' ou mais' : ''} em 30 dias · último <When value={f.last_at} ctx={ctx} /></>}
        problem={f.failed_last7 > 0 ? plural(n(f.failed_last7), f.failed_last7, 'falha em 7 dias', 'falhas em 7 dias') : null}
      />
    )),
    ...(meta
      ? [
          <Integration
            key="meta"
            name="Meta Ads"
            state={meta.status === 'error' ? 'error' : 'ok'}
            status={meta.status === 'error' ? 'Com erro' : 'Conectado'}
            info={<>{plural(n(meta.accounts), meta.accounts, 'conta de anúncio', 'contas de anúncio')} · {meta.spend_last30.length > 0 ? `investiu ${meta.spend_last30.map((s) => createFormatters({ currency: s.currency }).currencyValue(s.total)).join(' + ')}` : 'sem investimento'} em 30 dias · atualizado <When value={meta.last_sync_at} ctx={ctx} empty="nunca" /></>}
            problem={meta.status === 'error' ? meta.error : null}
          />,
        ]
      : []),
    ...webhooks.map((h) => (
      <Integration
        key={h.id}
        name={`Aviso automático: ${h.name}`}
        state={!h.is_active ? 'off' : h.failed_last7 > 0 ? 'error' : 'ok'}
        status={!h.is_active ? 'Desligado' : h.failed_last7 > 0 ? 'Com falhas' : 'Ligado'}
        info={h.last_triggered_at ? <>Último envio <When value={h.last_triggered_at} ctx={ctx} />{h.last_status_code && h.last_status_code >= 400 ? ` (erro ${h.last_status_code})` : ''}</> : 'Nenhum envio ainda'}
        problem={h.failed_last7 > 0 ? plural(n(h.failed_last7), h.failed_last7, 'falha em 7 dias', 'falhas em 7 dias') : null}
      />
    )),
    ...tokens.map((t) => {
      const expired = t.expires_at !== null && Date.parse(t.expires_at) <= ctx.now.getTime()
      return (
        <Integration
          key={t.id}
          name={`Chave de API: ${t.name}`}
          state={expired ? 'off' : 'ok'}
          status={expired ? 'Vencida' : 'Ativa'}
          info={<>Usada <When value={t.last_used_at} ctx={ctx} empty="nunca" />{t.expires_at ? ` · ${expired ? 'venceu' : 'vale até'} ${ctx.format.date(t.expires_at)}` : ''}</>}
        />
      )
    }),
  ]
  return (
    <Panel title="Canais e integrações">
      {items.length === 0 ? <EmptyState>Nenhum canal ou integração configurado.</EmptyState> : <ShowMore initial={6} label="itens">{items}</ShowMore>}
    </Panel>
  )
}

// ─── Linha do tempo ──────────────────────────────────────────────────────────

const DOT = {
  account: 'bg-heading',
  person: 'bg-slate',
  channel: 'bg-brand-light',
  integration: 'bg-slate',
  milestone: 'bg-brand-light',
  plan: 'bg-warning',
} as const

export function TimelinePanel({ events, ctx }: { events: TimelineEvent[]; ctx: PanelContext }) {
  return (
    <Panel title="Linha do tempo" subtitle="Os marcos da conta, do mais novo para o mais antigo">
      <ShowMore initial={8} label={events.length - 8 === 1 ? 'marco' : 'marcos'}>
        {events.map((event) => (
          <li key={event.id} className="grid grid-cols-[8px_minmax(0,1fr)] gap-x-3 px-5 py-3 sm:grid-cols-[8px_minmax(0,1fr)_auto]">
            <span className={`mt-1.5 h-2 w-2 rounded-full ${DOT[event.kind]}`} aria-hidden />
            <div className="min-w-0 text-sm [overflow-wrap:anywhere]">
              <p className="font-medium text-heading">{event.title}</p>
              {event.detail && <p className="mt-0.5 text-xs text-slate">{event.detail}</p>}
            </div>
            <time dateTime={event.at} className="col-start-2 text-xs tabular-nums text-slate sm:col-start-3 sm:pt-0.5">
              {ctx.format.dateTime(event.at)}
            </time>
          </li>
        ))}
      </ShowMore>
    </Panel>
  )
}
