/**
 * Busca que ignora acento e maiúsculas ("joao" acha "João").
 *
 * O banco expõe em leads, negócios, empresas e conversas o campo calculado
 * `search_text` (migração 20261208000007): o texto buscável sem acento e em
 * minúsculas. Aqui o termo digitado passa pela mesma limpeza antes de virar um
 * padrão ILIKE, para os dois lados da comparação ficarem iguais.
 */

/** Nome do campo calculado no banco. */
export const SEARCH_COLUMN = 'search_text'

// Letras que não se decompõem em "letra + acento" mas que o unaccent do
// Postgres também troca.
const EXTRA_LETTERS: Record<string, string> = { ß: 'ss', æ: 'ae', œ: 'oe', ø: 'o', đ: 'd', ł: 'l', ı: 'i' }

/** Tira acentos e passa para minúsculas, como `search_normalize` no banco. */
export function foldAccents(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[ßæœøđłı]/g, (letter) => EXTRA_LETTERS[letter] ?? letter)
}

/**
 * Padrão "contém" para comparar com `search_text`. O texto é literal: `%`, `_`
 * e `\` são escapados, e `*` (que o PostgREST trata como `%`) vira "um
 * caractere qualquer".
 */
export function searchPattern(term: string): string {
  const digits = phoneDigits(term)
  if (digits) return `%${digits}%`
  const literal = foldAccents(term).replace(/[\\%_]/g, '\\$&').replace(/\*/g, '_')
  return `%${literal}%`
}

/**
 * Igual a searchPattern, mas sem transformar telefone em dígitos. Para negócios
 * e empresas, cujo texto de busca não tem a versão só com dígitos: o negócio
 * aberto pelo WhatsApp tem como título "+55 11 99999-8888".
 */
export function literalSearchPattern(term: string): string {
  const literal = foldAccents(term).replace(/[\\%_]/g, '\\$&').replace(/\*/g, '_')
  return `%${literal}%`
}

const PHONE_LIKE = /^[\d\s()+.-]+$/

/**
 * Termo com cara de telefone ("(11) 98765-0003", "+55 11 98765-0003") vira só
 * os dígitos, sem o 55 do Brasil: o banco guarda também a versão só com
 * dígitos do telefone, e assim o jeito de escrever não importa.
 */
export function phoneDigits(term: string): string | null {
  const trimmed = term.trim()
  if (!PHONE_LIKE.test(trimmed)) return null
  let digits = trimmed.replace(/\D/g, '')
  if (digits.length < 4) return null
  if ((digits.length === 12 || digits.length === 13) && digits.startsWith('55')) digits = digits.slice(2)
  return digits
}

/**
 * Padrões da busca. Para celular do Brasil, também a versão com/sem o 9º
 * dígito, porque o WhatsApp de alguns números antigos não tem o 9.
 */
export function searchPatterns(term: string): string[] {
  const digits = phoneDigits(term)
  if (!digits) return [searchPattern(term)]
  const variants = new Set([digits])
  if (digits.length === 11 && digits[2] === '9') variants.add(digits.slice(0, 2) + digits.slice(3))
  else if (digits.length === 10 && /[6-9]/.test(digits[2])) variants.add(`${digits.slice(0, 2)}9${digits.slice(2)}`)
  else if (digits.length === 9 && digits[0] === '9') variants.add(digits.slice(1))
  return Array.from(variants, (v) => `%${v}%`)
}
