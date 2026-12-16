/**
 * Leitura do campo personalizado "Número".
 *
 * Dois modos:
 *  - 'browser': valor da caixa <input type="number"> do navegador. O ponto é
 *    sempre decimal ("1.5", "1.125"); vírgula decimal também é aceita.
 *  - 'text' (padrão): texto livre, como o que chega de formulário de site.
 *    Lê no padrão brasileiro: "1.500" e "10.000" são milhar, "1.234,56" e
 *    "12,5" têm vírgula decimal. Ponto que não forma grupo de milhar é decimal
 *    ("1.5", "1234.567"). Também aceita milhar americano ("1,234,567", "1,234.5").
 * Vazio → null. Qualquer outra coisa → erro.
 */
export type NumberParseResult = { ok: true; value: number | null } | { ok: false; error: string }

const SYSTEM = /^-?\d+(\.\d+)?$/
const BR_DECIMAL = /^-?\d+,\d+$/
const BR_THOUSANDS = /^-?\d{1,3}(\.\d{3})+(,\d+)?$/
const US_THOUSANDS = /^-?\d{1,3}(,\d{3})+(\.\d+)?$/
/** Espaços, inclusive os não separáveis (U+00A0 e U+202F). */
const SPACES = /[\s  ]/g

export function parseNumberField(raw: string | null | undefined, mode: 'text' | 'browser' = 'text'): NumberParseResult {
  const text = (raw ?? '').replace(SPACES, '')
  if (text === '') return { ok: true, value: null }

  let normalized: string | null = null
  if (mode === 'browser') {
    if (SYSTEM.test(text)) normalized = text
    else if (BR_DECIMAL.test(text)) normalized = text.replace(',', '.')
  } else if (BR_THOUSANDS.test(text)) normalized = text.replace(/\./g, '').replace(',', '.')
  else if (SYSTEM.test(text)) normalized = text
  else if (BR_DECIMAL.test(text)) normalized = text.replace(',', '.')
  else if (US_THOUSANDS.test(text)) normalized = text.replace(/,/g, '')

  if (normalized === null) return { ok: false, error: 'Digite apenas números (ex.: 12,5).' }
  const value = Number(normalized)
  if (!Number.isFinite(value)) return { ok: false, error: 'Número fora do limite.' }
  return { ok: true, value }
}

/** Número no formato que a leitura de texto entende sem ambiguidade (vírgula decimal: "1,125"). */
export function numberFieldToText(value: number): string {
  return String(value).replace('.', ',')
}
