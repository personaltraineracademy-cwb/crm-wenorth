import type { NextResponse } from 'next/server'
import { z } from 'zod'
import { createServiceClient } from '@/lib/supabase/service'
import { getPlanLimitMessage } from '@/lib/limits'
import { toUserMessage } from '@/lib/utils/errors'
import { validateToken, type TokenContext } from './auth'
import { checkRateLimit } from './rate-limit'
import { apiError, ok } from './response'
import { buildPaginationMeta, isRangeBeyondEnd, readPagination, type PaginationParams } from './pagination'
import { hasScope, type Scope } from './scopes'

/**
 * Peças comuns a todas as rotas da API v1.
 *
 * A API usa a chave de serviço (ignora RLS). Por isso TODA consulta filtra por
 * ctx.workspaceId e todo id recebido é conferido no mesmo workspace antes de
 * gravar (ver lib/api/references.ts).
 */

export type ServiceClient = ReturnType<typeof createServiceClient>

export interface ApiContext extends TokenContext {
  supabase: ServiceClient
}

type Outcome<T> = { ok: true; value: T } | { ok: false; response: NextResponse }

/**
 * Autentica o token, aplica o limite de requisições e confere os escopos.
 * Ordem das respostas: 401 (token) → 429 (limite) → 403 (escopo).
 * `scopes`: todos são exigidos; com `{ any: true }`, basta um.
 */
export async function authorize(
  request: Request,
  scopes: Scope | Scope[],
  options: { any?: boolean } = {}
): Promise<Outcome<ApiContext>> {
  const token = await validateToken(request)
  if (!token) {
    return { ok: false, response: apiError('UNAUTHORIZED', 'Token inválido, vencido, revogado ou ausente.', 401) }
  }

  const rl = await checkRateLimit(token.tokenId)
  if (!rl.success) {
    return {
      ok: false,
      response: apiError('RATE_LIMITED', 'Limite de requisições excedido. Tente de novo em instantes.', 429, undefined, {
        'Retry-After': String(rl.retryAfter ?? 1),
      }),
    }
  }

  const required = Array.isArray(scopes) ? scopes : [scopes]
  const allowed = options.any
    ? required.some((s) => hasScope(token.scopes, s))
    : required.every((s) => hasScope(token.scopes, s))
  if (!allowed) {
    const list = required.join(options.any ? ' ou ' : ' e ')
    return {
      ok: false,
      response: apiError('SCOPE_INSUFFICIENT', `Este token não tem permissão para esta operação. Escopo necessário: ${list}.`, 403),
    }
  }

  return { ok: true, value: { ...token, supabase: createServiceClient() } }
}

// ─── Corpo da requisição ──────────────────────────────────────────────────────

export const MAX_BODY_BYTES = 100 * 1024

/** Lê o corpo em bytes, parando se passar do limite (sem confiar só no Content-Length). Null = grande demais. */
export async function readLimitedBytes(request: Request, maxBytes: number): Promise<Uint8Array | null> {
  const declared = Number(request.headers.get('content-length') ?? '')
  if (Number.isFinite(declared) && declared > maxBytes) return null
  if (!request.body) return new Uint8Array(0)

  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > maxBytes) {
      await reader.cancel().catch(() => {})
      return null
    }
    chunks.push(value)
  }
  const merged = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.byteLength
  }
  return merged
}

/** Lê o corpo como texto, parando se passar do limite. */
async function readLimitedText(request: Request, maxBytes: number): Promise<string | null> {
  const bytes = await readLimitedBytes(request, maxBytes)
  return bytes === null ? null : new TextDecoder().decode(bytes)
}

/** Lê um corpo JSON que precisa ser um objeto. 400 se inválido, 413 se grande demais. */
export async function readJsonObject(
  request: Request,
  maxBytes: number = MAX_BODY_BYTES
): Promise<Outcome<Record<string, unknown>>> {
  let text: string | null
  try {
    text = await readLimitedText(request, maxBytes)
  } catch {
    return { ok: false, response: apiError('VALIDATION_ERROR', 'Não foi possível ler o corpo da requisição.', 400) }
  }
  if (text === null) {
    return {
      ok: false,
      response: apiError('PAYLOAD_TOO_LARGE', `O corpo da requisição passa do limite de ${Math.round(maxBytes / 1024)} KB.`, 413),
    }
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { ok: false, response: apiError('VALIDATION_ERROR', 'O corpo da requisição não é um JSON válido.', 400) }
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, response: apiError('VALIDATION_ERROR', 'O corpo da requisição precisa ser um objeto JSON.', 400) }
  }
  return { ok: true, value: parsed as Record<string, unknown> }
}

// ─── Validação ────────────────────────────────────────────────────────────────

const ptErrors = z.locales.pt().localeError

export interface ValidationIssue {
  field: string
  message: string
}

export function formatIssues(error: z.ZodError): ValidationIssue[] {
  return error.issues.map((issue) => ({
    field: issue.path.length ? issue.path.join('.') : '(corpo)',
    message: issue.message,
  }))
}

/** Valida com mensagens em português. 400 com a lista de campos quando falha. */
export function validate<S extends z.ZodType>(schema: S, input: unknown): Outcome<z.output<S>> {
  const result = schema.safeParse(input, { error: ptErrors })
  if (result.success) return { ok: true, value: result.data }
  return {
    ok: false,
    response: apiError('VALIDATION_ERROR', 'Dados inválidos. Confira os campos em details.', 400, formatIssues(result.error)),
  }
}

/** Lê o corpo e valida. Junta readJsonObject + validate. */
export async function readBody<S extends z.ZodType>(request: Request, schema: S): Promise<Outcome<z.output<S>>> {
  const body = await readJsonObject(request)
  if (!body.ok) return body
  return validate(schema, body.value)
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value)
}

/** Id da URL: se não é um UUID, o registro não existe (404), sem consultar o banco. */
export function notFound(label: string): NextResponse {
  return apiError('NOT_FOUND', `Não existe ${label.toLocaleLowerCase('pt-BR')} com este id neste workspace.`, 404)
}

/** Corpo de PATCH sem nenhum campo: 400 em vez de "atualizar nada". */
export function emptyUpdate(): NextResponse {
  return apiError('VALIDATION_ERROR', 'Envie pelo menos um campo para alterar.', 400)
}

// ─── Erros do banco ───────────────────────────────────────────────────────────

type DbError = { code?: string | null; message?: string | null; details?: string | null } | null | undefined

/**
 * Traduz um erro do banco numa resposta HTTP com mensagem em português.
 * Nunca devolve o texto cru do Postgres (vaza nome de tabela e coluna).
 */
export function dbError(error: DbError, fallback: string, overrides: { conflict?: string; inUse?: string } = {}): NextResponse {
  const code = error?.code ?? ''
  const message = error?.message ?? ''

  const planMessage = getPlanLimitMessage(error)
  if (planMessage) return apiError('PLAN_LIMIT', planMessage, 402)

  switch (code) {
    case '23505':
      return apiError('CONFLICT', overrides.conflict ?? 'Já existe um registro com esses dados.', 409)
    case '23503':
      if (/still referenced|is referenced/i.test(message) || /still referenced/i.test(error?.details ?? '')) {
        return apiError('CONFLICT', overrides.inUse ?? 'Este registro está em uso e não pode ser removido.', 409)
      }
      return apiError('UNPROCESSABLE', 'Um dos ids informados não existe neste workspace.', 422)
    case '23514':
    case 'P0001':
    case 'PF003':
      return apiError('UNPROCESSABLE', toUserMessage(error, 'Um dos valores informados não é aceito.'), 422)
    case '23502':
      return apiError('VALIDATION_ERROR', 'Preencha os campos obrigatórios.', 400)
    case '22P02':
    case '22007':
    case '22008':
    case '22003':
      return apiError('VALIDATION_ERROR', 'Um dos valores informados está em formato inválido ou fora da faixa aceita.', 400)
    case '22001':
      return apiError('VALIDATION_ERROR', 'Um dos textos informados é longo demais.', 400)
    case 'PGRST116':
      return apiError('NOT_FOUND', 'Registro não encontrado neste workspace.', 404)
    default:
      console.error('[api] erro inesperado do banco:', code, message)
      return apiError('INTERNAL_ERROR', fallback, 500)
  }
}

/** Escapa % e _ para usar texto do usuário num filtro ilike exato. */
export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`)
}

/** Filtro ?campo= que precisa ser UUID: devolve o valor, null (ausente) ou resposta 400. */
export function uuidParam(url: URL, name: string): Outcome<string | null> {
  const raw = url.searchParams.get(name)
  if (raw === null || raw === '') return { ok: true, value: null }
  if (!isUuid(raw)) {
    return { ok: false, response: apiError('VALIDATION_ERROR', `O parâmetro ${name} precisa ser um id (UUID) válido.`, 400) }
  }
  return { ok: true, value: raw }
}

/** Filtro ?campo= de uma lista fechada de valores. */
export function enumParam<T extends string>(url: URL, name: string, allowed: readonly T[]): Outcome<T | null> {
  const raw = url.searchParams.get(name)
  if (raw === null || raw === '') return { ok: true, value: null }
  if (!(allowed as readonly string[]).includes(raw)) {
    return {
      ok: false,
      response: apiError('VALIDATION_ERROR', `Valor inválido para ${name}. Aceitos: ${allowed.join(', ')}.`, 400),
    }
  }
  return { ok: true, value: raw as T }
}

/** ?sort=campo ou ?sort=-campo (decrescente), só com campos da lista. */
export function sortParam<T extends string>(
  url: URL,
  allowed: readonly T[],
  fallback: `${'-' | ''}${T}`
): Outcome<{ field: T; ascending: boolean }> {
  const raw = url.searchParams.get('sort') || fallback
  const ascending = !raw.startsWith('-')
  const field = ascending ? raw : raw.slice(1)
  if (!(allowed as readonly string[]).includes(field)) {
    return {
      ok: false,
      response: apiError('VALIDATION_ERROR', `Ordenação inválida. Use um destes campos (com "-" na frente para decrescente): ${allowed.join(', ')}.`, 400),
    }
  }
  return { ok: true, value: { field: field as T, ascending } }
}

/** Texto de busca: limita o tamanho e escapa curingas. */
export function searchParam(url: URL, name = 'query'): string | null {
  const raw = url.searchParams.get(name)?.trim()
  if (!raw) return null
  return escapeLike(raw.slice(0, 100))
}

// ─── Listas paginadas ─────────────────────────────────────────────────────────

/**
 * Resposta de lista: dados + paginação com o total certo. Página depois do fim
 * devolve lista vazia (com o total), não erro.
 */
export async function pageResponse(
  result: { data: unknown[] | null; count: number | null; error: DbError },
  params: PaginationParams,
  recount: () => PromiseLike<{ count: number | null }>,
  fallback: string
): Promise<NextResponse> {
  if (isRangeBeyondEnd(result.error)) {
    const { count } = await recount()
    return ok([], buildPaginationMeta(params, count ?? 0))
  }
  if (result.error) return dbError(result.error, fallback)
  return ok(result.data ?? [], buildPaginationMeta(params, result.count ?? 0))
}

/** Lê ?page e ?limit, ou devolve 400. */
export function pagination(url: URL): Outcome<PaginationParams> {
  const result = readPagination(url)
  if (!result.ok) return { ok: false, response: apiError('VALIDATION_ERROR', result.message, 400) }
  return { ok: true, value: result.params }
}
