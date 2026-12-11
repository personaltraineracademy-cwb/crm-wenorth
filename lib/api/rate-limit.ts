/**
 * Limite de requisições da API pública.
 *
 * Regra: 7 requisições por segundo por token (e 30 por minuto por chave de
 * webhook de entrada, que é público).
 *
 * Com Upstash configurado (UPSTASH_REDIS_REST_URL e UPSTASH_REDIS_REST_TOKEN)
 * o limite vale entre todas as instâncias do servidor. Sem Upstash, ou se o
 * Upstash falhar, vale o limite em memória desta instância: nunca liberamos
 * tudo e nunca derrubamos a API com erro 500 por causa do contador.
 */

export interface RateLimitRule {
  /** Quantas requisições cabem na janela. */
  limit: number
  /** Tamanho da janela em milissegundos. */
  windowMs: number
}

export interface RateLimitResult {
  success: boolean
  remaining?: number
  /** Segundos até poder tentar de novo (só quando success = false). */
  retryAfter?: number
}

export const TOKEN_RATE_LIMIT: RateLimitRule = { limit: 7, windowMs: 1_000 }
export const INBOUND_RATE_LIMIT: RateLimitRule = { limit: 30, windowMs: 60_000 }
/** Senhas erradas no login: 5 em 15 minutos por e-mail + IP. */
export const LOGIN_FAILURE_LIMIT: RateLimitRule = { limit: 5, windowMs: 15 * 60_000 }

const hasUpstash =
  typeof process !== 'undefined' &&
  !!process.env.UPSTASH_REDIS_REST_URL &&
  !!process.env.UPSTASH_REDIS_REST_TOKEN

type UpstashLimiter = {
  limit: (key: string) => Promise<{ success: boolean; remaining: number; reset: number }>
  getRemaining: (key: string) => Promise<{ remaining: number; reset: number }>
  resetUsedTokens: (key: string) => Promise<void>
}

const upstashLimiters = new Map<string, UpstashLimiter>()
let warnedMissingUpstash = false

async function getUpstashLimiter(rule: RateLimitRule): Promise<UpstashLimiter | null> {
  if (!hasUpstash) {
    if (!warnedMissingUpstash && process.env.NODE_ENV === 'production') {
      warnedMissingUpstash = true
      console.warn('[rate-limit] Upstash não configurado: usando limite em memória (por instância).')
    }
    return null
  }
  const cacheKey = `${rule.limit}/${rule.windowMs}`
  const cached = upstashLimiters.get(cacheKey)
  if (cached) return cached

  const { Ratelimit } = await import('@upstash/ratelimit')
  const { Redis } = await import('@upstash/redis')

  const redis = new Redis({
    url: process.env.UPSTASH_REDIS_REST_URL ?? '',
    token: process.env.UPSTASH_REDIS_REST_TOKEN ?? '',
  })

  const limiter = new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(rule.limit, `${rule.windowMs} ms` as `${number} ms`),
    analytics: false,
    prefix: `pf_ratelimit_${rule.limit}_${rule.windowMs}`,
  })
  upstashLimiters.set(cacheKey, limiter)
  return limiter
}

// ─── Reserva em memória (janela deslizante simples) ──────────────────────────

const MEMORY_MAX_KEYS = 10_000
const memoryHits = new Map<string, number[]>()

export function checkMemoryRateLimit(key: string, rule: RateLimitRule, now: number = Date.now()): RateLimitResult {
  const windowStart = now - rule.windowMs
  const hits = (memoryHits.get(key) ?? []).filter((t) => t > windowStart)

  if (hits.length >= rule.limit) {
    memoryHits.set(key, hits)
    const oldest = hits[0] ?? now
    return { success: false, remaining: 0, retryAfter: Math.max(1, Math.ceil((oldest + rule.windowMs - now) / 1000)) }
  }

  hits.push(now)
  memoryHits.set(key, hits)

  // Não deixa o mapa crescer sem fim: descarta as chaves mais antigas.
  if (memoryHits.size > MEMORY_MAX_KEYS) {
    const excess = memoryHits.size - MEMORY_MAX_KEYS
    Array.from(memoryHits.keys())
      .slice(0, excess)
      .forEach((k) => memoryHits.delete(k))
  }

  return { success: true, remaining: rule.limit - hits.length }
}

/** Como `checkMemoryRateLimit`, mas só consulta: não conta uma tentativa. */
export function peekMemoryRateLimit(key: string, rule: RateLimitRule, now: number = Date.now()): RateLimitResult {
  const windowStart = now - rule.windowMs
  const hits = (memoryHits.get(key) ?? []).filter((t) => t > windowStart)
  if (hits.length) memoryHits.set(key, hits)
  else memoryHits.delete(key)

  if (hits.length >= rule.limit) {
    const oldest = hits[0] ?? now
    return { success: false, remaining: 0, retryAfter: Math.max(1, Math.ceil((oldest + rule.windowMs - now) / 1000)) }
  }
  return { success: true, remaining: rule.limit - hits.length }
}

/**
 * Consulta o limite de uma chave SEM contar uma tentativa. Serve para limites
 * que contam só as falhas (ex.: senha errada no login): consulta antes de
 * tentar, e chama `checkRateLimitKey` só quando a tentativa falha.
 */
export async function peekRateLimitKey(key: string, rule: RateLimitRule): Promise<RateLimitResult> {
  try {
    const rl = await getUpstashLimiter(rule)
    if (rl) {
      const state = await rl.getRemaining(key)
      if (state.remaining > 0) return { success: true, remaining: state.remaining }
      return { success: false, remaining: 0, retryAfter: Math.max(1, Math.ceil((state.reset - Date.now()) / 1000)) }
    }
  } catch (err) {
    console.error('[rate-limit] Upstash indisponível, usando limite em memória:', err instanceof Error ? err.message : err)
  }
  return peekMemoryRateLimit(key, rule)
}

/** Zera a contagem de uma chave (ex.: depois de um login certo). Nunca lança. */
export async function resetRateLimitKey(key: string, rule: RateLimitRule): Promise<void> {
  memoryHits.delete(key)
  try {
    const rl = await getUpstashLimiter(rule)
    if (rl) await rl.resetUsedTokens(key)
  } catch (err) {
    console.error('[rate-limit] não foi possível zerar a contagem:', err instanceof Error ? err.message : err)
  }
}

/** Confere o limite para uma chave qualquer (token, webhook de entrada + IP...). */
export async function checkRateLimitKey(key: string, rule: RateLimitRule = TOKEN_RATE_LIMIT): Promise<RateLimitResult> {
  try {
    const rl = await getUpstashLimiter(rule)
    if (rl) {
      const result = await rl.limit(key)
      if (result.success) return { success: true, remaining: result.remaining }
      return { success: false, remaining: 0, retryAfter: Math.max(1, Math.ceil((result.reset - Date.now()) / 1000)) }
    }
  } catch (err) {
    console.error('[rate-limit] Upstash indisponível, usando limite em memória:', err instanceof Error ? err.message : err)
  }
  return checkMemoryRateLimit(key, rule)
}

/** Limite padrão da API: por token. */
export async function checkRateLimit(tokenId: string): Promise<RateLimitResult> {
  return checkRateLimitKey(`token:${tokenId}`, TOKEN_RATE_LIMIT)
}
