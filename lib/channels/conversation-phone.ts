/**
 * Telefone (só dígitos) de uma conversa de WhatsApp, para mostrar na tela.
 * No WhatsApp por QR code o identificador pode ser um LID ("123...@lid"), que
 * não é telefone: nesse caso devolve null.
 */
export function conversationPhoneDigits(conversation: { provider: string; provider_thread_id: string }): string | null {
  if (!conversation.provider.includes('whatsapp')) return null
  if (conversation.provider_thread_id.includes('@')) return null
  const digits = conversation.provider_thread_id.replace(/\D/g, '')
  return digits.length >= 8 ? digits : null
}
