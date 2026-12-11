// Rodar: npm run test:unit
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  addDays, addMonths, createFormatters, dayRangeToUtc, diffInDays, endOfMonth, endOfWeek,
  fromDateTimeLocalValue, isDayKey, normalizeLocale, startOfMonth, startOfWeek, toDateTimeLocalValue,
  toDayKey, todayKey, weekdayOf, zonedTimeToUtc,
} from '../../lib/utils/locale.ts'

const SP = 'America/Sao_Paulo'
const NY = 'America/New_York'
const nbsp = (s) => s.replace(/[  ]/g, ' ')

test('fuso e moeda inválidos caem no padrão do Brasil', () => {
  assert.deepEqual(normalizeLocale(null), { timezone: SP, currency: 'BRL' })
  assert.deepEqual(normalizeLocale({ timezone: 'Marte/Olimpo', currency: 'real' }), { timezone: SP, currency: 'BRL' })
  assert.deepEqual(normalizeLocale({ timezone: NY, currency: 'USD' }), { timezone: NY, currency: 'USD' })
})

test('o dia de um instante depende do fuso (22h em SP já é o dia seguinte em UTC)', () => {
  const instant = '2026-12-09T01:30:00Z' // 22:30 de 08/12 em São Paulo
  assert.equal(toDayKey(instant, SP), '2026-12-08')
  assert.equal(toDayKey(instant, 'UTC'), '2026-12-09')
  assert.equal(todayKey(SP, new Date(instant)), '2026-12-08')
})

test('um dia puro nunca é deslocado', () => {
  assert.equal(isDayKey('2026-12-08'), true)
  assert.equal(isDayKey('2026-12-08T00:00:00Z'), false)
  assert.equal(isDayKey('2026-13-45'), false) // mês e dia que não existem
  assert.equal(isDayKey('2026-02-30'), false)
  assert.equal(isDayKey('2028-02-29'), true) // ano bissexto
  assert.equal(isDayKey('2026-02-29'), false)
  assert.equal(toDayKey('2026-12-08', SP), '2026-12-08')
  const fmt = createFormatters({ timezone: SP, currency: 'BRL' })
  assert.equal(fmt.date('2026-12-08'), '08/12/2026')
  assert.equal(fmt.date('2026-01-01'), '01/01/2026')
})

test('hora de parede → instante, com e sem horário de verão', () => {
  assert.equal(zonedTimeToUtc('2026-12-08', '09:30', SP).toISOString(), '2026-12-08T12:30:00.000Z')
  assert.equal(zonedTimeToUtc('2026-01-15', '09:00', NY).toISOString(), '2026-01-15T14:00:00.000Z') // EST
  assert.equal(zonedTimeToUtc('2026-07-15', '09:00', NY).toISOString(), '2026-07-15T13:00:00.000Z') // EDT
  assert.equal(zonedTimeToUtc('2026-12-08', '00:00', 'UTC').toISOString(), '2026-12-08T00:00:00.000Z')
})

test('intervalo de dias vira intervalo de instantes no fuso', () => {
  assert.deepEqual(dayRangeToUtc('2026-12-01', '2026-12-31', SP), {
    gte: '2026-12-01T03:00:00.000Z',
    lt: '2027-01-01T03:00:00.000Z',
  })
})

test('campo datetime-local: ida e volta no fuso do workspace', () => {
  const iso = '2026-12-08T12:30:00.000Z'
  assert.equal(toDateTimeLocalValue(iso, SP), '2026-12-08T09:30')
  assert.equal(fromDateTimeLocalValue('2026-12-08T09:30', SP), iso)
  assert.equal(fromDateTimeLocalValue('lixo', SP), null)
})

test('contas de calendário', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01')
  assert.equal(addDays('2026-03-01', -1), '2026-02-28')
  assert.equal(addMonths('2026-01-31', 1), '2026-02-28')
  assert.equal(addMonths('2026-12-15', 1), '2027-01-15')
  assert.equal(addMonths('2026-03-31', -1), '2026-02-28')
  assert.equal(diffInDays('2026-12-08', '2026-12-10'), 2)
  assert.equal(diffInDays('2026-12-10', '2026-12-08'), -2)
  assert.equal(weekdayOf('2026-12-08'), 2) // terça
  assert.equal(startOfWeek('2026-12-08'), '2026-12-06') // domingo
  assert.equal(endOfWeek('2026-12-08'), '2026-12-12')
  assert.equal(startOfWeek('2026-12-08', 1), '2026-12-07') // segunda
  assert.equal(startOfMonth('2026-12-08'), '2026-12-01')
  assert.equal(endOfMonth('2026-02-10'), '2026-02-28')
  assert.equal(endOfMonth('2028-02-10'), '2028-02-29')
})

test('formatação no fuso e na moeda do workspace', () => {
  const br = createFormatters({ timezone: SP, currency: 'BRL' })
  const instant = '2026-12-09T01:30:00Z'
  assert.equal(br.date(instant), '08/12/2026')
  assert.equal(br.time(instant), '22:30')
  assert.equal(br.dateTime(instant), '08/12/2026 22:30')
  assert.equal(nbsp(br.currencyValue(1234.5)), 'R$ 1.234,50')
  assert.equal(nbsp(br.currencyValue(1500)), 'R$ 1.500')
  assert.equal(nbsp(br.currencyValue(1500, { cents: 'always' })), 'R$ 1.500,00')
  assert.equal(nbsp(br.currencyValue('99.9')), 'R$ 99,90')
  assert.equal(br.currencyValue(null), '—')
  assert.equal(br.date(null), '—')
  assert.equal(br.date('data ruim'), '—')
  assert.equal(br.percent(0.256), '25,6%')
  assert.equal(br.number(1234567), '1.234.567')

  const us = createFormatters({ timezone: NY, currency: 'USD' })
  assert.equal(us.date(instant), '08/12/2026')
  assert.equal(us.time(instant), '20:30')
  assert.equal(nbsp(us.currencyValue(1234.5)), 'US$ 1.234,50')
})

test('hoje, atrasado e relativo usam o fuso do workspace', () => {
  const br = createFormatters({ timezone: SP, currency: 'BRL' })
  const now = new Date('2026-12-09T01:30:00Z') // ainda é 08/12 em SP
  assert.equal(br.today(now), '2026-12-08')
  assert.equal(br.isToday('2026-12-08', now), true)
  assert.equal(br.isToday('2026-12-08T23:00:00Z', now), true)
  assert.equal(br.isPastDay('2026-12-08', now), false)
  assert.equal(br.isPastDay('2026-12-07', now), true)
  assert.equal(br.relative('2026-12-09', now), 'amanhã')
  assert.equal(br.relative('2026-12-05', now), 'há 3 dias')
  assert.equal(br.relative('2026-12-09T00:30:00Z', now), 'há 1 hora')
})
