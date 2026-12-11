import type { PaginationMeta } from './response'

export interface PaginationParams {
  page: number
  limit: number
  offset: number
}

export const DEFAULT_PAGE_LIMIT = 50
export const MAX_PAGE_LIMIT = 250
export const MAX_PAGE = 10_000

export type PaginationResult =
  | { ok: true; params: PaginationParams }
  | { ok: false; message: string }

/** Lê ?page= e ?limit=. Números inválidos ou fora da faixa viram erro 400 (nada de 500 do banco). */
export function readPagination(url: URL): PaginationResult {
  const rawPage = url.searchParams.get('page')
  const rawLimit = url.searchParams.get('limit')

  const page = rawPage === null || rawPage === '' ? 1 : Number(rawPage)
  const limit = rawLimit === null || rawLimit === '' ? DEFAULT_PAGE_LIMIT : Number(rawLimit)

  if (!Number.isInteger(page) || page < 1 || page > MAX_PAGE) {
    return { ok: false, message: `O parâmetro page deve ser um número inteiro de 1 a ${MAX_PAGE}.` }
  }
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE_LIMIT) {
    return { ok: false, message: `O parâmetro limit deve ser um número inteiro de 1 a ${MAX_PAGE_LIMIT}.` }
  }
  return { ok: true, params: { page, limit, offset: (page - 1) * limit } }
}

/** Compatibilidade: versão que nunca falha (corrige os valores para a faixa aceita). */
export function parsePagination(url: URL): PaginationParams {
  const page = Math.min(MAX_PAGE, Math.max(1, parseInt(url.searchParams.get('page') ?? '1', 10) || 1))
  const rawLimit = parseInt(url.searchParams.get('limit') ?? String(DEFAULT_PAGE_LIMIT), 10) || DEFAULT_PAGE_LIMIT
  const limit = Math.min(MAX_PAGE_LIMIT, Math.max(1, rawLimit))
  return { page, limit, offset: (page - 1) * limit }
}

export function buildPaginationMeta(params: PaginationParams, total: number): PaginationMeta {
  return {
    page: params.page,
    limit: params.limit,
    total,
    has_more: params.offset + params.limit < total,
  }
}

/** O PostgREST responde PGRST103 quando a página pedida passa do fim da lista. */
export function isRangeBeyondEnd(error: { code?: string | null } | null | undefined): boolean {
  return error?.code === 'PGRST103'
}
