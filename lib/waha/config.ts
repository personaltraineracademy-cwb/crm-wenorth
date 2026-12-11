/**
 * Configuração do servidor WAHA (WhatsApp por QR code).
 *
 * Três variáveis de ambiente, todas só do servidor:
 * - WAHA_API_URL: endereço do WAHA (ex.: http://127.0.0.1:3010 ou https://waha.seudominio.com)
 * - WAHA_API_KEY: chave da API do WAHA
 * - WAHA_WEBHOOK_HMAC_KEY: segredo que assina os avisos que o WAHA manda para o CRM
 *
 * Sem as três, o canal aparece como indisponível e nada é chamado.
 */

export type WahaConfig = {
  baseUrl: string
  apiKey: string
  webhookKey: string
}

export function getWahaConfig(): WahaConfig | null {
  const rawUrl = process.env.WAHA_API_URL?.trim()
  const apiKey = process.env.WAHA_API_KEY?.trim()
  const webhookKey = process.env.WAHA_WEBHOOK_HMAC_KEY?.trim()
  if (!rawUrl || !apiKey || !webhookKey) return null

  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    return null
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null

  return { baseUrl: rawUrl.replace(/\/+$/, ''), apiKey, webhookKey }
}

export function isWahaConfigured(): boolean {
  return getWahaConfig() !== null
}

const SESSION_PREFIX = 'pf_'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Nome da sessão no WAHA para um canal do CRM: "pf_" + id do canal sem hífens.
 * O WAHA aceita só letras, números, "-" e "_", com até 54 caracteres.
 */
export function wahaSessionName(connectionId: string): string {
  if (!UUID.test(connectionId)) throw new Error('Id de canal inválido')
  return `${SESSION_PREFIX}${connectionId.replace(/-/g, '').toLowerCase()}`
}

/** Caminho inverso: da sessão do WAHA para o id do canal. Sessão de outro sistema devolve null. */
export function connectionIdFromSession(sessionName: unknown): string | null {
  if (typeof sessionName !== 'string') return null
  const match = /^pf_([0-9a-f]{32})$/.exec(sessionName)
  if (!match) return null
  const hex = match[1]
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}
