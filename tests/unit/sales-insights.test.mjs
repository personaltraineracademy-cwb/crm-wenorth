// Rodar: npm run test:unit
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildSalesInsights, campaignPerformance } from '../../lib/services/sales-insights.ts'

const NOW = new Date('2026-12-09T12:00:00.000Z')
const range = { gte: '2026-12-01T03:00:00.000Z', lt: '2026-12-10T03:00:00.000Z' }
const day = (d, h = 12) => `2026-12-${String(d).padStart(2, '0')}T${String(h).padStart(2, '0')}:00:00.000Z`

const pipelines = [{ id: 'p1', name: 'Funil Principal' }]
const stages = [
  { id: 's1', pipelineId: 'p1', name: 'Novo', orderIndex: 0, statusKind: 'open' },
  { id: 's2', pipelineId: 'p1', name: 'Proposta', orderIndex: 1, statusKind: 'open' },
  { id: 's3', pipelineId: 'p1', name: 'Ganho', orderIndex: 2, statusKind: 'won' },
  { id: 's4', pipelineId: 'p1', name: 'Perdido', orderIndex: 3, statusKind: 'lost' },
]
const users = [{ id: 'u1', name: 'Ana' }, { id: 'u2', name: 'Beto' }]
const deal = (id, extra = {}) => ({
  id, title: `Negócio ${id}`, value: 1000, status: 'open', pipelineId: 'p1', stageId: 's1', ownerId: 'u1',
  lostReason: null, utmSource: null, utmCampaign: null, acquisitionChannel: null,
  createdAt: day(2), closedAt: null, stageEnteredAt: day(2), ...extra,
})
const move = (dealId, from, to, d) => ({ dealId, oldValue: from, newValue: to, createdAt: day(d) })
const run = (deals, history = [], extra = {}) => buildSalesInsights({
  deals, history, stages, pipelines, users, dealActivities: [], activities: [], range, now: NOW, ...extra,
})

test('sem negócio algum: zeros e nulos, sem dividir por zero', () => {
  const r = run([])
  assert.equal(r.winRate.rate, null)
  assert.equal(r.avgCycleDays, null)
  assert.equal(r.velocity.perDay, null)
  assert.equal(r.stalled.count, 0)
  assert.deepEqual(r.lostReasons, [])
  assert.deepEqual(r.byChannel, [])
  assert.equal(r.funnels.length, 1)
  assert.equal(r.funnels[0].total, 0)
  assert.equal(r.funnels[0].stages[0].reachedPct, null)
})

test('funil: o negócio conta em cada etapa pela qual passou, com queda entre etapas', () => {
  const deals = [
    deal('a', { stageId: 's2' }),
    deal('b', { stageId: 's3', status: 'won', closedAt: day(6) }),
    deal('c'), // sem histórico: só a etapa atual
    deal('d', { createdAt: '2026-11-01T12:00:00.000Z' }), // criado antes do período: fora
  ]
  const history = [move('a', 'Novo', 'Proposta', 3), move('b', 'Novo', 'Proposta', 3), move('b', 'Proposta', 'Ganho', 6)]
  const f = run(deals, history).funnels[0]
  assert.equal(f.total, 3)
  const [novo, proposta, ganho] = f.stages
  assert.equal(novo.reached, 3)
  assert.equal(novo.reachedPct, 1)
  assert.equal(novo.dropOffPct, null)
  assert.equal(proposta.reached, 2)
  assert.ok(Math.abs(proposta.dropOffPct - 1 / 3) < 1e-9)
  assert.equal(ganho.reached, 1)
  assert.equal(ganho.dropOffPct, 0.5)
  assert.equal(f.lost, 0)
})

test('funil: etapa de perda fica fora das barras e entra em "perdidos"; queda nunca fica negativa', () => {
  const deals = [deal('a', { stageId: 's4', status: 'lost', closedAt: day(5), lostReason: 'Preço' }), deal('b', { stageId: 's3', status: 'won', closedAt: day(5) })]
  const f = run(deals, [move('a', 'Novo', 'Perdido', 5)]).funnels[0]
  assert.equal(f.lost, 1)
  assert.ok(!f.stages.some((s) => s.statusKind === 'lost'))
  assert.ok(f.stages.every((s) => s.dropOffPct === null || s.dropOffPct >= 0))
})

test('tempo médio por etapa usa o histórico; etapa atual vai até agora', () => {
  const deals = [deal('a', { stageId: 's2', createdAt: day(2, 12), stageEnteredAt: day(4, 12) })]
  const history = [move('a', 'Novo', 'Proposta', 4)]
  const f = run(deals, history).funnels[0]
  assert.equal(f.stages[0].avgDays, 2) // Novo: dia 2 -> 4
  assert.equal(f.stages[1].avgDays, 5) // Proposta: dia 4 -> agora (dia 9 às 12h)
})

test('tempo por etapa sem histórico parte da entrada na etapa; sem dados vira nulo', () => {
  const f = run([deal('a', { stageId: 's2', stageEnteredAt: day(7, 12) })]).funnels[0]
  assert.equal(f.stages[1].avgDays, 2)
  assert.equal(f.stages[0].avgDays, null)
})

test('taxa de vitória, ciclo e velocidade', () => {
  const deals = [
    deal('w1', { status: 'won', stageId: 's3', createdAt: day(1, 12), closedAt: day(5, 12), value: 3000 }),
    deal('w2', { status: 'won', stageId: 's3', createdAt: day(3, 12), closedAt: day(5, 12), value: 1000 }),
    deal('l1', { status: 'lost', stageId: 's4', createdAt: day(1, 12), closedAt: day(6, 12), lostReason: 'Preço' }),
    deal('l2', { status: 'lost', stageId: 's4', createdAt: day(1, 12), closedAt: day(6, 12), lostReason: ' preço ' }),
    deal('o1'), deal('o2'),
    deal('wOld', { status: 'won', stageId: 's3', createdAt: '2026-10-01T12:00:00.000Z', closedAt: '2026-10-05T12:00:00.000Z' }),
  ]
  const r = run(deals)
  assert.equal(r.winRate.won, 2)
  assert.equal(r.winRate.lost, 2)
  assert.equal(r.winRate.rate, 0.5)
  assert.equal(r.avgCycleDays, 3) // (4 + 2) / 2
  assert.equal(r.avgTicket, 2000)
  assert.equal(r.openDeals, 2)
  // 2 abertos x 2000 x 0,5 / 3 dias
  assert.ok(Math.abs(r.velocity.perDay - (2 * 2000 * 0.5) / 3) < 1e-9)
  assert.equal(r.lostReasons[0].count, 2) // "Preço" e " preço " agrupam
  assert.equal(r.lostReasons[0].pct, 1)
})

test('velocidade é nula sem vendas, sem fechados ou ciclo zero', () => {
  assert.equal(run([deal('o')]).velocity.perDay, null)
  const mesmoInstante = deal('w', { status: 'won', stageId: 's3', createdAt: day(5), closedAt: day(5) })
  assert.equal(run([mesmoInstante, deal('o')]).velocity.perDay, null)
})

test('negócios parados: abertos há mais de 14 dias na etapa', () => {
  const deals = [
    deal('p1', { stageEnteredAt: '2026-11-10T12:00:00.000Z', ownerId: 'u2', createdAt: '2026-11-01T12:00:00.000Z' }),
    deal('p2', { stageEnteredAt: '2026-11-30T12:00:00.000Z', createdAt: '2026-11-01T12:00:00.000Z' }),
    deal('p3', { stageEnteredAt: '2026-11-20T12:00:00.000Z', status: 'won', stageId: 's3', createdAt: '2026-11-01T12:00:00.000Z' }),
  ]
  const r = run(deals)
  assert.equal(r.stalled.count, 1) // 10/11 há 29 dias; 30/11 há 9 dias; ganho não conta
  assert.equal(r.stalled.items[0].id, 'p1')
  assert.equal(r.stalled.items[0].days, 29)
  assert.equal(r.stalled.items[0].ownerName, 'Beto')
  assert.equal(r.stalled.items[0].stageName, 'Novo')
})

test('origem: criados no período, ganhos e faturamento fechados no período; ajudante por campanha', () => {
  const deals = [
    deal('a', { utmCampaign: 'black', utmSource: 'meta' }),
    deal('b', { utmCampaign: 'black', utmSource: 'meta', status: 'won', stageId: 's3', closedAt: day(5), value: 500 }),
    deal('c', { acquisitionChannel: 'WhatsApp' }),
    deal('d', { status: 'won', stageId: 's3', closedAt: day(5), createdAt: '2026-10-01T12:00:00.000Z', utmCampaign: 'velha', value: 700 }),
    deal('e'),
  ]
  const r = run(deals)
  const meta = r.byChannel.find((x) => x.label === 'meta')
  assert.equal(meta.created, 2)
  assert.equal(meta.won, 1)
  assert.equal(meta.revenue, 500)
  assert.ok(r.byChannel.find((x) => x.label === 'WhatsApp'))
  assert.ok(r.byChannel.find((x) => x.label === 'Não informado'))
  const camps = campaignPerformance(deals, range)
  assert.deepEqual(camps.find((c) => c.campaign === 'black'), { campaign: 'black', created: 2, won: 1, revenue: 500 })
  assert.deepEqual(camps.find((c) => c.campaign === 'velha'), { campaign: 'velha', created: 0, won: 1, revenue: 700 })
  assert.equal(camps.some((c) => c.campaign === ''), false)
})

test('atividades por vendedor no período', () => {
  const r = run([], [], {
    dealActivities: [
      { completedBy: 'u1', completedAt: day(3) },
      { completedBy: 'u1', completedAt: day(4) },
      { completedBy: 'u2', completedAt: '2026-11-01T12:00:00.000Z' }, // fora
      { completedBy: null, completedAt: day(4) },
    ],
    activities: [{ authorId: 'u1', occurredAt: day(3) }, { authorId: 'u2', occurredAt: day(3) }],
  })
  const ana = r.activityBySeller.find((s) => s.userId === 'u1')
  assert.equal(ana.tasksDone, 2)
  assert.equal(ana.contacts, 1)
  assert.equal(ana.total, 3)
  assert.equal(r.activityBySeller[0].userId, 'u1')
  assert.equal(r.activityBySeller.find((s) => s.userId === 'u2').total, 1)
})
