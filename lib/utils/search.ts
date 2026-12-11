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
  const literal = foldAccents(term).replace(/[\\%_]/g, '\\$&').replace(/\*/g, '_')
  return `%${literal}%`
}
