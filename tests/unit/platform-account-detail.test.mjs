// Rodar: npm run test:unit
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  attentionSignals,
  compareText,
  firstSteps,
  lastActivityAt,
  planEventText,
  planSource,
  timelineOf,
  usageOf,
} from '../../components/platform/account-view.ts'
import { downgradeEffects, reasonLabel, reasonsFor } from '../../lib/platform/plan-rules.ts'

const NOW = Date.parse('2026-12-23T15:00:00Z')
const DAY = 86_400_000
const ago = (days) => new Date(NOW - days * DAY).toISOString()
const LIMITS = { leads: 50, people: 2, channels: 1 }
const ctx = { nowMs: NOW, today: '2026-12-23', limits: LIMITS, date: (v) => v.slice(0, 10) }
const text = { reason: reasonLabel, date: (v) => v.slice(0, 10) }

const channel = (over) => ({ id: 'c1', provider: 'whatsapp_waha', status: 'connected', account_name: 'Loja', account_handle: null, connected_at: ago(5), updated_at: ago(1), error: null, last_message_at: ago(0), ...over })
const member = (over) => ({ id: 'dono', name: 'Dona', email: 'dona@x.com', avatar_url: null, role: 'admin', is_owner: true, joined_at: ago(10), email_confirmed: true, last_seen_at: ago(1), only_here: true, leads: 0, won_deals: 0, messages_30d: 0, ...over })
const form = (over) => ({ id: 'f1', name: 'Site', is_active: true, created_at: ago(5), total: 0, last30: 0, failed_last7: 0, blocked_last30: 0, first_ok_at: null, last_at: null, ...over })

/** Conta saudável: nada pede atenção. */
const detail = (over = {}) => ({
  account: { id: 'w', name: 'Conta', slug: 'conta', created_at: ago(10), timezone: 'America/Sao_Paulo', currency: 'BRL', plan: 'free', billing_plan: 'free', stripe_customer_id: null, stripe_subscription_id: null, ...over.account },
  owner: { id: 'dono', name: 'Dona', email: 'dona@x.com', avatar_url: null, registered_at: ago(10), email_confirmed: true, is_test: false, other_accounts: [] },
  grant: null, plan_events: [], members: [member()], invites: [],
  lead_origins: [], first_move_at: null, pipelines: [], weeks: [],
  channels: [channel()], forms: [], webhooks: [], api_tokens: [], meta_ads: null,
  features: { companies: 0, activities: 0, tags: 0, custom_fields: 0, playbooks: 0, dashboards: 0, goals: 0 },
  access: { total: 0, rows: [] }, tasks: { open: 0, overdue: 0, done_last30: 0 },
  ...Object.fromEntries(Object.entries(over).filter(([k]) => !['account', 'leads', 'deals', 'messages', 'conversations'].includes(k))),
  leads: { total: 0, last30: 0, prev30: 0, first_at: null, last_at: null, ...over.leads },
  deals: { open: 0, open_value: 0, won: 0, won_value: 0, lost: 0, won_last30: 0, won_value_last30: 0, won_prev30: 0, won_value_prev30: 0, lost_last30: 0, stale: 0, first_at: null, first_won_at: null, last_change_at: null, ...over.deals },
  messages: { total: 0, received_last30: 0, sent_last30: 0, prev30: 0, failed_last7: 0, first_received_at: null, first_sent_at: null, last_received_at: null, last_sent_at: null, ...over.messages },
  conversations: { total: 0, unread: 0, last30: 0, ...over.conversations },
})
const ids = (d) => attentionSignals(d, ctx).map((s) => s.id)

test('conta saudável não tem nada pedindo atenção', () => {
  assert.deepEqual(attentionSignals(detail(), ctx), [])
})

test('WhatsApp: caído só depois de ter funcionado; nunca conectado só depois de 3 dias', () => {
  const down = attentionSignals(detail({ channels: [channel({ status: 'disconnected', last_message_at: ago(3) })] }), ctx)
  assert.equal(down[0].level, 'danger')
  assert.equal(down[0].title, 'WhatsApp desconectado')
  assert.match(down[0].detail, /Última mensagem em 2026-12-20/)
  // o erro que veio do canal aparece com um ponto final só
  const failed = attentionSignals(detail({ channels: [channel({ status: 'error', error: 'Sessão encerrada no celular.', last_message_at: null })] }), ctx)
  assert.equal(failed[0].detail, 'Sessão encerrada no celular.')
  // tentou outro tipo antes, mas um WhatsApp está de pé
  assert.deepEqual(ids(detail({ channels: [channel(), channel({ id: 'c2', provider: 'whatsapp_zapi', status: 'disconnected' })] })), [])
  assert.deepEqual(ids(detail({ channels: [] })), ['whatsapp'])
  assert.deepEqual(ids(detail({ channels: [], account: { created_at: ago(1) } })), [])
})

test('limite de leads: avisa aos 80%, alerta no limite e some no Pro', () => {
  assert.deepEqual(ids(detail({ leads: { total: 39 } })), [])
  assert.equal(attentionSignals(detail({ leads: { total: 40 } }), ctx)[0].level, 'warning')
  const full = attentionSignals(detail({ leads: { total: 50 }, forms: [form({ blocked_last30: 3 })] }), ctx)
  assert.equal(full[0].level, 'danger')
  assert.match(full[0].detail, /3 cadastros de formulário ficaram de fora/)
  assert.deepEqual(ids(detail({ leads: { total: 500 }, account: { plan: 'pro' } })), [])
})

test('Pro liberado: avisa na última semana, inclusive no último dia', () => {
  const pro = (expires_on) => detail({ account: { plan: 'pro' }, grant: { reason: 'teste', note: null, expires_on, granted_at: ago(1), granted_by: null } })
  assert.deepEqual(ids(pro('2026-12-31')), [])
  assert.match(attentionSignals(pro('2026-12-30'), ctx)[0].title, /em 7 dias/)
  assert.match(attentionSignals(pro('2026-12-24'), ctx)[0].title, /em 1 dia$/)
  assert.match(attentionSignals(pro('2026-12-23'), ctx)[0].title, /termina hoje/)
  assert.deepEqual(ids(pro(null)), [])
  // quem paga continua Pro: a validade do que foi liberado não é um problema
  const paid = pro('2026-12-24')
  paid.account.billing_plan = 'pro'
  assert.deepEqual(ids(paid), [])
})

test('conta parada: 14 dias sem ninguém abrir, ou nunca aberta', () => {
  assert.deepEqual(ids(detail({ members: [member({ last_seen_at: ago(13) })] })), [])
  assert.deepEqual(ids(detail({ members: [member({ last_seen_at: ago(14) })] })), ['parada'])
  assert.deepEqual(ids(detail({ account: { created_at: ago(20) }, members: [member({ last_seen_at: null })] })), ['parada'])
  assert.deepEqual(ids(detail({ members: [] })), ['sem-equipe'])
})

test('o mais grave vem primeiro', () => {
  const levels = attentionSignals(detail({ conversations: { unread: 2 }, messages: { failed_last7: 1 }, leads: { total: 60 } }), ctx).map((s) => s.level)
  assert.deepEqual(levels, ['danger', 'warning', 'info'])
})

test('uso: convite vencido não ocupa vaga e canal desligado não conta', () => {
  const invite = (expired) => ({ email: 'a@b.c', role: 'member', created_at: ago(1), expires_at: ago(0), expired })
  assert.deepEqual(
    usageOf(detail({ leads: { total: 7 }, invites: [invite(false), invite(true)], channels: [channel(), channel({ id: 'c2', status: 'disconnected' })] })),
    { leads: 7, people: 2, channels: 1 }
  )
})

test('de onde vem o plano', () => {
  assert.equal(planSource(detail()), 'free')
  assert.equal(planSource(detail({ account: { plan: 'pro' } })), 'granted')
  assert.equal(planSource(detail({ account: { plan: 'pro', billing_plan: 'pro' } })), 'paid')
})

test('primeiros passos', () => {
  const empty = firstSteps(detail({ channels: [channel({ status: 'disconnected', last_message_at: null })] }))
  assert.equal(empty.length, 8)
  assert.ok(empty.every((s) => !s.done && s.at === null))
  const full = firstSteps(detail({
    messages: { first_received_at: ago(4), first_sent_at: ago(4) }, leads: { first_at: ago(4) }, first_move_at: ago(3),
    deals: { won: 1, first_won_at: ago(2) }, members: [member(), member({ id: 'v', is_owner: false, joined_at: ago(2) })],
    forms: [form({ first_ok_at: ago(1) }), form({ id: 'f2', first_ok_at: ago(3) })],
  }))
  assert.ok(full.every((s) => s.done))
  assert.equal(full.find((s) => s.id === 'formulario').at, ago(3))
})

test('linha do tempo: mais novo primeiro, conta criada no fim', () => {
  const t = timelineOf(detail({
    leads: { first_at: ago(10) },
    plan_events: [{ id: 9, kind: 'liberado', plan_before: 'free', plan_after: 'pro', expires_before: null, expires_after: '2027-01-22', reason: 'cortesia', note: 'Lançamento', admin_email: 'equipe@x.com', created_at: ago(1) }],
  }), text)
  assert.equal(t[0].title, 'Pro liberado até 2027-01-22')
  assert.equal(t[0].detail, 'Cortesia · Lançamento · por equipe@x.com')
  assert.equal(t.at(-1).title, 'Conta criada')
})

test('textos do histórico de plano', () => {
  const e = (over) => planEventText({ id: 1, kind: 'venceu', plan_before: 'pro', plan_after: 'free', expires_before: null, expires_after: null, reason: 'teste', note: null, admin_email: null, created_at: ago(1), ...over }, text)
  assert.deepEqual(e({}), { title: 'O Pro liberado venceu; voltou para o Grátis', detail: 'Automático' })
  assert.match(e({ plan_after: 'pro' }).title, /segue Pro pela assinatura/)
  assert.equal(e({ kind: 'liberado' }).title, 'Pro liberado, sem prazo')
  assert.equal(e({ kind: 'alterado' }).title, 'Pro alterado: agora vale sem prazo')
  assert.equal(e({ kind: 'alterado', expires_after: '2027-01-22' }).title, 'Pro alterado: agora vale até 2027-01-22')
  assert.equal(e({ kind: 'assinou' }).detail, 'Pelo Stripe')
})

test('última atividade é a mais recente de todas', () => {
  assert.equal(lastActivityAt(detail({ leads: { last_at: ago(3) }, messages: { last_sent_at: ago(0.5) } })), ago(0.5))
  assert.equal(lastActivityAt(detail({ members: [member({ last_seen_at: null })] })), null)
})

test('comparação só quando existem 30 dias anteriores inteiros', () => {
  assert.equal(compareText(10, 0, 30), null)
  assert.equal(compareText(10, 4, 90), '6 a mais que nos 30 dias antes')
  assert.equal(compareText(1, 4, 90), '3 a menos que nos 30 dias antes')
  assert.equal(compareText(4, 4, 90), 'igual aos 30 dias antes')
})

test('voltar para o Grátis: só lista o que muda de verdade', () => {
  assert.deepEqual(downgradeEffects({ leads: 10, people: 1, channels: 1 }, LIMITS), [])
  const all = downgradeEffects({ leads: 120, people: 4, channels: 2 }, LIMITS)
  assert.equal(all.length, 3)
  assert.match(all[0], /120 leads e o Grátis vai até 50/)
  assert.match(all[1], /ninguém é removido/)
  assert.match(downgradeEffects({ leads: 0, people: 2, channels: 0 }, LIMITS)[0], /o máximo do Grátis/)
})

test('motivos: cada troca tem a sua lista e o banco aceita os mesmos', () => {
  assert.ok(reasonsFor('pro').some((r) => r.value === 'pago_por_fora'))
  assert.ok(reasonsFor('free').some((r) => r.value === 'fim_do_acordo'))
  assert.equal(reasonLabel('cortesia'), 'Cortesia')
  assert.equal(reasonLabel(null), null)
})

test('quem participa de outra conta não prova uso desta', () => {
  const shared = member({ last_seen_at: ago(0), only_here: false })
  assert.equal(lastActivityAt(detail({ members: [shared] })), null)
  const quiet = attentionSignals(detail({ account: { created_at: ago(40) }, members: [shared], leads: { last_at: ago(20) } }), ctx)
  assert.deepEqual(quiet.map((s) => s.id), ['sem-movimento'])
  assert.match(quiet[0].title, /há 20 dias/)
  assert.deepEqual(ids(detail({ account: { created_at: ago(40) }, members: [shared], leads: { last_at: ago(2) } })), [])
  // abriu há muito tempo, em qualquer conta: aí vale o aviso de sempre
  assert.deepEqual(ids(detail({ members: [member({ last_seen_at: ago(20), only_here: false })] })), ['parada'])
})

test('aviso automático desligado depois de falhas também aparece', () => {
  const hook = (over) => ({ id: 'h', name: 'Zapier', is_active: true, last_triggered_at: ago(1), last_status_code: 500, failed_last7: 10, ...over })
  assert.match(attentionSignals(detail({ webhooks: [hook()] }), ctx)[0].title, /com falhas/)
  assert.match(attentionSignals(detail({ webhooks: [hook({ is_active: false })] }), ctx)[0].title, /desligado depois de falhas/)
  assert.deepEqual(ids(detail({ webhooks: [hook({ is_active: false, failed_last7: 0 })] })), [])
})

test('WhatsApp: o passo não mostra a data da última reconexão', () => {
  assert.deepEqual(firstSteps(detail()).find((s) => s.id === 'whatsapp'), { id: 'whatsapp', label: 'Conectou o WhatsApp', done: true, at: null })
})
