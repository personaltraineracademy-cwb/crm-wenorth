// Rodar: npm run test:unit
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildAttendanceMetrics, median, average, rankWaiting, providerLabel,
} from '../../lib/services/attendance-metrics.ts'

const TZ = 'America/Sao_Paulo'
const range = { gte: '2026-12-01T03:00:00.000Z', lt: '2026-12-08T03:00:00.000Z' }
const NOW = new Date('2026-12-09T12:00:00.000Z')
const at = (min) => new Date(Date.parse('2026-12-02T12:00:00.000Z') + min * 60_000).toISOString()

const conv = (id, extra = {}) => ({ id, provider: 'whatsapp_cloud', createdAt: at(0), assignedTo: null, ...extra })
const inb = (cid, min, extra = {}) => ({ conversationId: cid, direction: 'inbound', senderType: 'contact', senderId: null, at: at(min), deletedAt: null, ...extra })
const out = (cid, min, extra = {}) => ({ conversationId: cid, direction: 'outbound', senderType: 'agent', senderId: 'u1', at: at(min), deletedAt: null, ...extra })
const run = (conversations, messages) => buildAttendanceMetrics({ conversations, messages, range, timeZone: TZ, now: NOW })

test('mediana e média tratam vazio e pares', () => {
  assert.equal(median([]), null)
  assert.equal(average([]), null)
  assert.equal(median([3, 1, 2]), 2)
  assert.equal(median([1, 2, 3, 10]), 2.5)
  assert.equal(average([1, 2, 3, 10]), 4)
})

test('sem nenhuma conversa: tudo zerado, sem dividir por zero', () => {
  const r = run([], [])
  assert.equal(r.newConversations, 0)
  assert.equal(r.inboundMessages, 0)
  assert.equal(r.firstResponse.medianSeconds, null)
  assert.equal(r.firstResponse.unanswered, 0)
  assert.equal(r.responseTime.count, 0)
  assert.deepEqual(r.sla.map((s) => s.rate), [null, null, null])
  assert.equal(r.byAgent.length, 0)
  assert.equal(r.heatmap.length, 7)
})

test('primeira resposta: da primeira mensagem recebida até a primeira resposta humana', () => {
  const r = run([conv('a')], [inb('a', 0), inb('a', 1), out('a', 4), out('a', 30)])
  assert.equal(r.firstResponse.answered, 1)
  assert.equal(r.firstResponse.medianSeconds, 4 * 60)
  assert.equal(r.firstResponse.unanswered, 0)
  assert.equal(r.inboundMessages, 2)
  assert.equal(r.outboundMessages, 2)
})

test('resposta anterior à mensagem recebida é ignorada', () => {
  const r = run([conv('a')], [out('a', -10), inb('a', 0), out('a', 6)])
  assert.equal(r.firstResponse.medianSeconds, 6 * 60)
})

test('conversa sem resposta conta como "sem resposta" e fica fora do tempo', () => {
  const r = run([conv('a'), conv('b')], [inb('a', 0), out('a', 2), inb('b', 0)])
  assert.equal(r.firstResponse.answered, 1)
  assert.equal(r.firstResponse.unanswered, 1)
  assert.equal(r.firstResponse.medianSeconds, 120)
  // a conversa sem resposta pesa contra o percentual do prazo
  assert.equal(r.sla[0].within, 1)
  assert.equal(r.sla[0].total, 2)
  assert.equal(r.sla[0].rate, 0.5)
})

test('mensagem automática não conta como resposta humana', () => {
  const bot = out('a', 1, { senderType: 'bot', senderId: null })
  const r = run([conv('a')], [inb('a', 0), bot])
  assert.equal(r.firstResponse.unanswered, 1)
  assert.equal(r.outboundMessages, 1)
  const r2 = run([conv('a')], [inb('a', 0), bot, out('a', 9)])
  assert.equal(r2.firstResponse.medianSeconds, 9 * 60)
})

test('mensagem apagada é ignorada em tudo', () => {
  const apagada = out('a', 1, { deletedAt: at(2) })
  const r = run([conv('a')], [inb('a', 0), apagada, out('a', 8), inb('a', 3, { deletedAt: at(4) })])
  assert.equal(r.firstResponse.medianSeconds, 8 * 60)
  assert.equal(r.inboundMessages, 1)
  assert.equal(r.outboundMessages, 1)
})

test('faixas de prazo: 5 min, 15 min e 1 h', () => {
  const convs = [conv('a'), conv('b'), conv('c'), conv('d')]
  const msgs = [inb('a', 0), out('a', 5), inb('b', 0), out('b', 14), inb('c', 0), out('c', 60), inb('d', 0), out('d', 61)]
  const r = run(convs, msgs)
  assert.deepEqual(r.sla.map((s) => s.within), [1, 2, 3])
  assert.deepEqual(r.sla.map((s) => s.rate), [0.25, 0.5, 0.75])
})

test('tempo de resposta ao longo da conversa: cada bloco recebido até a resposta seguinte', () => {
  const r = run([conv('a')], [inb('a', 0), inb('a', 1), out('a', 10), inb('a', 20), out('a', 22), inb('a', 40)])
  // blocos: 0->10 (600 s), 20->22 (120 s); o último segue sem resposta
  assert.equal(r.responseTime.count, 2)
  assert.equal(r.responseTime.averageSeconds, 360)
  assert.equal(r.responseTime.medianSeconds, 360)
})

test('só conta conversas novas do período e mensagens dentro do período', () => {
  const velha = conv('old', { createdAt: '2026-11-01T12:00:00.000Z' })
  const fora = inb('a', 60 * 24 * 30) // um mês depois: fora do período
  const r = run([conv('a'), velha], [inb('a', 0), out('a', 3), fora, inb('old', 0), out('old', 50)])
  assert.equal(r.newConversations, 1)
  assert.equal(r.inboundMessages, 2) // a e old; a mensagem de um mês depois não entra
  assert.equal(r.firstResponse.answered, 1)
})

test('mapa de calor usa o fuso do workspace (dom=0)', () => {
  // 2026-12-02 12:00Z = quarta, 09:00 em São Paulo
  const r = run([conv('a')], [inb('a', 0), inb('a', 1)])
  assert.equal(r.heatmap[3][9], 2)
  assert.equal(r.heatmapMax, 2)
})

test('volume por canal com nome amigável', () => {
  const r = run([conv('a'), conv('b', { provider: 'instagram' })], [inb('a', 0), out('a', 2), inb('b', 0)])
  const wa = r.byProvider.find((p) => p.provider === 'whatsapp_cloud')
  const ig = r.byProvider.find((p) => p.provider === 'instagram')
  assert.equal(wa.label, 'WhatsApp')
  assert.equal(wa.inbound, 1)
  assert.equal(wa.outbound, 1)
  assert.equal(ig.label, 'Instagram')
  assert.equal(providerLabel('desconhecido'), 'Outro canal')
})

test('as variações de WhatsApp somam numa linha só', () => {
  const r = run([conv('a'), conv('b', { provider: 'whatsapp_zapi' }), conv('c', { provider: 'whatsapp_waha' })], [inb('a', 0), inb('b', 0), inb('c', 0), out('c', 3)])
  assert.equal(r.byProvider.length, 1)
  assert.equal(r.byProvider[0].label, 'WhatsApp')
  assert.equal(r.byProvider[0].conversations, 3)
  assert.equal(r.byProvider[0].inbound, 3)
  assert.equal(r.byProvider[0].outbound, 1)
})

test('tabela por atendente', () => {
  const convs = [conv('a', { assignedTo: 'u1' }), conv('b', { assignedTo: 'u2' }), conv('c', { assignedTo: 'u2' })]
  const msgs = [
    inb('a', 0), out('a', 2, { senderId: 'u1' }),
    inb('b', 0), out('b', 10, { senderId: 'u2' }), out('b', 11, { senderId: 'u2' }),
    inb('c', 0),
  ]
  const r = run(convs, msgs)
  const u1 = r.byAgent.find((x) => x.userId === 'u1')
  const u2 = r.byAgent.find((x) => x.userId === 'u2')
  assert.equal(u1.conversations, 1)
  assert.equal(u1.sent, 1)
  assert.equal(u1.firstResponseMedianSeconds, 120)
  assert.equal(u1.unanswered, 0)
  assert.equal(u2.conversations, 2)
  assert.equal(u2.sent, 2)
  assert.equal(u2.firstResponseMedianSeconds, 600)
  assert.equal(u2.unanswered, 1)
})

test('aguardando resposta: ordena pela espera, limita e calcula a maior', () => {
  const rows = [
    { conversationId: 'x', waitingSince: '2026-12-09T11:00:00.000Z', provider: 'whatsapp_zapi', contactName: 'Ana', leadId: 'l1' },
    { conversationId: 'y', waitingSince: '2026-12-08T12:00:00.000Z', provider: 'instagram', contactName: null, leadId: null },
    { conversationId: 'z', waitingSince: '2026-12-09T13:00:00.000Z', provider: 'instagram', contactName: 'Futuro', leadId: null },
  ]
  const w = rankWaiting(rows, NOW, 2)
  assert.equal(w.total, 3)
  assert.equal(w.items.length, 2)
  assert.equal(w.items[0].conversationId, 'y')
  assert.equal(w.items[0].waitingSeconds, 24 * 3600)
  assert.equal(w.items[0].contactName, 'Sem nome')
  assert.equal(w.longestSeconds, 24 * 3600)
  assert.equal(rankWaiting([], NOW, 8).longestSeconds, null)
})
