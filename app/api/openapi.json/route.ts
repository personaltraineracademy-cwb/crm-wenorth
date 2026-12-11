import { buildOpenApi } from '@/lib/docs/openapi'

export const runtime = 'nodejs'

/**
 * Especificação OpenAPI gerada a partir de lib/docs/api-spec.ts (a mesma fonte
 * da página /developers/reference). Não lê mais public/openapi.json, que estava
 * desatualizado.
 */
export async function GET(request: Request) {
  const origin = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/+$/, '') || new URL(request.url).origin
  return Response.json(buildOpenApi(origin), {
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'public, max-age=300',
    },
  })
}
