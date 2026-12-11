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
