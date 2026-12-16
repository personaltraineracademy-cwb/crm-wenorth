// Campo personalizado "Número": o valor digitado não pode mudar de grandeza.
// Antes, "12.5" (o que a caixa de número do navegador entrega) virava 125.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { numberFieldToText, parseNumberField } from '../../lib/utils/number-input.ts'

const ok = (raw, expected) => assert.deepEqual(parseNumberField(raw), { ok: true, value: expected }, `"${raw}"`)

test('formato do navegador/sistema: ponto é decimal', () => {
  ok('12.5', 12.5)
  ok('3.14', 3.14)
  ok('1234.567', 1234.567)
  ok('-7.25', -7.25)
  ok('42', 42)
  ok('0', 0)
})

test('formato brasileiro digitado ou vindo de formulário', () => {
  ok('12,5', 12.5)
  ok('1.234,56', 1234.56)
  ok('1.234.567', 1234567)
  ok(' 2 500,75 ', 2500.75)
  ok('-0,5', -0.5)
})

test('formato americano com milhar', () => {
  ok('1,234,567', 1234567)
  ok('1,234.5', 1234.5)
})

test('vazio continua vazio', () => {
  assert.deepEqual(parseNumberField(''), { ok: true, value: null })
  assert.deepEqual(parseNumberField('   '), { ok: true, value: null })
})

test('texto que não é número é recusado', () => {
  for (const raw of ['abc', '12a', '1,2,3,4', '--1', '1.2.3,4,5', 'NaN', 'Infinity', '1e5']) {
    assert.equal(parseNumberField(raw).ok, false, `"${raw}" deveria ser recusado`)
  }
})

test('texto livre (formulário de site): ponto com 3 dígitos é milhar', () => {
  ok('1.500', 1500)
  ok('10.000', 10000)
  ok('-2.750', -2750)
  ok('1.5', 1.5)
  ok('1.50', 1.5)
})

test('caixa de número do navegador: ponto é sempre decimal', () => {
  const browser = (raw, expected) => assert.deepEqual(parseNumberField(raw, 'browser'), { ok: true, value: expected }, `"${raw}"`)
  browser('1.500', 1.5)
  browser('1.125', 1.125)
  browser('12.5', 12.5)
  browser('-3', -3)
  assert.equal(parseNumberField('1,2,3', 'browser').ok, false)
})

test('valor que a tela envia ao servidor é lido igual', () => {
  for (const n of [1.125, 1500, 12.5, -0.5, 1234.567, 0]) {
    assert.deepEqual(parseNumberField(numberFieldToText(n)), { ok: true, value: n }, String(n))
  }
})
