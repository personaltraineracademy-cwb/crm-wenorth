import { API_ENDPOINTS, type ApiField, type ApiEndpoint } from './api-spec'
import { DEFAULT_PAGE_LIMIT, MAX_PAGE_LIMIT } from '@/lib/api/pagination'

/**
 * OpenAPI 3.1 gerado a partir de lib/docs/api-spec.ts (mesma fonte da página
 * de referência), para não divergir da API real.
 */

type Json = string | number | boolean | null | Json[] | { [key: string]: Json }
type JsonObject = { [key: string]: Json }

function fieldSchema(field: ApiField): JsonObject {
  const base: JsonObject = ((): JsonObject => {
    switch (field.type) {
      case 'uuid': return { type: 'string', format: 'uuid' }
      case 'date': return { type: 'string', format: 'date' }
      case 'date-time': return { type: 'string', format: 'date-time' }
      case 'email': return { type: 'string', format: 'email' }
      case 'uri': return { type: 'string', format: 'uri' }
      case 'string[]': {
        const items: JsonObject = field.enum ? { type: 'string', enum: [...field.enum] } : { type: 'string' }
        return { type: 'array', items }
      }
      case 'object': return { type: 'array', items: { type: 'object' } }
      default: return { type: field.type }
    }
  })()
  if (field.enum && field.type !== 'string[]') base.enum = [...field.enum]
  if (field.description) base.description = field.description
  return base
}

const ERROR_TEXT: Record<number, string> = {
  400: 'Dados ou parâmetros inválidos (VALIDATION_ERROR).',
  401: 'Token ausente, inválido, vencido ou revogado (UNAUTHORIZED).',
  402: 'Limite do plano atingido (PLAN_LIMIT).',
  403: 'O token não tem o escopo exigido (SCOPE_INSUFFICIENT).',
  404: 'Registro não encontrado neste workspace (NOT_FOUND).',
  409: 'Conflito: registro repetido ou em uso (CONFLICT).',
  413: 'Corpo grande demais (PAYLOAD_TOO_LARGE).',
  422: 'Um id informado não existe neste workspace ou uma regra recusou o valor (UNPROCESSABLE).',
  429: 'Muitas requisições (RATE_LIMITED). Veja o cabeçalho Retry-After.',
  500: 'Erro inesperado (INTERNAL_ERROR).',
}

const errorRef: JsonObject = { $ref: '#/components/schemas/Error' }

function operation(e: ApiEndpoint): JsonObject {
  const pathParams = Array.from(e.path.matchAll(/\{(\w+)\}/g)).map((m) => m[1])
  const parameters: Json[] = [
    ...pathParams.map((name): Json => ({
      name, in: 'path', required: true, schema: name === 'key' ? { type: 'string' } : { type: 'string', format: 'uuid' },
    })),
    ...(e.query ?? []).map((q): Json => ({
      name: q.name, in: 'query', required: q.required ?? false, schema: fieldSchema(q),
      ...(q.description ? { description: q.description } : {}),
    })),
  ]

  const success: JsonObject =
    e.status === 204
      ? { description: 'Sem conteúdo.' }
      : {
          description: 'Sucesso.',
          content: {
            'application/json': {
              schema: e.paginated
                ? { type: 'object', properties: { data: { type: 'array', items: { type: 'object' } }, pagination: { $ref: '#/components/schemas/Pagination' } } }
                : { type: 'object', properties: { data: { type: 'object' } } },
            },
          },
        }

  const codes = new Set<number>([400, 429, 500, ...(e.errors ?? [])])
  if (e.scopes) { codes.add(401); codes.add(403) }
  if (pathParams.length > 0) codes.add(404)
  const responses: JsonObject = { [String(e.status)]: success }
  for (const code of Array.from(codes).sort((a, b) => a - b)) {
    responses[String(code)] = { description: ERROR_TEXT[code] ?? 'Erro.', content: { 'application/json': { schema: errorRef } } }
  }

  const description = [
    e.scopes ? `Escopo: ${e.scopes.join(e.anyScope ? ' ou ' : ' e ')}.` : 'Sem token: a chave na URL autentica.',
    e.notes ?? '',
  ].filter(Boolean).join(' ')

  const op: JsonObject = {
    tags: [e.group],
    summary: e.summary,
    description,
    parameters,
    responses,
  }
  if (!e.scopes) op.security = []
  if (e.body) {
    const required = e.body.filter((f) => f.required).map((f) => f.name)
    const properties: JsonObject = {}
    for (const f of e.body) properties[f.name] = fieldSchema(f)
    op.requestBody = {
      required: required.length > 0,
      content: {
        'application/json': {
          schema: { type: 'object', additionalProperties: false, properties, ...(required.length ? { required } : {}) },
        },
      },
    }
  }
  return op
}

export function buildOpenApi(serverUrl: string): JsonObject {
  const paths: JsonObject = {}
  for (const e of API_ENDPOINTS) {
    const key = e.path
    const current = (paths[key] as JsonObject | undefined) ?? {}
    current[e.method.toLowerCase()] = operation(e)
    paths[key] = current
  }

  return {
    openapi: '3.1.0',
    info: {
      title: 'WeNorth CRM API',
      version: '1.0.0',
      description:
        'API REST do WeNorth CRM. Autentique com "Authorization: Bearer pf_...". Cada token pertence a um workspace e só enxerga os dados dele. Limite: 7 requisições por segundo por token.',
    },
    servers: [{ url: `${serverUrl}/api/v1` }],
    security: [{ bearerAuth: [] }],
    tags: Array.from(new Set(API_ENDPOINTS.map((e) => e.group))).map((name): Json => ({ name })),
    paths,
    components: {
      securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', description: 'Token criado em Configurações → Desenvolvedores.' } },
      schemas: {
        Error: {
          type: 'object',
          required: ['error'],
          properties: {
            error: {
              type: 'object',
              required: ['code', 'message'],
              properties: {
                code: {
                  type: 'string',
                  enum: ['UNAUTHORIZED', 'FORBIDDEN', 'SCOPE_INSUFFICIENT', 'NOT_FOUND', 'VALIDATION_ERROR', 'UNPROCESSABLE', 'CONFLICT', 'PAYLOAD_TOO_LARGE', 'PLAN_LIMIT', 'RATE_LIMITED', 'INTERNAL_ERROR'],
                },
                message: { type: 'string' },
                details: {
                  type: 'array',
                  items: { type: 'object', properties: { field: { type: 'string' }, message: { type: 'string' } } },
                },
              },
            },
          },
        },
        Pagination: {
          type: 'object',
          properties: {
            page: { type: 'integer', minimum: 1 },
            limit: { type: 'integer', minimum: 1, maximum: MAX_PAGE_LIMIT, default: DEFAULT_PAGE_LIMIT },
            total: { type: 'integer' },
            has_more: { type: 'boolean' },
          },
        },
      },
    },
  }
}
