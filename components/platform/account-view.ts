/**
 * Ficha da conta: o que pede atenção, os primeiros passos e a linha do tempo.
 * Puro e só com imports de tipo, para rodar direto nos testes (tests/unit).
 *
 * Sem nota de 0 a 100 de propósito: com poucas contas, a frase que diz o que
 * aconteceu e quando ajuda mais do que um número que esconde o motivo.
 */
import type { AccountDetail } from '@/lib/platform/account-detail'
import type { PlanLimits, Usage } from '@/lib/platform/plan-rules'

const DAY_MS = 86_400_000

export interface ViewContext {
  nowMs: number
  /** Hoje em Brasília, 'AAAA-MM-DD'. */
  today: string
  limits: PlanLimits
  date: (value: string) => string
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
const daysSince = (iso: string, nowMs: number) => Math.floor((nowMs - Date.parse(iso)) / DAY_MS)
const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / DAY_MS)

const WHATSAPP = new Set(['whatsapp_waha', 'whatsapp_zapi', 'whatsapp_cloud'])

const CHANNEL_LABEL: Record<string, string> = {
  whatsapp_waha: 'WhatsApp (QR code)',
  whatsapp_zapi: 'WhatsApp (Z-API)',
  whatsapp_cloud: 'WhatsApp (API oficial)',
  instagram: 'Instagram Direct',
}

export const channelLabel = (provider: string) => CHANNEL_LABEL[provider] ?? provider

// ─── Uso e plano ─────────────────────────────────────────────────────────────

export function usageOf(detail: AccountDetail): Usage {
  return {
    leads: detail.leads.total,
    people: detail.members.length + detail.invites.filter((i) => !i.expired).length,
    channels: detail.channels.filter((c) => c.status === 'connected').length,
  }
}

/** De onde vem o plano que vale. */
export type PlanSource = 'free' | 'granted' | 'paid'

export function planSource(detail: Pick<AccountDetail, 'account'>): PlanSource {
  if (detail.account.billing_plan === 'pro') return 'paid'
  return detail.account.plan === 'pro' ? 'granted' : 'free'
}

/**
 * Última vez que a conta teve qualquer movimento (mesma conta da lista do painel).
 * Quem participa de outras contas não entra: pode ter aberto só a outra.
 */
export function lastActivityAt(detail: AccountDetail): string | null {
  const dates = [
    detail.leads.last_at,
    detail.deals.last_change_at,
    detail.messages.last_received_at,
    detail.messages.last_sent_at,
    lastSeenAt({ members: detail.members.filter((m) => m.only_here) }),
  ].filter((d): d is string => d !== null)
  return dates.reduce<string | null>((a, b) => (a === null || Date.parse(b) > Date.parse(a) ? b : a), null)
}

/** Última vez que alguém da equipe do cliente abriu o CRM (nesta ou em outra conta). */
export function lastSeenAt(detail: Pick<AccountDetail, 'members'>): string | null {
  return detail.members.reduce<string | null>(
    (latest, m) =>
      m.last_seen_at && (latest === null || Date.parse(m.last_seen_at) > Date.parse(latest)) ? m.last_seen_at : latest,
    null
  )
}

// ─── Precisa de atenção ──────────────────────────────────────────────────────

export interface Signal {
  id: string
  level: 'danger' | 'warning' | 'info'
  title: string
  detail: string
}

const LEVEL_ORDER: Record<Signal['level'], number> = { danger: 0, warning: 1, info: 2 }

export function attentionSignals(detail: AccountDetail, ctx: ViewContext): Signal[] {
  const { nowMs, limits, date } = ctx
  const signals: Signal[] = []
  const add = (level: Signal['level'], id: string, title: string, text: string) =>
    signals.push({ id, level, title, detail: text })

  const usage = usageOf(detail)
  const age = daysSince(detail.account.created_at, nowMs)

  // WhatsApp: só conta como caído se já funcionou e hoje nenhum está de pé.
  const whats = detail.channels.filter((c) => WHATSAPP.has(c.provider))
  if (!whats.some((c) => c.status === 'connected')) {
    const used = whats.find((c) => c.status === 'error' || c.last_message_at)
    if (used) {
      const last = used.last_message_at ? ` Última mensagem em ${date(used.last_message_at)}.` : ''
      add(
        'danger',
        'whatsapp',
        used.status === 'error' ? 'WhatsApp com erro' : 'WhatsApp desconectado',
        `${used.error ? `${used.error.replace(/[.\s]+$/, '')}.` : 'As mensagens dos clientes não chegam ao CRM.'}${last}`
      )
    } else if (age >= 3) {
      add('warning', 'whatsapp', 'WhatsApp não conectado', `A conta existe há ${plural(age, 'dia', 'dias')} e está sem nenhum WhatsApp ligado ao CRM.`)
    }
  }
  for (const c of detail.channels) {
    if (WHATSAPP.has(c.provider) || c.status !== 'error') continue
    add('warning', `canal-${c.id}`, `${channelLabel(c.provider)} com erro`, c.error ?? 'O canal parou de funcionar.')
  }

  if (detail.account.plan === 'free') {
    const blocked = detail.forms.reduce((total, f) => total + f.blocked_last30, 0)
    if (usage.leads >= limits.leads) {
      add(
        'danger',
        'limite-leads',
        usage.leads > limits.leads ? `Passou do limite de ${limits.leads} leads do Grátis` : `Chegou ao limite de ${limits.leads} leads do Grátis`,
        `Contato novo não vira lead.${blocked > 0 ? ` ${plural(blocked, 'cadastro de formulário ficou', 'cadastros de formulário ficaram')} de fora em 30 dias.` : ''}`
      )
    } else if (usage.leads >= limits.leads * 0.8) {
      add('warning', 'limite-leads', 'Perto do limite de leads', `Já usou ${usage.leads} dos ${limits.leads} leads do Grátis.`)
    }
    if (detail.account.stripe_subscription_id) {
      add('warning', 'pagamento', 'Assinatura sem pagamento em dia', 'Há uma assinatura do Pro no Stripe que não está valendo. O motivo aparece no painel do Stripe.')
    }
  }

  if (planSource(detail) === 'granted' && detail.grant?.expires_on) {
    const left = daysBetween(ctx.today, detail.grant.expires_on)
    if (left <= 7) {
      add(
        'warning',
        'validade',
        left <= 0 ? 'O Pro liberado termina hoje' : `O Pro liberado termina em ${plural(left, 'dia', 'dias')}`,
        `Último dia: ${date(detail.grant.expires_on)}. Depois a conta volta sozinha para o Grátis.`
      )
    }
  }

  const seen = lastSeenAt(detail)
  if (detail.members.length === 0) {
    add('danger', 'sem-equipe', 'Conta sem ninguém na equipe', 'Nenhum login tem acesso a esta conta.')
  } else {
    const idle = daysSince(seen ?? detail.account.created_at, nowMs)
    if (idle >= 14) {
      add(
        'warning',
        'parada',
        `Ninguém abre o CRM há ${idle} dias`,
        seen ? `Última vez em ${date(seen)}.` : 'Ninguém da equipe entrou desde que a conta foi criada.'
      )
    } else if (detail.members.some((m) => !m.only_here)) {
      // Alguém abriu o CRM, mas pode ter sido em outra conta: vale o que aconteceu nesta.
      const last = lastActivityAt(detail)
      const quiet = daysSince(last ?? detail.account.created_at, nowMs)
      if (quiet >= 14) {
        add('warning', 'sem-movimento', `Conta sem movimento há ${quiet} dias`, 'Nenhum lead, mensagem ou negócio mudou. A equipe usa o CRM, mas também participa de outra conta.')
      }
    }
  }

  if (detail.owner && !detail.owner.email_confirmed) {
    add('warning', 'email', 'E-mail do dono não confirmado', 'Ele pode não receber os avisos nem conseguir recuperar a senha.')
  }

  for (const f of detail.forms) {
    if (f.failed_last7 > 0) {
      add('warning', `form-${f.id}`, `Formulário “${f.name}” com falhas`, `${plural(f.failed_last7, 'envio não foi salvo como lead', 'envios não foram salvos como lead')} nos últimos 7 dias.`)
    }
  }
  for (const h of detail.webhooks) {
    // O CRM desliga sozinho depois de várias falhas seguidas: desligado com falha recente é o pior caso.
    if (h.failed_last7 > 0) {
      add(
        'warning',
        `webhook-${h.id}`,
        h.is_active ? `Aviso automático “${h.name}” com falhas` : `Aviso automático “${h.name}” desligado depois de falhas`,
        `${plural(h.failed_last7, 'entrega falhou', 'entregas falharam')} nos últimos 7 dias.${h.is_active ? '' : ' Nada mais é enviado até alguém ligar de novo.'}`
      )
    }
  }
  if (detail.messages.failed_last7 > 0) {
    add('warning', 'mensagens', 'Mensagens que não foram enviadas', `${plural(detail.messages.failed_last7, 'mensagem falhou', 'mensagens falharam')} nos últimos 7 dias.`)
  }
  if (detail.meta_ads?.status === 'error') {
    add('warning', 'meta', 'Meta Ads com erro', detail.meta_ads.error ?? 'Os números das campanhas pararam de atualizar.')
  }
  if (detail.conversations.unread > 0) {
    add('info', 'sem-leitura', plural(detail.conversations.unread, 'conversa com mensagem não lida', 'conversas com mensagem não lida'), 'Clientes que podem estar esperando resposta.')
  }

  return signals.sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level])
}

// ─── Primeiros passos ────────────────────────────────────────────────────────

export interface Step {
  id: string
  label: string
  done: boolean
  /** Quando aconteceu (nem todo passo tem data). */
  at: string | null
}

export function firstSteps(detail: AccountDetail): Step[] {
  const step = (id: string, label: string, at: string | null, done = at !== null): Step => ({ id, label, done, at: done ? at : null })
  const whats = detail.channels.filter((c) => WHATSAPP.has(c.provider))
  const connected = whats.find((c) => c.status === 'connected') ?? whats.find((c) => c.last_message_at)
  const second = detail.members
    .filter((m) => !m.is_owner)
    .map((m) => m.joined_at)
    .sort((a, b) => Date.parse(a) - Date.parse(b))[0]
  const form = detail.forms
    .flatMap((f) => (f.first_ok_at ? [f.first_ok_at] : []))
    .sort((a, b) => Date.parse(a) - Date.parse(b))[0]

  return [
    // Sem data: o CRM só guarda a última conexão, que muda a cada vez que o celular volta.
    step('whatsapp', 'Conectou o WhatsApp', null, Boolean(connected)),
    step('recebeu', 'Recebeu a primeira mensagem', detail.messages.first_received_at),
    step('respondeu', 'Respondeu pelo CRM', detail.messages.first_sent_at),
    step('lead', 'Teve o primeiro lead', detail.leads.first_at),
    step('funil', 'Moveu um negócio no funil', detail.first_move_at),
    step('venda', 'Marcou a primeira venda', detail.deals.first_won_at, detail.deals.won > 0),
    step('equipe', 'Trouxe mais alguém para a equipe', second ?? null),
    step('formulario', 'Recebeu lead por formulário', form ?? null),
  ]
}

// ─── Linha do tempo ──────────────────────────────────────────────────────────

export interface TimelineEvent {
  id: string
  at: string
  kind: 'account' | 'person' | 'channel' | 'plan' | 'milestone' | 'integration'
  title: string
  detail: string | null
}

export function timelineOf(
  detail: AccountDetail,
  text: { reason: (value: string | null) => string | null; date: (value: string) => string }
): TimelineEvent[] {
  const events: TimelineEvent[] = []
  const add = (id: string, at: string | null, kind: TimelineEvent['kind'], title: string, info: string | null = null) => {
    if (at) events.push({ id, at, kind, title, detail: info })
  }

  add('conta', detail.account.created_at, 'account', 'Conta criada', detail.owner ? `Por ${detail.owner.name ?? detail.owner.email}` : null)
  for (const m of detail.members) {
    if (m.is_owner) continue
    add(`pessoa-${m.id}`, m.joined_at, 'person', `${m.name ?? m.email ?? 'Uma pessoa'} entrou na equipe`, m.role === 'admin' ? 'Como administrador' : 'Como membro')
  }
  for (const c of detail.channels) {
    if (c.status !== 'connected' && !c.last_message_at) continue
    add(`canal-${c.id}`, c.connected_at, 'channel', `${channelLabel(c.provider)} conectado`, [c.account_name ?? c.account_handle, 'conexão mais recente'].filter(Boolean).join(' · '))
  }
  add('lead', detail.leads.first_at, 'milestone', 'Primeiro lead')
  add('recebeu', detail.messages.first_received_at, 'milestone', 'Primeira mensagem recebida')
  add('respondeu', detail.messages.first_sent_at, 'milestone', 'Primeira resposta pelo CRM')
  add('venda', detail.deals.first_won_at, 'milestone', 'Primeira venda ganha')
  for (const f of detail.forms) add(`form-${f.id}`, f.created_at, 'integration', `Formulário “${f.name}” criado`)
  for (const t of detail.api_tokens) add(`token-${t.id}`, t.created_at, 'integration', `Chave de API “${t.name}” criada`)
  add('meta', detail.meta_ads?.connected_at ?? null, 'integration', 'Meta Ads conectado')

  for (const e of detail.plan_events) {
    const p = planEventText(e, text)
    add(`plano-${e.id}`, e.created_at, 'plan', p.title, p.detail)
  }

  // Mais novo primeiro; "Conta criada" fica por último mesmo com a hora empatada.
  return events.sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || Number(a.id === 'conta') - Number(b.id === 'conta'))
}

export function planEventText(
  event: AccountDetail['plan_events'][number],
  text: { reason: (value: string | null) => string | null; date: (value: string) => string }
): { title: string; detail: string | null } {
  const until = event.expires_after ? ` até ${text.date(event.expires_after)}` : ', sem prazo'
  const title = {
    liberado: `Pro liberado${until}`,
    alterado: `Pro alterado: agora vale${event.expires_after ? until : ' sem prazo'}`,
    retirado: 'Voltou para o Grátis',
    venceu: event.plan_after === 'pro' ? 'O Pro liberado venceu; segue Pro pela assinatura' : 'O Pro liberado venceu; voltou para o Grátis',
    assinou: 'Assinatura do Pro começou a valer',
    assinatura_encerrada:
      event.plan_after === 'pro' ? 'Assinatura deixou de valer; segue Pro liberado pela equipe' : 'Assinatura deixou de valer; voltou para o Grátis',
  }[event.kind]
  const automatic = event.kind === 'venceu' || event.kind === 'assinou' || event.kind === 'assinatura_encerrada'
  const parts = automatic
    ? [event.kind === 'venceu' ? 'Automático' : 'Pelo Stripe']
    : [text.reason(event.reason), event.note, event.admin_email ? `por ${event.admin_email}` : null]
  return { title, detail: parts.filter(Boolean).join(' · ') || null }
}

// ─── Comparação com o período anterior ───────────────────────────────────────

/** "12 a mais que nos 30 dias antes"; null quando não há com o que comparar. */
export function compareText(current: number, previous: number, accountAgeDays: number): string | null {
  // Conta com menos de 60 dias não tem 30 dias anteriores inteiros para comparar.
  if (accountAgeDays < 60) return null
  if (current === previous) return 'igual aos 30 dias antes'
  return `${Math.abs(current - previous)} a ${current > previous ? 'mais' : 'menos'} que nos 30 dias antes`
}
