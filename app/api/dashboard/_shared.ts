import { NextResponse } from 'next/server'
import { requireMember } from '@/lib/auth/guards'
import type { ActionErrorCode, ActionResult } from '@/lib/actions/dashboard'

/** Status HTTP para cada tipo de erro devolvido pelas ações do painel. */
const STATUS_BY_CODE: Record<ActionErrorCode, number> = {
  unauthenticated: 401,
  forbidden: 403,
  not_found: 404,
  invalid: 400,
  failed: 500,
}

/** Exige sessão com workspace ativo. Devolve a resposta de erro pronta, se faltar. */
export async function requireSessionResponse(): Promise<NextResponse | null> {
  const guard = await requireMember()
  if (!guard.ok) return NextResponse.json({ error: guard.error }, { status: 401 })
  return null
}

/** Lê o corpo JSON sem derrubar a rota quando ele vem vazio ou quebrado. */
export async function readJsonBody(request: Request): Promise<{ ok: true; body: unknown } | { ok: false; response: NextResponse }> {
  try {
    return { ok: true, body: await request.json() }
  } catch {
    return { ok: false, response: NextResponse.json({ error: 'Corpo da requisição inválido (JSON esperado).' }, { status: 400 }) }
  }
}

export function resultResponse<T extends ActionResult>(result: T, successStatus = 200): NextResponse {
  if (result.error) {
    const status = result.code ? STATUS_BY_CODE[result.code] : 400
    return NextResponse.json({ error: result.error }, { status })
  }
  return NextResponse.json(result, { status: successStatus })
}

export function isRecordBody(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
