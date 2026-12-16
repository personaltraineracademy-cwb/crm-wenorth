import { MEDIA_BUCKET } from '@/lib/channels/media'
import { createClient } from '@/lib/supabase/client'

const GENERIC_ERROR = 'Não foi possível enviar o anexo. Tente de novo.'
const OFFLINE_ERROR = 'Sem conexão. Confira a internet e tente de novo.'

type RouteReply = { error?: string; warning?: string; path?: string; token?: string; contentType?: string }

async function callMediaRoute(conversationId: string, payload: Record<string, unknown>): Promise<RouteReply> {
  let response: Response
  try {
    response = await fetch(`/api/conversations/${conversationId}/media`, {
      body: JSON.stringify(payload),
      headers: { 'Content-Type': 'application/json' },
      method: 'POST',
    })
  } catch {
    throw new Error(OFFLINE_ERROR)
  }

  const detail = (await response.json().catch(() => null)) as RouteReply | null
  if (!response.ok) {
    throw new Error(response.status === 401 ? 'Sua sessão expirou. Entre novamente.' : detail?.error ?? GENERIC_ERROR)
  }
  return detail ?? {}
}

/**
 * Envia um anexo numa conversa do WhatsApp. O arquivo vai direto do navegador
 * para o Storage (sem passar pelo servidor do app) e depois o servidor o envia.
 * Lança um Error com a mensagem para o usuário quando algo falha.
 */
export async function sendConversationAttachment(conversationId: string, file: File, caption: string): Promise<{ warning?: string }> {
  // A legenda vai já no 1º passo para ser conferida antes de subir o arquivo.
  const prepared = await callMediaRoute(conversationId, { step: 'prepare', name: file.name, type: file.type, size: file.size, caption })
  if (!prepared.path || !prepared.token) throw new Error(GENERIC_ERROR)

  let uploadFailed = false
  try {
    const { error } = await createClient()
      .storage.from(MEDIA_BUCKET)
      .uploadToSignedUrl(prepared.path, prepared.token, file, { contentType: prepared.contentType || file.type || undefined })
    uploadFailed = Boolean(error)
  } catch {
    uploadFailed = true
  }
  if (uploadFailed) throw new Error('Não foi possível subir o arquivo. Confira a internet e tente de novo.')

  const sent = await callMediaRoute(conversationId, { step: 'send', path: prepared.path, name: file.name, type: file.type, caption })
  return { warning: sent.warning }
}
