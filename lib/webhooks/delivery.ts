import { request as httpsRequest } from 'https'
import { lookup as dnsLookup, type LookupAddress } from 'dns'
import { createHmac } from 'crypto'
import type { LookupFunction } from 'net'
import { checkWebhookUrlSyntax, isBlockedAddress } from './url-safety'

/**
 * Um envio HTTP de webhook, com as travas de segurança:
 *  - só https; o IP é conferido NO MOMENTO DA CONEXÃO (protege contra DNS que
 *    muda entre o cadastro e o envio);
 *  - não segue redirecionamento (3xx conta como falha);
 *  - tempo limite curto;
 *  - lê no máximo 16 KB da resposta e descarta o resto.
 */

export const DELIVERY_TIMEOUT_MS = 10_000
const MAX_RESPONSE_BYTES = 16 * 1024
export const USER_AGENT = 'WeNorth-CRM-Webhooks/1.0'

export interface DeliveryResult {
  /** Status HTTP recebido, ou null se não houve resposta. */
  status: number | null
  ok: boolean
  error: string | null
  durationMs: number
}

class BlockedAddressError extends Error {
  code = 'EBLOCKEDADDRESS'
}

/** dns.lookup que recusa IP interno. Usado pelo próprio socket antes de conectar. */
const safeLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) {
      callback(err, '', 4)
      return
    }
    const list: LookupAddress[] = Array.isArray(addresses) ? addresses : []
    if (list.length === 0 || list.some((a) => isBlockedAddress(a.address))) {
      callback(new BlockedAddressError('Destino em rede interna bloqueado.'), '', 4)
      return
    }
    if (options.all) {
      ;(callback as (e: NodeJS.ErrnoException | null, a: LookupAddress[]) => void)(null, list)
    } else {
      callback(null, list[0].address, list[0].family)
    }
  })
}

export function signPayload(secret: string, body: string): string {
  return createHmac('sha256', secret).update(body).digest('hex')
}

function describeError(err: unknown): string {
  if (err instanceof BlockedAddressError) return 'Destino em rede interna bloqueado.'
  const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code: unknown }).code) : ''
  switch (code) {
    case 'ENOTFOUND':
    case 'EAI_AGAIN':
      return 'Servidor de destino não encontrado (DNS).'
    case 'ECONNREFUSED':
      return 'Conexão recusada pelo destino.'
    case 'ECONNRESET':
      return 'O destino encerrou a conexão.'
    case 'ETIMEDOUT':
    case 'TIMEOUT':
      return 'O destino não respondeu a tempo.'
    case 'CERT_HAS_EXPIRED':
    case 'DEPTH_ZERO_SELF_SIGNED_CERT':
    case 'SELF_SIGNED_CERT_IN_CHAIN':
    case 'UNABLE_TO_VERIFY_LEAF_SIGNATURE':
    case 'ERR_TLS_CERT_ALTNAME_INVALID':
      return 'Certificado HTTPS do destino inválido.'
    default:
      return 'Falha de conexão com o destino.'
  }
}

/** Faz um POST assinado. Nunca lança erro: devolve o resultado. */
export function deliverOnce(params: {
  url: string
  secret: string
  body: string
  event: string
  deliveryId: string
  timeoutMs?: number
}): Promise<DeliveryResult> {
  const started = Date.now()
  const syntax = checkWebhookUrlSyntax(params.url)
  if (!syntax.ok) {
    return Promise.resolve({ status: null, ok: false, error: syntax.error, durationMs: 0 })
  }
  const url = syntax.url
  const timeoutMs = params.timeoutMs ?? DELIVERY_TIMEOUT_MS
  const signature = signPayload(params.secret, params.body)

  return new Promise<DeliveryResult>((resolve) => {
    let settled = false
    const finish = (result: Omit<DeliveryResult, 'durationMs'>) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve({ ...result, durationMs: Date.now() - started })
    }

    const req = httpsRequest(
      url,
      {
        method: 'POST',
        lookup: safeLookup,
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(params.body),
          'User-Agent': USER_AGENT,
          'X-CRM-Event': params.event,
          'X-CRM-Signature': `sha256=${signature}`,
          'X-CRM-Delivery-ID': params.deliveryId,
        },
      },
      (res) => {
        const status = res.statusCode ?? null
        let received = 0
        res.on('data', (chunk: Buffer) => {
          received += chunk.length
          if (received > MAX_RESPONSE_BYTES) res.destroy()
        })
        const done = () => {
          const isOk = status !== null && status >= 200 && status < 300
          let error: string | null = null
          if (!isOk) {
            error = status !== null && status >= 300 && status < 400
              ? `O destino respondeu com redirecionamento (${status}); redirecionamentos não são seguidos.`
              : `O destino respondeu com status ${status ?? 'desconhecido'}.`
          }
          finish({ status, ok: isOk, error })
        }
        res.on('end', done)
        res.on('close', done)
        res.on('error', done)
      }
    )

    const timer = setTimeout(() => {
      req.destroy()
      finish({ status: null, ok: false, error: 'O destino não respondeu a tempo.' })
    }, timeoutMs)

    req.on('error', (err) => finish({ status: null, ok: false, error: describeError(err) }))
    req.end(params.body)
  })
}
