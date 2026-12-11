// Rodar: npm run test:unit
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseMoneyInput, formatMoneyInput, roundToCents } from '../../lib/utils/money.ts'

const ok = (raw) => {
  const r = parseMoneyInput(raw)
  assert.equal(r.ok, true, `esperava aceitar ${JSON.stringify(raw)}: ${r.ok ? '' : r.error}`)
  return r.value
}
const fail = (raw) => assert.equal(parseMoneyInput(raw).ok, false, `esperava recusar ${JSON.stringify(raw)}`)

test('vazio vira nulo', () => {
  assert.equal(ok(''), null)
  assert.equal(ok('   '), null)
  assert.equal(ok(null), null)
  assert.equal(ok(undefined), null)
})

test('padrão brasileiro: vírgula nos centavos, ponto no milhar', () => {
  assert.equal(ok('1.234,56'), 1234.56)
  assert.equal(ok('1234,56'), 1234.56)
  assert.equal(ok('1234,5'), 1234.5)
  assert.equal(ok('0,99'), 0.99)
  assert.equal(ok(',5'), 0.5)
  assert.equal(ok('12.345.678,90'), 12345678.9)
  assert.equal(ok('1.234'), 1234)
  assert.equal(ok('12.345.678'), 12345678)
  assert.equal(ok('1500'), 1500)
  assert.equal(ok('0'), 0)
})

test('formato de sistema com ponto decimal', () => {
  assert.equal(ok('1234.56'), 1234.56)
  assert.equal(ok('0.5'), 0.5)
  assert.equal(ok('19.9'), 19.9)
  assert.equal(ok('1234.50'), 1234.5)
})

test('símbolo de moeda e espaços são ignorados', () => {
  assert.equal(ok('R$ 99,90'), 99.9)
  assert.equal(ok('R$ 1.234,56'), 1234.56)
  assert.equal(ok('US$ 10'), 10)
  assert.equal(ok(' 1 234,56 '), 1234.56)
})

test('número já pronto', () => {
  assert.equal(ok(1234.567), 1234.57)
  assert.equal(ok(0), 0)
})

test('recusa negativo, texto e formatos ambíguos', () => {
  fail('-10')
  fail('(10)')
  fail(-1)
  fail('abc')
  fail('10 reais')
  fail('1,2,3')
  fail('1.23.456')
  fail('12.34,56')
  fail('1,234.56')
  fail('10,999')
  fail('1234.567')
  fail(Number.NaN)
  fail(Number.POSITIVE_INFINITY)
  fail('9999999999999')
})

test('ida e volta: o que a tela mostra é lido de volta igual', () => {
  for (const value of [0, 0.5, 1, 19.9, 99.99, 1234.56, 150000, 12345678.9]) {
    assert.equal(ok(formatMoneyInput(value)), value)
  }
  assert.equal(formatMoneyInput(1234.5), '1.234,50')
  assert.equal(formatMoneyInput(null), '')
  assert.equal(formatMoneyInput(''), '')
})

test('arredondamento em centavos', () => {
  assert.equal(roundToCents(1.005), 1.01)
  assert.equal(roundToCents(0.1 + 0.2), 0.3)
})
