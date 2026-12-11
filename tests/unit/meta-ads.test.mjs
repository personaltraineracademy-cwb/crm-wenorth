// Rodar: npm run test:unit
// Meta Ads: leitura dos números da Meta, cifragem do token, erros e totais do painel.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import {
  parseInsightRow,
  encryptToken,
  decryptToken,
  tokenHint,
  describeMetaError,
  summarizeMeta,
  campaignKeyForUtm,
  deltaPercent,
  looksLikeMetaToken,
} from '../../lib/meta-ads/core.ts'

const KEY = crypto.randomBytes(32).toString('base64')

test('linha de insights vira números (leads pelo tipo agrupado, sem contar em dobro)', () => {
  const row = parseInsightRow({
    campaign_id: '120',
    campaign_name: 'Captação Dezembro',
    objective: 'OUTCOME_LEADS',
    date_start: '2026-12-01',
    date_stop: '2026-12-01',
    spend: '152.37',
    impressions: '10400',
    reach: '8000',
    clicks: '320',
    inline_link_clicks: '250',
    actions: [
      { action_type: 'lead', value: '12' },
      { action_type: 'onsite_conversion.lead_grouped', value: '9' },
      { action_type: 'offsite_conversion.fb_pixel_lead', value: '3' },
      { action_type: 'onsite_conversion.messaging_conversation_started_7d', value: '7' },
      { action_type: 'omni_purchase', value: '2' },
    ],
    action_values: [{ action_type: 'omni_purchase', value: '899.90' }],
  })
  assert.deepEqual(row, {
    campaignId: '120',
    campaignName: 'Captação Dezembro',
    objective: 'OUTCOME_LEADS',
    day: '2026-12-01',
    spend: 152.37,
    impressions: 10400,
    reach: 8000,
    clicks: 320,
    linkClicks: 250,
    leads: 12,
    conversations: 7,
    purchases: 2,
    purchaseValue: 899.9,
  })
})

test('sem o tipo "lead", soma os específicos; campos ausentes viram zero', () => {
  const row = parseInsightRow({
    campaign_id: '7',
    campaign_name: 'X',
    date_start: '2026-12-02',
    actions: [
      { action_type: 'onsite_conversion.lead_grouped', value: '4' },
      { action_type: 'offsite_conversion.fb_pixel_lead', value: '1' },
      { action_type: 'offsite_conversion.fb_pixel_purchase', value: '1' },
    ],
    action_values: [{ action_type: 'offsite_conversion.fb_pixel_purchase', value: '50' }],
  })
  assert.equal(row.leads, 5)
  assert.equal(row.purchases, 1)
  assert.equal(row.purchaseValue, 50)
  assert.equal(row.spend, 0)
  assert.equal(row.impressions, 0)
  assert.equal(row.objective, null)
})

test('linha sem campanha ou sem dia é descartada', () => {
  assert.equal(parseInsightRow({ campaign_name: 'x', date_start: '2026-12-01' }), null)
  assert.equal(parseInsightRow({ campaign_id: '1', campaign_name: 'x' }), null)
  assert.equal(parseInsightRow(null), null)
})

test('token cifrado volta igual e muda a cada cifragem', () => {
  const token = 'EAAG' + 'x'.repeat(180)
  const a = encryptToken(token, KEY)
  const b = encryptToken(token, KEY)
  assert.notEqual(a, b)
  assert.ok(!a.includes(token))
  assert.equal(decryptToken(a, KEY), token)
})

test('token adulterado ou chave errada falham', () => {
  const sealed = encryptToken('EAAGabc123', KEY)
  const parts = sealed.split('.')
  parts[2] = Buffer.from('outra coisa').toString('base64')
  assert.throws(() => decryptToken(parts.join('.'), KEY))
  assert.throws(() => decryptToken(sealed, crypto.randomBytes(32).toString('base64')))
  assert.throws(() => encryptToken('x', Buffer.from('curta').toString('base64')))
})

test('dica do token mostra só o fim', () => {
  assert.equal(tokenHint('EAAGabcdefgh1234'), '…1234')
  assert.equal(tokenHint('abc'), '…')
})

test('formato do token: aceita EAA… longo, recusa lixo', () => {
  assert.equal(looksLikeMetaToken('EAAG' + 'a1'.repeat(40)), true)
  assert.equal(looksLikeMetaToken('  EAAG' + 'a1'.repeat(40) + '\n'), true)
  assert.equal(looksLikeMetaToken('minha senha'), false)
  assert.equal(looksLikeMetaToken('EAA'), false)
  assert.equal(looksLikeMetaToken('EAAG' + 'a'.repeat(30) + ' b'), false)
})

test('erros da Meta viram mensagens claras', () => {
  assert.equal(describeMetaError({ error: { code: 190, error_subcode: 463 } }).kind, 'token')
  assert.equal(describeMetaError({ error: { code: 190 } }).kind, 'token')
  assert.equal(describeMetaError({ error: { code: 10 } }).kind, 'permission')
  assert.equal(describeMetaError({ error: { code: 200 } }).kind, 'permission')
  assert.equal(describeMetaError({ error: { code: 4 } }).kind, 'rate_limit')
  assert.equal(describeMetaError({ error: { code: 17 } }).kind, 'rate_limit')
  assert.equal(describeMetaError({ error: { code: 80000 } }).kind, 'rate_limit')
  assert.equal(describeMetaError({}).kind, 'other')
  const msg = describeMetaError({ error: { code: 190, message: 'Error validating access token: EAAGsegredo' } }).message
  assert.ok(!msg.includes('EAAG'), 'a mensagem nunca repete o token')
})

test('totais e indicadores derivados, sem divisão por zero', () => {
  const s = summarizeMeta([
    { spend: 100, impressions: 10000, clicks: 200, linkClicks: 150, leads: 10, conversations: 5, purchases: 1, purchaseValue: 300, reach: 1 },
    { spend: 50, impressions: 5000, clicks: 100, linkClicks: 50, leads: 0, conversations: 0, purchases: 0, purchaseValue: 0, reach: 1 },
  ])
  assert.equal(s.spend, 150)
  assert.equal(s.impressions, 15000)
  assert.equal(s.linkClicks, 200)
  assert.equal(s.ctr, 1.33) // cliques no link ÷ impressões, em % (200 ÷ 15000)
  assert.equal(s.cpc, 0.75)
  assert.equal(s.cpm, 10)
  assert.equal(s.costPerLead, 15)
  assert.equal(s.costPerConversation, 30)
  assert.equal(s.metaRoas, 2)
  const z = summarizeMeta([])
  assert.equal(z.spend, 0)
  assert.equal(z.ctr, null)
  assert.equal(z.cpc, null)
  assert.equal(z.costPerLead, null)
  assert.equal(z.metaRoas, null)
})

test('UTM da campanha casa pelo código ou pelo nome (sem diferença de maiúsculas e espaços)', () => {
  const campaigns = [
    { campaignId: '120', campaignName: 'Captação Dezembro' },
    { campaignId: '121', campaignName: 'Remarketing' },
  ]
  assert.equal(campaignKeyForUtm('120', campaigns), '120')
  assert.equal(campaignKeyForUtm('  captação dezembro ', campaigns), '120')
  assert.equal(campaignKeyForUtm('REMARKETING', campaigns), '121')
  assert.equal(campaignKeyForUtm('outra', campaigns), null)
  assert.equal(campaignKeyForUtm(null, campaigns), null)
  assert.equal(campaignKeyForUtm('', campaigns), null)
})

test('variação em relação ao período anterior', () => {
  assert.equal(deltaPercent(150, 100), 50)
  assert.equal(deltaPercent(50, 100), -50)
  assert.equal(deltaPercent(10, 0), null)
  assert.equal(deltaPercent(null, 10), null)
})
