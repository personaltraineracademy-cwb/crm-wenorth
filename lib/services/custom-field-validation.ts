import { parseMoneyInput } from '@/lib/utils/money'
import { parseNumberField } from '@/lib/utils/number-input'
import { normalizeDay, normalizeEmail, normalizePhone } from '@/components/leads/lead-rules'
import type { CustomFieldDefinition } from '@/types/supabase'

/**
 * Conferência do valor de um campo personalizado conforme o tipo.
 * Usada pela tela (ações do usuário) e pelo webhook de entrada (sem sessão).
 */

const foldText = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()

/** A opção igual ao texto, sem diferenciar maiúsculas nem acentos. */
function matchOption(options: string[], value: string): string | null {
  if (options.includes(value)) return value
  const key = foldText(value)
  return options.find((option) => foldText(option) === key) ?? null
}

export function optionList(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.filter((v): v is string => typeof v === 'string')
  if (typeof raw === 'string') {
    try {
      const parsed: unknown = JSON.parse(raw)
      return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : []
    } catch {
      return []
    }
  }
  return []
}

/** Confere o valor digitado conforme o tipo do campo. Devolve o texto a gravar. */
const BR_DATE = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?:[\sT,]+(\d{1,2})[:h](\d{2})(?::\d{2})?)?$/i
const ISO_LOCAL = /^(\d{4}-\d{2}-\d{2})[\sT](\d{2}):(\d{2})(?::\d{2})?$/

/**
 * Data no formato brasileiro ("25/12/2026", "25-12-2026 14:30") para o formato
 * que o CRM guarda ("2026-12-25" e "2026-12-25T14:30"). Null se não for esse formato.
 */
function brazilianDate(value: string): { day: string; time: string | null } | null {
  const m = BR_DATE.exec(value)
  if (!m) return null
  const day = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
  const time = m[4] !== undefined && m[5] !== undefined ? `${m[4].padStart(2, '0')}:${m[5]}` : null
  if (time && (Number(m[4]) > 23 || Number(m[5]) > 59)) return null
  return { day, time }
}

export function validateFieldValue(field: CustomFieldDefinition, raw: string): { ok: true; value: string } | { ok: false; error: string } {
  const value = raw.trim()
  const label = field.label
  switch (field.field_type) {
    case 'number': {
      const r = parseNumberField(value)
      if (!r.ok) return { ok: false, error: `${label}: informe um número.` }
      return { ok: true, value: r.value === null ? '' : String(r.value) }
    }
    case 'monetary': {
      const r = parseMoneyInput(value)
      if (!r.ok) return { ok: false, error: `${label}: ${r.error}` }
      return { ok: true, value: r.value === null ? '' : r.value.toFixed(2) }
    }
    case 'date': {
      const br = brazilianDate(value)
      const r = normalizeDay(br ? br.day : value, label)
      return r.ok ? { ok: true, value: r.value ?? '' } : r
    }
    case 'datetime': {
      // dd/mm/aaaa vem antes: o JavaScript leria "05/06/2026" como 6 de maio.
      const br = brazilianDate(value)
      if (br) {
        const day = normalizeDay(br.day, label)
        if (!day.ok || !day.value) return { ok: false, error: `${label}: data e hora inválidas.` }
        return { ok: true, value: `${day.value}T${br.time ?? '00:00'}` }
      }
      const local = ISO_LOCAL.exec(value)
      if (local) {
        const day = normalizeDay(local[1], label)
        if (!day.ok || Number(local[2]) > 23 || Number(local[3]) > 59) return { ok: false, error: `${label}: data e hora inválidas.` }
        return { ok: true, value: `${local[1]}T${local[2]}:${local[3]}` }
      }
      if (Number.isNaN(new Date(value).getTime())) return { ok: false, error: `${label}: data e hora inválidas.` }
      return { ok: true, value }
    }
    case 'email': {
      const r = normalizeEmail(value)
      return r.ok ? { ok: true, value: r.value ?? '' } : { ok: false, error: `${label}: e-mail inválido.` }
    }
    case 'phone': {
      const r = normalizePhone(value, label)
      return r.ok ? { ok: true, value: r.value ?? '' } : r
    }
    case 'url': {
      const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `https://${value}`
      try {
        const url = new URL(withScheme)
        if (!url.hostname.includes('.')) throw new Error('host')
      } catch {
        return { ok: false, error: `${label}: endereço inválido.` }
      }
      return { ok: true, value }
    }
    case 'select': {
      const options = optionList(field.options)
      if (options.length === 0) return { ok: true, value }
      // "estética" e "Estetica" valem "Estética": grava a grafia da opção.
      const match = matchOption(options, value)
      if (!match) return { ok: false, error: `${label}: escolha uma das opções (${options.join(', ')}).` }
      return { ok: true, value: match }
    }
    case 'multi_select': {
      const options = optionList(field.options)
      const parts = value.split(/[,;\n]/).map((part) => part.trim()).filter(Boolean)
      if (options.length === 0) return { ok: true, value: parts.join(', ') }
      const chosen: string[] = []
      for (const part of parts) {
        const match = matchOption(options, part)
        if (!match) return { ok: false, error: `${label}: "${part}" não é uma das opções (${options.join(', ')}).` }
        if (!chosen.includes(match)) chosen.push(match)
      }
      return { ok: true, value: chosen.join(', ') }
    }
    case 'checkbox': {
      const v = value.toLowerCase()
      if (['true', 'sim', '1', 'on', 'yes', 's', 'x', 'marcado'].includes(v)) return { ok: true, value: 'true' }
      if (['false', 'não', 'nao', '0', 'off', 'no', 'n', 'desmarcado'].includes(v)) return { ok: true, value: 'false' }
      return { ok: false, error: `${label}: escolha Sim ou Não.` }
    }
    default:
      if (value.length > 10_000) return { ok: false, error: `${label}: texto longo demais.` }
      return { ok: true, value }
  }
}
