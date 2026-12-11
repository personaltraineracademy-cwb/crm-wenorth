/**
 * Telefone para WhatsApp no formato internacional (E.164 sem o "+"): 5511988887777.
 *
 * Regras (sem biblioteca externa):
 * - Começa com "+" ou "00": o DDI veio informado e é respeitado ("+1 415 555 2671" → 14155552671).
 * - 10 ou 11 dígitos com DDD válido (e celular começando com 9): número brasileiro sem DDI →
 *   acrescenta 55. Isso vale também para o DDD 55 ("(55) 99123-4567" → 5555991234567).
 * - 12 ou 13 dígitos começando com 55 e DDD válido: brasileiro já com DDI.
 * - Outros números com 11 a 15 dígitos: considerados já com DDI.
 * Devolve null quando não dá para montar um número válido.
 */

function isValidBrazilDdd(ddd: string) {
  return /^[1-9][1-9]$/.test(ddd)
}

function isBrazilNational(digits: string) {
  if (digits.length !== 10 && digits.length !== 11) return false
  if (!isValidBrazilDdd(digits.slice(0, 2))) return false
  const subscriber = digits.slice(2)
  if (subscriber.length === 9) return subscriber.startsWith('9')
  // 8 dígitos: fixo (2-5) ou celular antigo (6-9)
  return /^[2-9]/.test(subscriber)
}

export function toWhatsAppE164(raw: string | null | undefined): string | null {
  if (!raw) return null
  const trimmed = raw.trim()
  const digits = trimmed.replace(/\D/g, '')
  if (!digits) return null

  const hasExplicitCountry = trimmed.startsWith('+') || (trimmed.startsWith('00') && digits.length > 11)
  if (hasExplicitCountry) {
    const international = trimmed.startsWith('00') ? digits.slice(2) : digits
    return international.length >= 8 && international.length <= 15 && !international.startsWith('0')
      ? international
      : null
  }

  if (isBrazilNational(digits)) return `55${digits}`

  if ((digits.length === 12 || digits.length === 13) && digits.startsWith('55') && isBrazilNational(digits.slice(2))) {
    return digits
  }

  if (digits.length >= 11 && digits.length <= 15 && !digits.startsWith('0')) return digits

  return null
}

/** Últimos dígitos, usados para pré-filtrar leads no banco antes de comparar no código. */
export function phoneSuffix(digits: string, size = 4) {
  return digits.slice(-size)
}
