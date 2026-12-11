import { NextResponse } from 'next/server'

export interface PaginationMeta {
  page: number
  limit: number
  total: number
  has_more: boolean
}

export function ok(data: unknown, pagination?: PaginationMeta): NextResponse {
  const body: Record<string, unknown> = { data }
  if (pagination) body.pagination = pagination
  return NextResponse.json(body, { status: 200 })
}

export function created(data: unknown): NextResponse {
  return NextResponse.json({ data }, { status: 201 })
}

export function noContent(): NextResponse {
  return new NextResponse(null, { status: 204 })
}

/**
 * Códigos de erro da API (campo error.code). A tabela completa, com o status
 * HTTP de cada um, está na documentação (/developers/docs/errors).
 */
export type ApiErrorCode =
  | 'UNAUTHORIZED'        // 401 token ausente, inválido, vencido ou revogado
  | 'FORBIDDEN'           // 403 ação não permitida
  | 'SCOPE_INSUFFICIENT'  // 403 o token não tem o escopo exigido
  | 'NOT_FOUND'           // 404 registro não existe neste workspace
  | 'VALIDATION_ERROR'    // 400 corpo ou parâmetro inválido
  | 'UNPROCESSABLE'       // 422 dados válidos, mas uma referência não existe neste workspace ou uma regra recusou
  | 'CONFLICT'            // 409 conflito (duplicado ou registro em uso)
  | 'PAYLOAD_TOO_LARGE'   // 413 corpo grande demais
  | 'PLAN_LIMIT'          // 402 limite do plano atingido
  | 'RATE_LIMITED'        // 429 muitas requisições
  | 'INTERNAL_ERROR'      // 500 erro inesperado

export function apiError(
  code: ApiErrorCode,
  message: string,
  status: number,
  details?: unknown,
  headers?: Record<string, string>
): NextResponse {
  return NextResponse.json(
    {
      error: {
        code,
        message,
        ...(details !== undefined ? { details } : {}),
      },
    },
    { status, headers }
  )
}
