import { parseMoneyInput } from '@/lib/utils/money'
import { normalizeDay, normalizeEmail, normalizePhone } from '@/components/leads/lead-rules'
import type { CustomFieldDefinition } from '@/types/supabase'

/**
 * Conferência do valor de um campo personalizado conforme o tipo.
 * Usada pela tela (ações do usuário) e pelo webhook de entrada (sem sessão).
 */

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
export function validateFieldValue(field: CustomFieldDefinition, raw: string): { ok: true; value: string } | { ok: false; error: string } {
  const value = raw.trim()
  const label = field.label
  switch (field.field_type) {
    case 'number': {
      const n = Number(value.replace(/\./g, '').replace(',', '.'))
      if (!Number.isFinite(n)) return { ok: false, error: `${label}: informe um número.` }
      return { ok: true, value: String(n) }
    }
    case 'monetary': {
      const r = parseMoneyInput(value)
      if (!r.ok) return { ok: false, error: `${label}: ${r.error}` }
      return { ok: true, value: r.value === null ? '' : r.value.toFixed(2) }
    }
    case 'date': {
      const r = normalizeDay(value, label)
      return r.ok ? { ok: true, value: r.value ?? '' } : r
    }
    case 'datetime': {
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
      if (options.length > 0 && !options.includes(value)) return { ok: false, error: `${label}: escolha uma das opções.` }
      return { ok: true, value }
    }
    case 'checkbox': {
      const v = value.toLowerCase()
      if (['true', 'sim', '1', 'on'].includes(v)) return { ok: true, value: 'true' }
      if (['false', 'não', 'nao', '0', 'off'].includes(v)) return { ok: true, value: 'false' }
      return { ok: false, error: `${label}: escolha Sim ou Não.` }
    }
    default:
      if (value.length > 10_000) return { ok: false, error: `${label}: texto longo demais.` }
      return { ok: true, value }
  }
}
