/**
 * Leitura e exibição de valores em dinheiro digitados pelo usuário.
 *
 * O usuário digita no padrão brasileiro: vírgula para centavos, ponto para
 * milhar ("1.234,56"). Também aceitamos o formato de sistema ("1234.56"),
 * comum quando o valor é colado de uma planilha.
 */

// Mesmo teto do banco: deals.value e leads.estimated_value são numeric(12,2).
export const MAX_MONEY_VALUE = 9_999_999_999.99

export type MoneyParseResult =
  | { ok: true; value: number | null }
  | { ok: false; error: string }

export function roundToCents(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100
}

/**
 * Converte o texto digitado em número.
 *  - vazio            → { ok: true, value: null }
 *  - "1.234,56"       → 1234.56
 *  - "1234,5"         → 1234.5
 *  - "1.234" / "12.345.678" → milhar (1234 / 12345678)
 *  - "1234.56" / "0.5"      → decimal com ponto
 *  - "R$ 99,90"       → 99.9
 *  - negativo, texto, mais de 2 casas → erro
 */
export function parseMoneyInput(raw: string | number | null | undefined): MoneyParseResult {
  if (raw === null || raw === undefined) return { ok: true, value: null }

  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return { ok: false, error: 'Valor inválido.' }
    if (raw < 0) return { ok: false, error: 'O valor não pode ser negativo.' }
    if (raw > MAX_MONEY_VALUE) return { ok: false, error: 'Valor alto demais.' }
    return { ok: true, value: roundToCents(raw) }
  }

  // Tira espaços (inclusive os não separáveis) e o símbolo da moeda.
  let text = raw.replace(/[\s  ]/g, '')
  if (text === '') return { ok: true, value: null }

  if (text.startsWith('-') || text.startsWith('−') || /^\(.*\)$/.test(text)) {
    return { ok: false, error: 'O valor não pode ser negativo.' }
  }

  text = text.replace(/^(R\$|US\$|\$|€|£|[A-Za-z]{1,3}\$?)/, '')
  if (text === '') return { ok: false, error: 'Valor inválido.' }
  if (!/^[\d.,]+$/.test(text)) return { ok: false, error: 'Use apenas números, ponto e vírgula.' }

  const commas = (text.match(/,/g) ?? []).length
  const dots = (text.match(/\./g) ?? []).length

  let integerPart: string
  let decimalPart = ''

  if (commas > 1) {
    return { ok: false, error: 'Valor inválido: use a vírgula só para os centavos.' }
  }

  if (commas === 1) {
    // Vírgula é sempre o separador de centavos; pontos antes dela são milhar.
    const [left, right] = text.split(',')
    if (right.includes('.')) return { ok: false, error: 'Valor inválido.' }
    if (dots > 0 && !/^\d{1,3}(\.\d{3})+$/.test(left)) {
      return { ok: false, error: 'Valor inválido: confira os pontos de milhar.' }
    }
    integerPart = left.replace(/\./g, '')
    decimalPart = right
  } else if (dots === 0) {
    integerPart = text
  } else if (/^\d{1,3}(\.\d{3})+$/.test(text)) {
    // "1.234" ou "12.345.678": pontos de milhar.
    integerPart = text.replace(/\./g, '')
  } else if (dots === 1) {
    // "1234.56" ou "0.5": ponto como decimal.
    const [left, right] = text.split('.')
    integerPart = left
    decimalPart = right
  } else {
    return { ok: false, error: 'Valor inválido: confira os pontos de milhar.' }
  }

  if (integerPart === '' && decimalPart === '') return { ok: false, error: 'Valor inválido.' }
  if (decimalPart.length > 2) return { ok: false, error: 'Use no máximo 2 casas depois da vírgula.' }

  const value = Number(`${integerPart || '0'}.${decimalPart || '0'}`)
  if (!Number.isFinite(value)) return { ok: false, error: 'Valor inválido.' }
  if (value > MAX_MONEY_VALUE) return { ok: false, error: 'Valor alto demais.' }

  return { ok: true, value: roundToCents(value) }
}

/**
 * Texto para preencher um campo de valor ao editar: "1.234,56".
 * Vazio para nulo. Sempre com 2 casas, sem símbolo de moeda.
 */
export function formatMoneyInput(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === '') return ''
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n)) return ''
  return new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)
}
