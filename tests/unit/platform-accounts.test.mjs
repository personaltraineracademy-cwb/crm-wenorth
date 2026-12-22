// Rodar: npm run test:unit
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  accessOutcome,
  durationText,
  filterAccounts,
  sortAccounts,
  splitByKind,
  summarizeAccounts,
} from '../../components/platform/accounts-view.ts'
import { foldAccents } from '../../lib/utils/search.ts'

const NOW = Date.parse('2026-12-22T15:00:00Z')
const HOUR = 3_600_000
const DAY = 24 * HOUR
const ago = (ms) => new Date(NOW - ms).toISOString()

const account = (over) => ({
  id: over.name,
  name: 'Conta',
  plan: 'free',
  created_at: ago(100 * DAY),
  owner_name: 'Dono',
  owner_email: 'dono@empresa.com.br',
  leads: 0,
  leads_30d: 0,
  last_activity_at: null,
  is_test: false,
  ...over,
})

const names = (list) => list.map((a) => a.name)

const sample = [
  account({ name: 'Ótica Central', owner_name: 'João Conceição', owner_email: 'joao@otica.com.br', leads: 5, leads_30d: 2, last_activity_at: ago(10 * DAY), created_at: ago(5 * DAY) }),
  account({ name: 'academia Ágil', owner_name: null, owner_email: null, plan: 'pro', leads: 40, leads_30d: 7, last_activity_at: ago(1 * DAY), created_at: ago(50 * DAY) }),
  account({ name: 'Zeta', plan: 'pro', leads: 40, leads_30d: 1, last_activity_at: null, created_at: ago(1 * DAY) }),
  account({ name: 'Teste', leads: 999, leads_30d: 999, plan: 'pro', last_activity_at: ago(HOUR), is_test: true }),
]

test('clientes e contas de teste ficam separados', () => {
  const { clients, tests } = splitByKind(sample)
  assert.deepEqual(names(clients), ['Ótica Central', 'academia Ágil', 'Zeta'])
  assert.deepEqual(names(tests), ['Teste'])
})

test('a busca acha por conta, dono ou e-mail, sem ligar para acento e maiúsculas', () => {
  assert.deepEqual(names(filterAccounts(sample, 'otica', foldAccents)), ['Ótica Central'])
  assert.deepEqual(names(filterAccounts(sample, 'CONCEICAO', foldAccents)), ['Ótica Central'])
  assert.deepEqual(names(filterAccounts(sample, 'joao@otica', foldAccents)), ['Ótica Central'])
  assert.deepEqual(names(filterAccounts(sample, '  agil ', foldAccents)), ['academia Ágil'])
  assert.deepEqual(filterAccounts(sample, 'não existe', foldAccents), [])
  assert.equal(filterAccounts(sample, '   ', foldAccents).length, sample.length)
})

test('ordenações: última atividade, mais leads, mais novas e nome', () => {
  const { clients } = splitByKind(sample)
  assert.deepEqual(names(sortAccounts(clients, 'activity')), ['academia Ágil', 'Ótica Central', 'Zeta'])
  // empate em leads: desempata pelo nome
  assert.deepEqual(names(sortAccounts(clients, 'leads')), ['academia Ágil', 'Zeta', 'Ótica Central'])
  assert.deepEqual(names(sortAccounts(clients, 'newest')), ['Zeta', 'Ótica Central', 'academia Ágil'])
  assert.deepEqual(names(sortAccounts(clients, 'name')), ['academia Ágil', 'Ótica Central', 'Zeta'])
  assert.deepEqual(names(clients), ['Ótica Central', 'academia Ágil', 'Zeta'], 'não altera a lista original')
})

test('os cartões contam só contas de clientes', () => {
  assert.deepEqual(summarizeAccounts(sample, NOW), { accounts: 3, active7d: 1, leads30d: 10, pro: 2 })
  assert.deepEqual(summarizeAccounts([], NOW), { accounts: 0, active7d: 0, leads30d: 0, pro: 0 })
  const limite = [account({ name: 'no limite', last_activity_at: ago(7 * DAY) }), account({ name: 'fora', last_activity_at: ago(7 * DAY + 1000) })]
  assert.equal(summarizeAccounts(limite, NOW).active7d, 1)
})

test('duração em texto simples', () => {
  assert.equal(durationText(0), 'menos de 1 min')
  assert.equal(durationText(59_000), 'menos de 1 min')
  assert.equal(durationText(60_000), '1 min')
  assert.equal(durationText(59 * 60_000), '59 min')
  assert.equal(durationText(HOUR), '1 h')
  assert.equal(durationText(2 * HOUR + 5 * 60_000), '2 h 5 min')
  assert.equal(durationText(-5000), 'menos de 1 min')
})

const session = (over) => ({
  entered_at: ago(3 * HOUR),
  expires_at: new Date(NOW - 3 * HOUR + 12 * HOUR).toISOString(),
  ended_at: null,
  ended_reason: null,
  ...over,
})

test('entrada aberta: ainda dentro, contando até agora', () => {
  assert.deepEqual(accessOutcome(session({}), NOW), {
    status: 'open',
    label: 'ainda dentro',
    endedAt: null,
    durationMs: 3 * HOUR,
  })
})

test('entrada encerrada: saiu ou trocou de conta', () => {
  const left = accessOutcome(session({ ended_at: ago(HOUR), ended_reason: 'saiu' }), NOW)
  assert.deepEqual(left, { status: 'left', label: 'saiu', endedAt: ago(HOUR), durationMs: 2 * HOUR })
  const switched = accessOutcome(session({ ended_at: ago(2 * HOUR), ended_reason: 'trocou' }), NOW)
  assert.equal(switched.label, 'trocou de conta')
  assert.equal(switched.durationMs, HOUR)
})

test('passou das 12 horas: a saída é a hora do vencimento, nunca depois', () => {
  const entered = ago(30 * HOUR)
  const expires = ago(18 * HOUR)
  const stillOpenInDb = accessOutcome(session({ entered_at: entered, expires_at: expires }), NOW)
  assert.deepEqual(stillOpenInDb, { status: 'expired', label: 'passou das 12 horas', endedAt: expires, durationMs: 12 * HOUR })
  const closedLater = accessOutcome(session({ entered_at: entered, expires_at: expires, ended_at: ago(HOUR), ended_reason: 'expirou' }), NOW)
  assert.equal(closedLater.endedAt, expires)
  assert.equal(closedLater.durationMs, 12 * HOUR)
})
