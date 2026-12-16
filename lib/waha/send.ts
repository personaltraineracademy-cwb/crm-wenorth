/**
 * Apoio ao envio pelo WhatsApp por QR code (WAHA): para onde mandar e como
 * explicar uma falha para quem está atendendo.
 */
import type { Conversation } from '@/types/supabase'
import { WahaError } from './client'
import { normalizeWahaChatId, wahaChatKind } from './payload'

/**
 * Endereço do chat para responder. Usa o que o próprio WhatsApp informou por
 * último (telefone ou LID); sem isso, monta a partir do telefone da conversa.
 */
export function wahaChatIdOf(conversation: Pick<Conversation, 'provider_contact_ref' | 'provider_thread_id'>): string | null {
  const ref = normalizeWahaChatId(conversation.provider_contact_ref)
  if (ref) {
    const kind = wahaChatKind(ref)
    if (kind === 'phone' || kind === 'lid') return ref
  }
  const thread = conversation.provider_thread_id
  if (/^\d{8,15}$/.test(thread)) return `${thread}@c.us`
  const asChat = normalizeWahaChatId(thread)
  return asChat && wahaChatKind(asChat) === 'lid' ? asChat : null
}

/** Telefone (só dígitos) da conversa, quando o WhatsApp informou; LID não é telefone. */
export function wahaConversationPhone(conversation: Pick<Conversation, 'provider_thread_id'>): string | null {
  return /^\d{8,15}$/.test(conversation.provider_thread_id) ? conversation.provider_thread_id : null
}

export const WAHA_DISCONNECTED_MESSAGE =
  'O WhatsApp está desconectado. Peça a um administrador para reconectar em Configurações → Canais.'

/** Mensagem em português para uma falha do WAHA, sem expor detalhe técnico. */
/**
 * Erro de envio. Se o prazo acabou sem resposta, a mensagem pode ter saído
 * mesmo assim: pedir "tente de novo" faria o cliente receber duas vezes. Se ela
 * saiu, aparece sozinha na conversa em instantes (o WAHA avisa o envio).
 */
export function describeWahaSendFailure(error: unknown, fallback: string): string {
  if (error instanceof WahaError && error.timedOut) {
    return 'O WhatsApp demorou para confirmar o envio e ele pode ter saído. Espere um minuto: se a mensagem aparecer na conversa, não envie de novo.'
  }
  return describeWahaFailure(error, fallback)
}

export function describeWahaFailure(error: unknown, fallback: string): string {
  if (!(error instanceof WahaError)) return fallback
  switch (error.code) {
    case 'not_configured':
      return 'O WhatsApp por QR code não está disponível neste ambiente.'
    case 'unreachable':
      return 'O servidor do WhatsApp não respondeu. Tente de novo em instantes.'
    case 'unauthorized':
      return 'O CRM não conseguiu se autenticar no servidor do WhatsApp. Avise um administrador.'
    case 'session_not_ready':
    case 'not_found':
      return WAHA_DISCONNECTED_MESSAGE
    case 'restricted':
      return 'O WhatsApp limitou por um tempo os envios deste número (proteção contra spam). Aguarde algumas horas antes de tentar de novo.'
    case 'too_large':
      return 'Arquivo grande demais para o WhatsApp.'
    default:
      return fallback
  }
}
