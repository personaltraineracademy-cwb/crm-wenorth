import { createHash, timingSafeEqual } from 'crypto'

/**
 * Autoriza as rotas de cron pelo cabeçalho "Authorization: Bearer <CRON_SECRET>".
 * Só aceita o CRON_SECRET (nenhum outro segredo serve de senha) e falha fechado
 * quando ele não está configurado. A comparação é em tempo constante.
 */
export function isAuthorizedCronRequest(request: Request): boolean {
  const cronSecret = process.env.CRON_SECRET
  if (!cronSecret) {
    console.error('[cron] CRON_SECRET não configurado: requisição recusada.')
    return false
  }

  const authHeader = request.headers.get('authorization') ?? ''
  const expected = `Bearer ${cronSecret}`

  // Compara os resumos (mesmo tamanho) para não vazar o tamanho do segredo.
  const a = createHash('sha256').update(authHeader).digest()
  const b = createHash('sha256').update(expected).digest()
  return timingSafeEqual(a, b)
}
