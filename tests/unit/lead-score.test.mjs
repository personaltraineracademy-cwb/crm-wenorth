// Rodar: npm run test:unit
// Pontuação do lead (0 a 100): perfil (até 40) + interesse (até 60), com perda de interesse com o tempo.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeLeadScore, scoreLevel } from '../../lib/leads/score.ts'

const NOW = new Date('2026-12-17T12:00:00Z')
const daysAgo = (n) => new Date(NOW.getTime() - n * 86_400_000).toISOString()
const conv = (days, isPaid = false) => ({ converted_at: daysAgo(days), is_paid: isPaid })

test('lead só com nome e sem cadastros: 0, frio', () => {
  const s = computeLeadScore({ conversions: [] }, NOW)
  assert.equal(s.total, 0)
  assert.equal(s.level, 'frio')
  assert.equal(s.profile, 0)
  assert.equal(s.interest, 0)
})

test('perfil: e-mail, telefone (ou WhatsApp), empresa e cargo valem 10 cada; texto vazio não conta', () => {
  assert.equal(computeLeadScore({ email: 'a@b.com', phone: '11 99999-0000', company: 'X', job_title: 'Dono', conversions: [] }, NOW).profile, 40)
  assert.equal(computeLeadScore({ whatsapp: '11 99999-0000', conversions: [] }, NOW).profile, 10)
  assert.equal(computeLeadScore({ email: '  ', phone: '', company: null, job_title: undefined, conversions: [] }, NOW).profile, 0)
})

test('primeiro cadastro hoje, vindo de anúncio, com e-mail e telefone: 60, morno', () => {
  const s = computeLeadScore({ email: 'a@b.com', phone: '11 99999-0000', conversions: [conv(0, true)] }, NOW)
  assert.equal(s.profile, 20)
  assert.equal(s.interest, 40) // 20 do cadastro + 10 do anúncio + 10 por ser recente
  assert.equal(s.total, 60)
  assert.equal(s.level, 'morno')
})

test('cadastrar de novo soma 10 por vez, no máximo 20', () => {
  const base = { email: 'a@b.com', phone: '1' }
  assert.equal(computeLeadScore({ ...base, conversions: [conv(0, true), conv(3)] }, NOW).total, 70)
  assert.equal(computeLeadScore({ ...base, conversions: [conv(0, true), conv(3), conv(5)] }, NOW).total, 80)
  assert.equal(computeLeadScore({ ...base, conversions: [conv(0, true), conv(3), conv(5), conv(6), conv(6)] }, NOW).total, 80)
  assert.equal(computeLeadScore({ ...base, conversions: [conv(0, true), conv(3), conv(5)] }, NOW).level, 'quente')
})

test('anúncio conta se qualquer cadastro veio de anúncio', () => {
  assert.equal(computeLeadScore({ conversions: [conv(1, false), conv(20, true)] }, NOW).interest, 50) // 20 + 10 repetição + 10 anúncio + 10 recente
  assert.equal(computeLeadScore({ conversions: [conv(1, false)] }, NOW).interest, 30)
})

test('recente = último cadastro nos últimos 7 dias', () => {
  assert.equal(computeLeadScore({ conversions: [conv(7)] }, NOW).interest, 30)
  assert.equal(computeLeadScore({ conversions: [conv(8)] }, NOW).interest, 20)
})

test('interesse cai pela metade a cada 90 dias sem cadastro; o perfil não cai', () => {
  const base = { email: 'a@b.com', phone: '1', company: 'X', job_title: 'Y' }
  assert.equal(computeLeadScore({ ...base, conversions: [conv(89, true)] }, NOW).interest, 30)
  const s90 = computeLeadScore({ ...base, conversions: [conv(90, true)] }, NOW)
  assert.equal(s90.interest, 15)
  assert.equal(s90.profile, 40)
  assert.equal(s90.total, 55)
  assert.equal(s90.decayed, true)
  assert.equal(computeLeadScore({ ...base, conversions: [conv(200, true)] }, NOW).interest, 8) // 30 × 0,25 = 7,5 → 8
})

test('data no futuro (relógio adiantado) conta como recente, sem quebrar', () => {
  const future = new Date(NOW.getTime() + 3_600_000).toISOString()
  const s = computeLeadScore({ conversions: [{ converted_at: future, is_paid: false }] }, NOW)
  assert.equal(s.interest, 30)
  assert.equal(s.decayed, false)
})

test('data inválida é ignorada', () => {
  const s = computeLeadScore({ conversions: [{ converted_at: 'não é data', is_paid: true }] }, NOW)
  assert.equal(s.total, 0)
})

test('nunca passa de 100', () => {
  const s = computeLeadScore(
    { email: 'a@b.com', phone: '1', company: 'X', job_title: 'Y', conversions: [conv(0, true), conv(1), conv(2), conv(3)] },
    NOW
  )
  assert.equal(s.total, 100)
  assert.equal(s.level, 'quente')
})

test('faixas: 0–39 frio, 40–69 morno, 70–100 quente', () => {
  assert.equal(scoreLevel(39), 'frio')
  assert.equal(scoreLevel(40), 'morno')
  assert.equal(scoreLevel(69), 'morno')
  assert.equal(scoreLevel(70), 'quente')
  assert.equal(scoreLevel(100), 'quente')
})

test('a explicação lista só o que somou pontos', () => {
  const s = computeLeadScore({ email: 'a@b.com', conversions: [conv(0, true), conv(2)] }, NOW)
  assert.deepEqual(
    s.items.map((i) => [i.label, i.points]),
    [
      ['E-mail', 10],
      ['Primeiro cadastro', 20],
      ['Cadastrou de novo (1×)', 10],
      ['Veio de anúncio', 10],
      ['Cadastro nos últimos 7 dias', 10],
    ]
  )
})
