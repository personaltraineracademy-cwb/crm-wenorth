// Rodar: npm run test:unit
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { foldAccents, searchPattern } from '../../lib/utils/search.ts'

test('a busca ignora acento e maiúsculas', () => {
  assert.equal(foldAccents('João Conceição'), 'joao conceicao')
  assert.equal(foldAccents('AÇÃO & Cia'), 'acao & cia')
  assert.equal(foldAccents('Ñandú Über Straße'), 'nandu uber strasse')
})

test('o termo vira um padrão literal: % _ e * não são curinga', () => {
  assert.equal(searchPattern('José'), '%jose%')
  assert.equal(searchPattern('100%'), '%100\\%%')
  assert.equal(searchPattern('a_b'), '%a\\_b%')
  assert.equal(searchPattern('a*b'), '%a_b%')
})

test('telefone escrito de qualquer jeito vira só dígitos, sem o 55', async () => {
  const { searchPatterns } = await import('../../lib/utils/search.ts')
  assert.equal(searchPattern('98765-0003'), '%987650003%')
  assert.equal(searchPattern('(11) 98765-0003'), '%11987650003%')
  assert.equal(searchPattern('+55 11 98765-0003'), '%11987650003%')
  assert.equal(searchPattern('Ana 98765'), '%ana 98765%')
  assert.equal(searchPattern('3.0'), '%3.0%')
  // celular com e sem o 9º dígito
  assert.deepEqual(searchPatterns('98765-0009'), ['%987650009%', '%87650009%'])
  assert.deepEqual(searchPatterns('(11) 98765-0009'), ['%11987650009%', '%1187650009%'])
  assert.deepEqual(searchPatterns('11 8765-0009'), ['%1187650009%', '%11987650009%'])
  assert.deepEqual(searchPatterns('José'), ['%jose%'])
})
