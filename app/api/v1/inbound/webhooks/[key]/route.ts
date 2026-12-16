export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { createHash, timingSafeEqual } from 'crypto'
import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase/service'
import { apiError } from '@/lib/api/response'
import { MAX_BODY_BYTES, readLimitedBytes } from '@/lib/api/http'
import { checkRateLimitKey, INBOUND_RATE_LIMIT } from '@/lib/api/rate-limit'
import { parseTextBody, type FormFile } from '@/lib/services/form-payload'
import {
  CONFIG_COLUMNS,
  findRecentDuplicate,
  processFormSubmission,
  recordUnreadableSubmission,
  type InboundWebhookConfig,
  type SubmissionOutcome,
} from '@/lib/services/inbound-form-service'

/**
 * POST /api/v1/inbound/webhooks/{chave} — webhook de entrada (público, sem token).
 *
 * Aceita JSON, urlencoded, multipart (só texto) e text/plain. Todo envio a uma
 * chave válida e ativa é guardado por inteiro; se tem nome, e-mail ou telefone,
 * vira lead. Corpo limitado a 100 KB. Chave inválida: 404 e nada é guardado.
 * OPTIONS responde ao pré-voo de um fetch feito do navegador, de qualquer site.
 */

const KEY_RE = /^[A-Za-z0-9_-]{16,64}$/
const NOT_FOUND_MESSAGE = 'Webhook não encontrado ou inativo.'

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Max-Age': '86400',
}

function withCors(response: NextResponse): NextResponse {
  for (const [k, v] of Object.entries(CORS_HEADERS)) response.headers.set(k, v)
  return response
}

function sameKey(a: string, b: string): boolean {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

function clientIp(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for')
  return forwarded?.split(',')[0]?.trim() || request.headers.get('x-real-ip') || 'desconhecido'
}

export function OPTIONS(request: Request) {
  const requested = request.headers.get('access-control-request-headers')
  const response = new NextResponse(null, { status: 204 })
  response.headers.set('Access-Control-Allow-Headers', requested || 'Content-Type, Accept')
  return withCors(response)
}

function htmlPage(title: string, message: string, status: number): NextResponse {
  // Texto fixo: nunca devolve o que foi enviado (evita injeção de HTML).
  const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title><style>body{font-family:system-ui,sans-serif;background:#0b0f0d;color:#e8efe9;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0}main{max-width:26rem;padding:2rem;text-align:center}h1{font-size:1.4rem;margin:0 0 .5rem}p{margin:0;color:#9fb0a4}</style></head><body><main><h1>${title}</h1><p>${message}</p></main></body></html>`
  return new NextResponse(html, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } })
}

/**
 * Endereço de volta depois do envio. Aceita URL completa ou caminho do próprio
 * site ("/obrigado.html", "obrigado.html"), resolvido a partir da página do
 * formulário (Referer) ou do site (Origin). Só http(s).
 */
function safeRedirect(value: unknown, request?: Request): string | null {
  if (typeof value !== 'string' || value.length > 2000) return null
  const base = request ? pageBase(request) : undefined
  try {
    const url = base ? new URL(value, base) : new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : null
  } catch {
    return null
  }
}

function pageBase(request: Request): string | undefined {
  for (const header of ['referer', 'origin']) {
    const value = request.headers.get(header)
    if (!value || value === 'null') continue
    try {
      const url = new URL(value)
      if (url.protocol === 'http:' || url.protocol === 'https:') return url.toString()
    } catch {
      // cabeçalho inválido: tenta o próximo
    }
  }
  return undefined
}

function jsonResponse(outcome: SubmissionOutcome): NextResponse {
  if (outcome.error) {
    return apiError(outcome.error.code, outcome.error.message, outcome.httpStatus, outcome.error.details)
  }
  return NextResponse.json(
    {
      ok: true,
      status: outcome.status,
      submission_id: outcome.submissionId,
      ...(outcome.contactId ? { contact_id: outcome.contactId } : {}),
      ...(outcome.dealId ? { deal_id: outcome.dealId } : {}),
      ...(outcome.duplicate ? { duplicate: true } : {}),
    },
    { status: outcome.httpStatus }
  )
}

interface ReadBody {
  payload: unknown
  files: FormFile[]
  isHtmlForm: boolean
}

type BodyResult = { ok: true; body: ReadBody; hash: string } | { ok: false; message: string; rawText: string | null; tooLarge: boolean }

/** Lê o corpo conforme o Content-Type. Multipart: só os campos de texto; arquivos só têm o nome registrado. */
async function readBody(request: Request, contentType: string): Promise<BodyResult> {
  const bytes = await readLimitedBytes(request, MAX_BODY_BYTES).catch(() => undefined)
  if (bytes === undefined) return { ok: false, message: 'Não foi possível ler o corpo da requisição.', rawText: null, tooLarge: false }
  if (bytes === null) {
    return { ok: false, message: `O corpo da requisição passa do limite de ${MAX_BODY_BYTES / 1024} KB.`, rawText: null, tooLarge: true }
  }
  const hash = createHash('sha256').update(bytes).digest('hex')
  const ct = contentType.toLowerCase()

  if (ct.includes('multipart/form-data')) {
    try {
      const form = await new Response(new Uint8Array(bytes), { headers: { 'content-type': contentType } }).formData()
      const fields: Record<string, unknown> = {}
      const files: FormFile[] = []
      form.forEach((value, key) => {
        if (typeof value !== 'string') {
          if (value.name) files.push({ field: key, name: value.name })
          return
        }
        const prev = fields[key]
        if (prev === undefined) fields[key] = value
        else if (Array.isArray(prev)) prev.push(value)
        else fields[key] = [prev, value]
      })
      return { ok: true, body: { payload: fields, files, isHtmlForm: true }, hash }
    } catch {
      return { ok: false, message: 'O corpo multipart não pôde ser lido.', rawText: null, tooLarge: false }
    }
  }

  const text = new TextDecoder().decode(bytes)
  const parsed = parseTextBody(text, contentType)
  if (!parsed.ok) {
    return { ok: false, message: 'O corpo da requisição não é JSON nem formulário válido.', rawText: text, tooLarge: false }
  }
  return { ok: true, body: { payload: parsed.value, files: [], isHtmlForm: parsed.kind === 'urlencoded' && ct.includes('x-www-form-urlencoded') }, hash }
}

export async function POST(request: Request, { params }: { params: Promise<{ key: string }> }) {
  const { key } = await params
  // Formulário HTML enviado pelo navegador: erros viram uma página legível
  // para o visitante, em vez de JSON cru.
  const earlyContentType = (request.headers.get('content-type') ?? '').toLowerCase()
  const browserForm =
    (request.headers.get('accept') ?? '').toLowerCase().includes('text/html') &&
    (earlyContentType.includes('x-www-form-urlencoded') || earlyContentType.includes('multipart/form-data'))
  const formUnavailable = () =>
    browserForm
      ? htmlPage('Formulário indisponível', 'Este formulário não está recebendo respostas agora. Avise o responsável pelo site.', 404)
      : apiError('NOT_FOUND', NOT_FOUND_MESSAGE, 404)
  if (!KEY_RE.test(key)) return withCors(formUnavailable())

  // Limite por chave + IP (formulário público) e por chave no total.
  const [perIp, perKey] = await Promise.all([
    checkRateLimitKey(`inbound:${key}:${clientIp(request)}`, INBOUND_RATE_LIMIT),
    checkRateLimitKey(`inbound:${key}`, { limit: INBOUND_RATE_LIMIT.limit * 10, windowMs: INBOUND_RATE_LIMIT.windowMs }),
  ])
  if (!perIp.success || !perKey.success) {
    const retry = Math.max(perIp.retryAfter ?? 0, perKey.retryAfter ?? 0, 1)
    if (browserForm) {
      const page = htmlPage('Muitos envios agora', 'Recebemos muitos envios ao mesmo tempo. Espere alguns segundos e envie de novo.', 429)
      page.headers.set('Retry-After', String(retry))
      return withCors(page)
    }
    return withCors(
      apiError('RATE_LIMITED', 'Muitas requisições para este webhook. Tente de novo em instantes.', 429, undefined, {
        'Retry-After': String(retry),
      })
    )
  }

  const supabase = createServiceClient()
  const { data: found } = await supabase
    .from('inbound_webhooks')
    .select(`${CONFIG_COLUMNS}, webhook_key, is_active`)
    .eq('webhook_key', key)
    .maybeSingle()

  if (!found || !sameKey(found.webhook_key, key) || !found.is_active) {
    return withCors(formUnavailable())
  }
  const config: InboundWebhookConfig = {
    id: found.id,
    workspace_id: found.workspace_id,
    name: found.name,
    pipeline_id: found.pipeline_id,
    default_stage_id: found.default_stage_id,
    default_owner_id: found.default_owner_id,
    default_tags: found.default_tags,
    default_product: found.default_product,
    field_map: found.field_map,
  }

  const contentType = request.headers.get('content-type') ?? ''
  const wantsHtml = (request.headers.get('accept') ?? '').toLowerCase().includes('text/html')
  const url = new URL(request.url)
  const query: Record<string, string> = {}
  url.searchParams.forEach((v, k) => {
    if (!(k in query)) query[k] = v
  })

  const read = await readBody(request, contentType)
  if (!read.ok) {
    await recordUnreadableSubmission(supabase, config, contentType, read.message, read.rawText)
    if (browserForm) {
      return withCors(
        read.tooLarge
          ? htmlPage('Respostas grandes demais', 'As respostas passam do tamanho permitido. Encurte os textos e envie de novo.', 413)
          : htmlPage('Não foi possível enviar', 'Não conseguimos ler as respostas deste formulário. Avise o responsável pelo site.', 400)
      )
    }
    return withCors(
      read.tooLarge
        ? apiError('PAYLOAD_TOO_LARGE', read.message, 413)
        : apiError('VALIDATION_ERROR', read.message, 400)
    )
  }

  // Reenvio automático do mesmo corpo: devolve o resultado anterior sem guardar de novo.
  const duplicate = await findRecentDuplicate(supabase, config.id, read.hash)
  if (duplicate) return withCors(jsonResponse(duplicate))

  // "_redirect" é instrução da página, não resposta do formulário.
  let payload = read.body.payload
  let redirectValue: unknown = query._redirect
  delete query._redirect
  if (typeof payload === 'object' && payload !== null && !Array.isArray(payload) && '_redirect' in payload) {
    const copy: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(payload)) {
      if (k === '_redirect') redirectValue = v
      else copy[k] = v
    }
    payload = copy
  }

  const outcome = await processFormSubmission({
    supabase,
    config,
    contentType,
    payload,
    files: read.body.files,
    query,
    bodyHash: read.hash,
  })

  // Formulário HTML enviado pelo navegador: volta para a página do cliente ou mostra um aviso.
  if (read.body.isHtmlForm && wantsHtml) {
    const target = safeRedirect(redirectValue, request)
    // Limite do plano: as respostas ficaram guardadas; para o visitante, deu certo
    // ("tente de novo" não resolveria). O dono é avisado no sino.
    const visitorOk = !outcome.error || outcome.status === 'limite_do_plano'
    if (visitorOk && target) {
      return withCors(new NextResponse(null, { status: 303, headers: { Location: target } }))
    }
    return withCors(
      !visitorOk
        ? htmlPage('Não foi possível enviar', 'Houve um problema ao receber suas respostas. Tente de novo em instantes.', outcome.httpStatus)
        : htmlPage('Recebemos suas respostas', 'Obrigado! Você já pode fechar esta página.', 200)
    )
  }

  return withCors(jsonResponse(outcome))
}
