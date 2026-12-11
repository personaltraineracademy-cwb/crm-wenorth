/** Regras de envio comuns à caixa de entrada e às rotas de anexo. */

export const SESSION_WINDOW_MS = 24 * 60 * 60 * 1000

/** Janela de 24h do WhatsApp: aberta se o contato escreveu há menos de 24h. */
export function isSessionWindowOpen(lastInboundAt: string | null | undefined, now: number = Date.now()) {
  if (!lastInboundAt) return false
  const at = new Date(lastInboundAt).getTime()
  return Number.isFinite(at) && now - at < SESSION_WINDOW_MS
}

function readCode(error: unknown): number | null {
  if (error && typeof error === 'object' && 'code' in error) {
    const code = (error as { code?: unknown }).code
    if (typeof code === 'number') return code
    if (typeof code === 'string' && /^\d+$/.test(code)) return Number(code)
  }
  return null
}

/**
 * Explica em português por que a Meta (WhatsApp/Instagram) recusou o envio.
 * Nunca devolve o texto técnico da Meta.
 */
export function describeSendFailure(error: unknown, fallback: string): string {
  switch (readCode(error)) {
    case 190:
    case 102:
      return 'A conexão com a Meta expirou. Peça a um administrador para reconectar o canal em Configurações → Canais.'
    case 10:
    case 200:
      return 'O canal não tem permissão para enviar mensagens. Peça a um administrador para reconectar o canal.'
    case 131047:
      return 'Fora da janela de 24h. Envie um modelo aprovado para reabrir a conversa.'
    case 131026:
    case 133010:
      return 'Não foi possível entregar: confira se o número usa WhatsApp.'
    case 131030:
      return 'Este número não está liberado para receber mensagens nesta conta de teste da Meta.'
    case 131042:
      return 'A conta de pagamento do WhatsApp Business está com problema. Regularize a cobrança no Meta Business.'
    case 4:
    case 80007:
    case 130429:
    case 131048:
    case 131056:
      return 'Muitas mensagens em pouco tempo. Aguarde alguns minutos e tente de novo.'
    case 132000:
    case 132001:
    case 132012:
      return 'O modelo não pôde ser enviado: confira os campos preenchidos e se ele ainda está aprovado.'
    case 551:
      return 'Este contato não pode receber mensagens agora.'
    default:
      return fallback
  }
}
