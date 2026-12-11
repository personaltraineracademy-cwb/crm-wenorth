/**
 * Roda uma tarefa depois que a resposta já foi enviada (ex.: entregar webhooks).
 *
 * Em hospedagem serverless (Vercel) a função é congelada assim que responde,
 * e uma promessa solta pode ser cortada no meio. A plataforma oferece
 * `waitUntil` no contexto da requisição para manter a função viva até a
 * tarefa terminar; aqui ele é usado quando existe. Fora da Vercel (servidor
 * Node comum) a promessa simplesmente continua rodando no processo.
 */

type RequestContext = { waitUntil?: (promise: Promise<unknown>) => void }
type RequestContextStore = { get?: () => RequestContext | undefined }

const REQUEST_CONTEXT = Symbol.for('@vercel/request-context')

function getWaitUntil(): ((promise: Promise<unknown>) => void) | null {
  const store = (globalThis as { [REQUEST_CONTEXT]?: RequestContextStore })[REQUEST_CONTEXT]
  const waitUntil = store?.get?.()?.waitUntil
  return typeof waitUntil === 'function' ? waitUntil : null
}

export function runInBackground(task: Promise<unknown>, label = 'tarefa em segundo plano'): void {
  const guarded = task.catch((err: unknown) => {
    console.error(`[background] ${label}:`, err instanceof Error ? err.message : err)
  })

  try {
    getWaitUntil()?.(guarded)
  } catch {
    // Sem contexto de requisição: a promessa segue rodando normalmente.
  }
}
