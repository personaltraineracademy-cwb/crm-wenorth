/**
 * Leitura completa de listas grandes.
 *
 * O PostgREST devolve no máximo 1.000 linhas por consulta e corta o resto sem
 * avisar. E um filtro .in() com centenas de ids estoura o tamanho da URL (414).
 * Use estes auxiliares sempre que o total precisa estar certo (painel, Kanban,
 * exportação, contadores).
 */

type QueryResult<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>

export type FetchAllResult<T> = {
  data: T[]
  error: string | null
  /** true quando parou em maxRows e ainda havia mais linhas. */
  truncated: boolean
}

const DEFAULT_PAGE_SIZE = 1000
const DEFAULT_MAX_ROWS = 50_000

/**
 * Busca todas as páginas de uma consulta.
 *
 * A consulta PRECISA ter uma ordenação estável (termine com .order('id')),
 * senão linhas podem repetir ou faltar entre as páginas.
 *
 *   const { data, error } = await fetchAllRows((from, to) =>
 *     supabase.from('deals').select('*').eq('workspace_id', id)
 *       .order('created_at', { ascending: false }).order('id').range(from, to))
 */
export async function fetchAllRows<T>(
  buildQuery: (from: number, to: number) => QueryResult<T>,
  options: { pageSize?: number; maxRows?: number } = {}
): Promise<FetchAllResult<T>> {
  const pageSize = options.pageSize ?? DEFAULT_PAGE_SIZE
  const maxRows = options.maxRows ?? DEFAULT_MAX_ROWS
  const rows: T[] = []

  for (let from = 0; from < maxRows; from += pageSize) {
    const to = Math.min(from + pageSize, maxRows) - 1
    const { data, error } = await buildQuery(from, to)
    if (error) return { data: rows, error: error.message, truncated: false }

    const page = data ?? []
    rows.push(...page)
    if (page.length < to - from + 1) return { data: rows, error: null, truncated: false }
  }

  return { data: rows, error: null, truncated: true }
}

export function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size))
  return out
}

/**
 * Busca linhas filtrando por uma lista de ids, em lotes, para não estourar o
 * tamanho da URL. Cada lote é lido até o fim (várias páginas, se preciso).
 *
 *   const { data } = await fetchByIds(dealIds, (ids, from, to) =>
 *     supabase.from('deal_tags').select('deal_id, tag_id').in('deal_id', ids)
 *       .order('deal_id').order('tag_id').range(from, to))
 */
export async function fetchByIds<T>(
  ids: readonly string[],
  buildQuery: (ids: string[], from: number, to: number) => QueryResult<T>,
  options: { chunkSize?: number; pageSize?: number; maxRows?: number } = {}
): Promise<FetchAllResult<T>> {
  const unique = Array.from(new Set(ids.filter(Boolean)))
  if (unique.length === 0) return { data: [], error: null, truncated: false }

  const rows: T[] = []
  let truncated = false

  for (const batch of chunk(unique, options.chunkSize ?? 100)) {
    const result = await fetchAllRows<T>((from, to) => buildQuery(batch, from, to), options)
    rows.push(...result.data)
    if (result.error) return { data: rows, error: result.error, truncated }
    truncated = truncated || result.truncated
  }

  return { data: rows, error: null, truncated }
}
