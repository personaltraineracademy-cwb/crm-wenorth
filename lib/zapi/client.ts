import { getAppUrl } from '@/lib/app-url'

interface ZApiInstance {
  instanceId: string
  token: string
}

const ZAPI_BASE_URL = 'https://api.z-api.io'
const REQUEST_TIMEOUT_MS = 15_000

/**
 * Simulação só existe em desenvolvimento local, sem credencial da Z-API.
 * Em produção (ou com credencial configurada) nada é inventado.
 */
function isSimulationAllowed() {
  return process.env.NODE_ENV === 'development' && !process.env.ZAPI_CLIENT_TOKEN
}

function isSimulatedInstance(instanceId: string) {
  return instanceId.startsWith('sim_') && isSimulationAllowed()
}

function zapiHeaders(extra: Record<string, string> = {}) {
  const clientToken = process.env.ZAPI_CLIENT_TOKEN
  return { ...(clientToken ? { 'Client-Token': clientToken } : {}), ...extra }
}

function instancePath(instanceId: string, token: string, path: string) {
  return `${ZAPI_BASE_URL}/instances/${encodeURIComponent(instanceId)}/token/${encodeURIComponent(token)}/${path}`
}

/**
 * Cria uma instância na Z-API.
 * A criação automática pela API de parceiro ainda não foi integrada: fora do modo
 * de simulação local, devolve erro claro em vez de uma instância falsa.
 */
export async function createZApiInstance(workspaceId: string): Promise<{ data: ZApiInstance | null; error: string | null }> {
  if (isSimulationAllowed()) {
    return {
      data: { instanceId: `sim_${workspaceId.split('-')[0]}`, token: `sim_token_${Date.now()}` },
      error: null,
    }
  }

  return { data: null, error: 'A conexão por QR Code (Z-API) ainda não está disponível. Use o WhatsApp oficial.' }
}

/** QR Code da instância (imagem em base64). */
export async function getZApiQRCode(instanceId: string, token: string): Promise<{ qrCodeUrl: string | null; error: string | null }> {
  if (isSimulatedInstance(instanceId)) {
    return { qrCodeUrl: 'https://api.qrserver.com/v1/create-qr-code/?size=250x250&data=MockZApiConnection', error: null }
  }
  if (instanceId.startsWith('sim_')) return { qrCodeUrl: null, error: 'Instância de teste não é válida neste ambiente.' }

  try {
    const res = await fetch(instancePath(instanceId, token, 'qr-code/image'), {
      headers: zapiHeaders(),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
    if (!res.ok) return { qrCodeUrl: null, error: 'Não foi possível obter o QR Code da Z-API.' }
    const data = (await res.json()) as { value?: unknown }
    return typeof data.value === 'string'
      ? { qrCodeUrl: data.value, error: null }
      : { qrCodeUrl: null, error: 'A Z-API não devolveu o QR Code.' }
  } catch {
    return { qrCodeUrl: null, error: 'A Z-API não respondeu. Tente de novo.' }
  }
}

/** Status da conexão da instância. */
export async function getZApiStatus(instanceId: string, token: string): Promise<{ connected: boolean; phone?: string; error: string | null }> {
  if (isSimulatedInstance(instanceId)) return { connected: true, phone: '+5511999999999', error: null }
  if (instanceId.startsWith('sim_')) return { connected: false, error: 'Instância de teste não é válida neste ambiente.' }

  try {
    const res = await fetch(instancePath(instanceId, token, 'status'), {
      headers: zapiHeaders(),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
    if (!res.ok) return { connected: false, error: 'Não foi possível consultar a Z-API.' }

    const data = (await res.json()) as { connected?: unknown }
    if (data.connected === true) {
      const profileRes = await fetch(instancePath(instanceId, token, 'profile'), {
        headers: zapiHeaders(),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      })
      const profile = profileRes.ok ? ((await profileRes.json()) as { phone?: unknown }) : {}
      return { connected: true, phone: typeof profile.phone === 'string' ? profile.phone : undefined, error: null }
    }
    return { connected: false, error: null }
  } catch {
    return { connected: false, error: 'A Z-API não respondeu. Tente de novo.' }
  }
}

/**
 * Aponta o webhook "ao receber mensagem" da instância para o WeNorth CRM.
 * A URL leva o segredo da conexão (?s=...), conferido pelo webhook.
 */
export async function setupZApiWebhooks(
  instanceId: string,
  token: string,
  connectionId: string,
  webhookSecret: string
): Promise<{ success: boolean; error: string | null }> {
  if (isSimulatedInstance(instanceId)) return { success: true, error: null }

  const webhookUrl = `${getAppUrl()}/api/webhooks/whatsapp/${connectionId}?s=${encodeURIComponent(webhookSecret)}`

  try {
    const res = await fetch(instancePath(instanceId, token, 'update-webhook-received'), {
      method: 'PUT',
      headers: zapiHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ value: webhookUrl }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
    return res.ok
      ? { success: true, error: null }
      : { success: false, error: 'Não foi possível configurar o recebimento de mensagens na Z-API.' }
  } catch {
    return { success: false, error: 'A Z-API não respondeu. Tente de novo.' }
  }
}

/** Envia texto simples pela Z-API. */
export async function sendZApiMessage(
  instanceId: string,
  token: string,
  phone: string,
  message: string
): Promise<{ messageId?: string; error: string | null }> {
  if (isSimulatedInstance(instanceId)) return { messageId: `sim_msg_${Date.now()}`, error: null }
  if (instanceId.startsWith('sim_')) return { error: 'Este canal é de teste e não envia mensagens. Reconecte o WhatsApp.' }

  try {
    const res = await fetch(instancePath(instanceId, token, 'send-text'), {
      method: 'POST',
      headers: zapiHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ phone, message }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
    if (!res.ok) {
      return {
        error:
          res.status === 401 || res.status === 403
            ? 'A Z-API recusou as credenciais do canal. Peça a um administrador para reconectar.'
            : 'A Z-API não conseguiu enviar a mensagem. Tente de novo.',
      }
    }
    const data = (await res.json()) as { messageId?: unknown; zaapId?: unknown }
    return { messageId: typeof data.messageId === 'string' ? data.messageId : undefined, error: null }
  } catch {
    return { error: 'A Z-API não respondeu. Tente de novo.' }
  }
}
