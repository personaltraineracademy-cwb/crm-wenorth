import { BlockList, isIP } from 'net'
import { lookup } from 'dns/promises'

/**
 * Proteção contra SSRF nos webhooks de saída.
 *
 * Regras: só https, sem usuário/senha na URL, e o destino (o nome resolvido no
 * DNS, não só o texto da URL) não pode ser rede interna, loopback, link-local,
 * metadados de nuvem nem faixa reservada. A checagem roda no cadastro E em cada
 * envio (ver delivery.ts, que confere de novo o IP no momento da conexão).
 */

const blocked = new BlockList()

// IPv4
blocked.addSubnet('0.0.0.0', 8, 'ipv4')        // "esta rede"
blocked.addSubnet('10.0.0.0', 8, 'ipv4')       // privada
blocked.addSubnet('100.64.0.0', 10, 'ipv4')    // CGNAT
blocked.addSubnet('127.0.0.0', 8, 'ipv4')      // loopback
blocked.addSubnet('169.254.0.0', 16, 'ipv4')   // link-local / metadados de nuvem
blocked.addSubnet('172.16.0.0', 12, 'ipv4')    // privada
blocked.addSubnet('192.0.0.0', 24, 'ipv4')     // reservada IETF
blocked.addSubnet('192.0.2.0', 24, 'ipv4')     // documentação
blocked.addSubnet('192.88.99.0', 24, 'ipv4')   // 6to4 relay
blocked.addSubnet('192.168.0.0', 16, 'ipv4')   // privada
blocked.addSubnet('198.18.0.0', 15, 'ipv4')    // testes de rede
blocked.addSubnet('198.51.100.0', 24, 'ipv4')  // documentação
blocked.addSubnet('203.0.113.0', 24, 'ipv4')   // documentação
blocked.addSubnet('224.0.0.0', 4, 'ipv4')      // multicast
blocked.addSubnet('240.0.0.0', 4, 'ipv4')      // reservada + broadcast

// IPv6
blocked.addAddress('::', 'ipv6')               // não especificado
blocked.addAddress('::1', 'ipv6')              // loopback
blocked.addSubnet('64:ff9b:1::', 48, 'ipv6')   // tradução local
blocked.addSubnet('100::', 64, 'ipv6')         // descarte
blocked.addSubnet('2001:db8::', 32, 'ipv6')    // documentação
blocked.addSubnet('fc00::', 7, 'ipv6')         // privada (ULA)
blocked.addSubnet('fe80::', 10, 'ipv6')        // link-local
blocked.addSubnet('fec0::', 10, 'ipv6')        // site-local (obsoleta)
blocked.addSubnet('ff00::', 8, 'ipv6')         // multicast

/** IPv4 escondido dentro de um IPv6 (::ffff:a.b.c.d, ::a.b.c.d, 64:ff9b::a.b.c.d, 2002:xxxx:xxxx::). */
function embeddedIpv4(address: string): string | null {
  const lower = address.toLowerCase()
  const dotted = /^(?:::ffff:|::|64:ff9b::)(\d{1,3}(?:\.\d{1,3}){3})$/.exec(lower)
  if (dotted) return dotted[1]
  const hexMapped = /^(?:::ffff:|64:ff9b::)([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(lower)
  if (hexMapped) return hexPairToIpv4(hexMapped[1], hexMapped[2])
  const sixToFour = /^2002:([0-9a-f]{1,4}):([0-9a-f]{1,4}):/.exec(lower)
  if (sixToFour) return hexPairToIpv4(sixToFour[1], sixToFour[2])
  return null
}

function hexPairToIpv4(hi: string, lo: string): string {
  const a = parseInt(hi, 16)
  const b = parseInt(lo, 16)
  return `${a >> 8}.${a & 255}.${b >> 8}.${b & 255}`
}

/** true quando o IP não pode receber webhook (interno, reservado ou inválido). */
export function isBlockedAddress(address: string): boolean {
  const clean = address.replace(/^\[|\]$/g, '').split('%')[0]
  const family = isIP(clean)
  if (family === 4) return blocked.check(clean, 'ipv4')
  if (family === 6) {
    const v4 = embeddedIpv4(clean)
    if (v4) return isIP(v4) !== 4 || blocked.check(v4, 'ipv4')
    return blocked.check(clean, 'ipv6')
  }
  return true
}

const BLOCKED_HOST_SUFFIXES = ['.localhost', '.local', '.internal', '.localdomain', '.home.arpa', '.lan']

export type UrlCheck = { ok: true; url: URL } | { ok: false; error: string }

/** Checagem só do texto da URL (sem DNS). Usada também no navegador para avisar cedo. */
export function checkWebhookUrlSyntax(raw: string): UrlCheck {
  const value = raw.trim()
  if (!value) return { ok: false, error: 'Informe a URL do webhook.' }
  if (value.length > 2000) return { ok: false, error: 'A URL é longa demais.' }

  let url: URL
  try {
    url = new URL(value)
  } catch {
    return { ok: false, error: 'URL inválida. Use o endereço completo, começando com https://.' }
  }

  if (url.protocol !== 'https:') return { ok: false, error: 'A URL do webhook precisa usar https://.' }
  if (url.username || url.password) return { ok: false, error: 'A URL não pode conter usuário e senha.' }

  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '')
  if (!host) return { ok: false, error: 'URL sem endereço de servidor.' }
  if (host === 'localhost' || BLOCKED_HOST_SUFFIXES.some((s) => host.endsWith(s))) {
    return { ok: false, error: 'A URL aponta para um endereço interno e não pode receber webhooks.' }
  }
  if (isIP(host)) {
    if (isBlockedAddress(host)) {
      return { ok: false, error: 'A URL aponta para um endereço interno e não pode receber webhooks.' }
    }
  } else if (!host.includes('.')) {
    return { ok: false, error: 'Use um domínio público completo (ex.: hooks.exemplo.com).' }
  }

  return { ok: true, url }
}

/** Resolve o DNS e confere todos os IPs. Usada no cadastro e antes de cada envio. */
export async function validateWebhookUrl(raw: string): Promise<UrlCheck> {
  const syntax = checkWebhookUrlSyntax(raw)
  if (!syntax.ok) return syntax

  const host = syntax.url.hostname.replace(/^\[|\]$/g, '')
  if (isIP(host)) return syntax

  let addresses: { address: string }[]
  try {
    addresses = await lookup(host, { all: true, verbatim: true })
  } catch {
    return { ok: false, error: 'Não foi possível encontrar o servidor desta URL (DNS). Confira o endereço.' }
  }
  if (addresses.length === 0) {
    return { ok: false, error: 'Não foi possível encontrar o servidor desta URL (DNS). Confira o endereço.' }
  }
  if (addresses.some((a) => isBlockedAddress(a.address))) {
    return { ok: false, error: 'A URL aponta para um endereço interno e não pode receber webhooks.' }
  }
  return syntax
}
