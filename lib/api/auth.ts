import { createHash } from 'crypto'
import { createServiceClient } from '@/lib/supabase/service'

export interface TokenContext {
  workspaceId: string
  scopes: string[]
  tokenId: string
  /** Admin que criou o token. Usado como autor no histórico e em "concluída por". */
  createdBy: string
}

/** Hash guardado no banco. O token em claro nunca é gravado. */
export function hashApiToken(rawToken: string): string {
  return createHash('sha256').update(rawToken).digest('hex')
}

/** Lê "Authorization: Bearer <token>" (o esquema não diferencia maiúsculas, como manda o padrão HTTP). */
export function readBearerToken(request: Request): string | null {
  const header = request.headers.get('Authorization') ?? request.headers.get('authorization')
  if (!header) return null
  const match = /^bearer\s+(\S+)\s*$/i.exec(header)
  if (!match) return null
  const token = match[1]
  // Tokens do WeNorth CRM: "pf_" + 43 caracteres base64url. Rejeita lixo sem ir ao banco.
  if (token.length < 10 || token.length > 200) return null
  return token
}

/**
 * Valida o token da requisição. Devolve null (→ 401) quando o token:
 * não existe, foi revogado, venceu, ou quando quem o criou não é mais
 * administrador do workspace (tokens de API são só de admin).
 */
export async function validateToken(request: Request): Promise<TokenContext | null> {
  const rawToken = readBearerToken(request)
  if (!rawToken) return null

  const supabase = createServiceClient()

  const { data: token, error } = await supabase
    .from('api_tokens')
    .select('id, workspace_id, created_by, scopes, revoked_at, expires_at')
    .eq('token_hash', hashApiToken(rawToken))
    .maybeSingle()

  if (error || !token) return null
  if (token.revoked_at) return null
  if (token.expires_at && new Date(token.expires_at).getTime() <= Date.now()) return null

  const { data: member } = await supabase
    .from('workspace_members')
    .select('role')
    .eq('workspace_id', token.workspace_id)
    .eq('user_id', token.created_by)
    .maybeSingle()

  if (member?.role !== 'admin') return null

  // Atualiza "último uso" sem segurar a resposta.
  void supabase
    .from('api_tokens')
    .update({ last_used_at: new Date().toISOString() })
    .eq('id', token.id)
    .then(({ error: updateError }) => {
      if (updateError) console.error('[api] falha ao registrar último uso do token:', updateError.message)
    })

  return {
    workspaceId: token.workspace_id,
    scopes: token.scopes ?? [],
    tokenId: token.id,
    createdBy: token.created_by,
  }
}
