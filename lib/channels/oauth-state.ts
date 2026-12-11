import { createHash, createHmac, randomBytes, timingSafeEqual } from 'crypto'

/** Comparação em tempo constante (resumos do mesmo tamanho, sem revelar o tamanho). */
function safeEqual(a: string, b: string) {
  const left = createHash('sha256').update(a).digest()
  const right = createHash('sha256').update(b).digest()
  return timingSafeEqual(left, right) && a.length === b.length
}

/**
 * "state" do OAuth amarrado a um cookie httpOnly assinado.
 * O state que vai para a Meta é só um número aleatório; quem iniciou o fluxo
 * (usuário e workspace) fica no cookie, assinado com HMAC. No retorno, o state
 * precisa bater com o cookie, a assinatura precisa ser válida e o prazo não pode
 * ter passado. Assim ninguém consegue ligar a conta dele ao workspace de outro.
 */

export const OAUTH_STATE_TTL_SECONDS = 10 * 60
export const INSTAGRAM_STATE_COOKIE = 'pf_ig_oauth'

export type OAuthStatePayload = {
  nonce: string
  workspaceId: string
  userId: string
  issuedAt: number
}

function sign(data: string, secret: string) {
  return createHmac('sha256', secret).update(data).digest('base64url')
}

export function createOAuthState(
  input: { workspaceId: string; userId: string },
  secret: string
): { state: string; cookieValue: string } {
  const payload: OAuthStatePayload = {
    nonce: randomBytes(24).toString('base64url'),
    workspaceId: input.workspaceId,
    userId: input.userId,
    issuedAt: Date.now(),
  }
  const data = Buffer.from(JSON.stringify(payload)).toString('base64url')
  return { state: payload.nonce, cookieValue: `${data}.${sign(data, secret)}` }
}

/** Confere cookie + state. Devolve o payload só se tudo bater. */
export function verifyOAuthState(
  cookieValue: string | null | undefined,
  state: string | null | undefined,
  secret: string,
  now: number = Date.now()
): OAuthStatePayload | null {
  if (!cookieValue || !state) return null
  const dot = cookieValue.indexOf('.')
  if (dot <= 0) return null
  const data = cookieValue.slice(0, dot)
  const signature = cookieValue.slice(dot + 1)
  if (!safeEqual(signature, sign(data, secret))) return null

  let parsed: unknown
  try {
    parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'))
  } catch {
    return null
  }
  if (!parsed || typeof parsed !== 'object') return null
  const { nonce, workspaceId, userId, issuedAt } = parsed as Record<string, unknown>
  if (
    typeof nonce !== 'string' ||
    typeof workspaceId !== 'string' ||
    typeof userId !== 'string' ||
    typeof issuedAt !== 'number'
  ) {
    return null
  }
  if (!safeEqual(nonce, state)) return null
  const age = now - issuedAt
  if (age < 0 || age > OAUTH_STATE_TTL_SECONDS * 1000) return null
  return { nonce, workspaceId, userId, issuedAt }
}
