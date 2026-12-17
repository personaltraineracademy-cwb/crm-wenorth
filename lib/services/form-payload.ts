/**
 * Respostas de formulário: lê o corpo recebido, transforma em uma lista de
 * respostas (pergunta, resposta), acha os campos do contato e monta a nota.
 *
 * Módulo puro: sem Supabase, sem React. Pode ser testado direto
 * (tests/unit/form-payload.test.mjs).
 */

export type FormFormat = 'typeform' | 'tally' | 'elementor' | 'meta' | 'google' | 'generic'

export interface FormAnswer {
  /** Nome do campo como veio (chave). */
  key: string
  /** Pergunta legível (igual à chave quando o formulário não manda outra). */
  label: string
  /** Resposta em texto; listas viram "a, b". */
  value: string
  /** Dica do tipo da resposta, quando o formulário informa (ex.: Typeform). */
  hint?: 'email' | 'phone'
}

export interface FormFile {
  field: string
  name: string
}

export const MAX_ANSWERS = 300
export const MAX_ANSWER_VALUE = 10_000
const MAX_DEPTH = 6

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

// ─── Leitura do corpo ─────────────────────────────────────────────────────────

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

function decodePart(part: string): string {
  const spaced = part.replace(/\+/g, ' ')
  try {
    return decodeURIComponent(spaced)
  } catch {
    return spaced
  }
}

/** Divide "a[b][]" em ['a', 'b', '']. */
function keyPath(rawKey: string): string[] {
  const head = /^[^[]+/.exec(rawKey)?.[0]
  if (!head) return [rawKey]
  const path = [head]
  const rest = rawKey.slice(head.length)
  const re = /\[([^\]]*)\]/g
  let m: RegExpExecArray | null
  while ((m = re.exec(rest)) !== null) path.push(m[1])
  return path
}

/** Lê "a=1&b[c]=2&d[]=x&e=1&e=2" (urlencoded) em objeto; chaves repetidas viram lista. */
export function parseUrlEncoded(text: string): Record<string, unknown> {
  const root: Record<string, unknown> = {}
  for (const pair of text.split('&')) {
    if (!pair) continue
    const eq = pair.indexOf('=')
    const rawKey = decodePart(eq === -1 ? pair : pair.slice(0, eq))
    const value = eq === -1 ? '' : decodePart(pair.slice(eq + 1))
    if (!rawKey) continue
    const path = keyPath(rawKey)
    if (path.some((p) => DANGEROUS_KEYS.has(p))) continue

    let node: Record<string, unknown> = root
    for (let i = 0; i < path.length; i++) {
      const seg = path[i]
      const last = i === path.length - 1
      if (last) {
        const existing = seg === '' ? undefined : node[seg]
        if (seg === '') {
          // "a[]" no fim: o pai precisa ser lista (tratado no passo anterior)
          break
        }
        if (existing === undefined) node[seg] = value
        else if (Array.isArray(existing)) existing.push(value)
        else node[seg] = [existing, value]
      } else {
        const next = path[i + 1]
        if (next === '' && i + 1 === path.length - 1) {
          const existing = node[seg]
          if (Array.isArray(existing)) existing.push(value)
          else node[seg] = existing === undefined ? [value] : [existing, value]
          break
        }
        const existing = node[seg]
        if (isRecord(existing)) node = existing
        else {
          const fresh: Record<string, unknown> = {}
          node[seg] = fresh
          node = fresh
        }
      }
    }
  }
  return root
}

export type ParsedText = { ok: true; value: unknown; kind: 'json' | 'urlencoded' } | { ok: false }

/** Lê o texto do corpo conforme o Content-Type (text/plain pode ser JSON ou urlencoded). */
export function parseTextBody(text: string, contentType: string): ParsedText {
  const ct = contentType.toLowerCase()
  const trimmed = text.trim()

  const asJson = (): ParsedText => {
    if (!trimmed) return { ok: true, value: {}, kind: 'json' }
    try {
      return { ok: true, value: JSON.parse(trimmed), kind: 'json' }
    } catch {
      return { ok: false }
    }
  }

  if (ct.includes('json')) return asJson()
  if (ct.includes('x-www-form-urlencoded')) return { ok: true, value: parseUrlEncoded(trimmed), kind: 'urlencoded' }

  // text/plain e afins: tenta JSON, depois urlencoded.
  if (!trimmed) return { ok: true, value: {}, kind: 'json' }
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    const json = asJson()
    if (json.ok) return json
  }
  if (trimmed.includes('=')) return { ok: true, value: parseUrlEncoded(trimmed), kind: 'urlencoded' }
  return { ok: false }
}

// ─── Achatar ──────────────────────────────────────────────────────────────────

function clip(text: string): string {
  return text.length > MAX_ANSWER_VALUE ? text.slice(0, MAX_ANSWER_VALUE) : text
}

function scalarText(value: unknown): string | null {
  if (typeof value === 'string') return value.trim()
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  if (typeof value === 'boolean') return value ? 'Sim' : 'Não'
  return null
}

/** Qualquer valor em texto: lista junta com ", "; objeto usa label/text/name ou vira JSON. */
function valueToText(value: unknown, options?: unknown): string {
  const scalar = scalarText(value)
  if (scalar !== null) {
    if (Array.isArray(options)) {
      const hit = options.find((o): o is Record<string, unknown> => isRecord(o) && o.id === scalar)
      if (hit && typeof hit.text === 'string') return hit.text
    }
    return scalar
  }
  if (Array.isArray(value)) {
    return value
      .map((v) => valueToText(v, options))
      .filter((t) => t !== '')
      .join(', ')
  }
  if (isRecord(value)) {
    for (const k of ['label', 'text', 'name', 'url']) {
      const t = scalarText(value[k])
      if (t) return t
    }
    try {
      return JSON.stringify(value)
    } catch {
      return ''
    }
  }
  return ''
}

class Collector {
  readonly answers: FormAnswer[] = []

  push(key: string, label: string, value: string, hint?: 'email' | 'phone'): void {
    const text = value.trim()
    if (!key || !text || this.answers.length >= MAX_ANSWERS) return
    const answer: FormAnswer = { key, label: label || key, value: clip(text) }
    if (hint) answer.hint = hint
    this.answers.push(answer)
  }
}

const QA_LABEL_PROPS = ['label', 'title', 'question', 'pergunta', 'name']
const QA_KEY_PROPS = ['key', 'id', 'ref', 'name']
const QA_VALUE_PROPS = ['value', 'values', 'answer', 'answers', 'response', 'resposta']

function firstString(obj: Record<string, unknown>, props: string[]): string | null {
  for (const p of props) {
    const v = obj[p]
    if (typeof v === 'string' && v.trim()) return v.trim()
  }
  return null
}

function isQuestionList(list: unknown[]): list is Record<string, unknown>[] {
  return (
    list.length > 0 &&
    list.every((el) => isRecord(el) && firstString(el, QA_LABEL_PROPS) !== null && QA_VALUE_PROPS.some((p) => p in el))
  )
}

function emitQuestionList(out: Collector, list: Record<string, unknown>[], prettify: boolean): void {
  for (const el of list) {
    const label = firstString(el, QA_LABEL_PROPS) ?? ''
    const key = firstString(el, QA_KEY_PROPS) ?? label
    const prop = QA_VALUE_PROPS.find((p) => p in el)
    const text = valueToText(prop ? el[prop] : undefined, el.options)
    const shown = prettify && !/\s/.test(label) ? label.replace(/_/g, ' ') : label
    out.push(key, shown, text)
  }
}

function findFieldData(node: unknown, depth = 0): boolean {
  if (depth > MAX_DEPTH) return false
  if (Array.isArray(node)) return node.some((n) => findFieldData(n, depth + 1))
  if (!isRecord(node)) return false
  if (Array.isArray(node.field_data)) return true
  return Object.values(node).some((n) => findFieldData(n, depth + 1))
}

const UNWRAP_TOP_KEYS = new Set(['responses', 'namedvalues', 'form_fields'])

function walkValue(out: Collector, path: string, value: unknown, depth: number, topLevel: boolean): void {
  const scalar = scalarText(value)
  if (scalar !== null) {
    out.push(path, path, scalar)
    return
  }
  if (Array.isArray(value)) {
    if (isQuestionList(value)) {
      emitQuestionList(out, value, path.endsWith('field_data'))
      return
    }
    if (value.every((v) => scalarText(v) !== null)) {
      out.push(path, path, valueToText(value))
      return
    }
    value.forEach((v, i) => walkValue(out, `${path}.${i}`, v, depth + 1, false))
    return
  }
  if (isRecord(value)) {
    if (depth >= MAX_DEPTH) {
      out.push(path, path, valueToText(value))
      return
    }
    if (topLevel && UNWRAP_TOP_KEYS.has(path.toLowerCase())) {
      walkRecord(out, value, '', depth + 1)
      return
    }
    walkRecord(out, value, path, depth + 1)
  }
}

function walkRecord(out: Collector, record: Record<string, unknown>, prefix: string, depth: number): void {
  for (const [k, v] of Object.entries(record)) {
    if (DANGEROUS_KEYS.has(k)) continue
    walkValue(out, prefix ? `${prefix}.${k}` : k, v, depth, depth === 1 && prefix === '')
  }
}

function flattenTypeform(out: Collector, payload: Record<string, unknown>, response: Record<string, unknown>): void {
  const titles = new Map<string, string>()
  const definition = response.definition
  if (isRecord(definition) && Array.isArray(definition.fields)) {
    for (const f of definition.fields) {
      if (!isRecord(f) || typeof f.title !== 'string') continue
      if (typeof f.id === 'string') titles.set(f.id, f.title)
      if (typeof f.ref === 'string' && !titles.has(f.ref)) titles.set(f.ref, f.title)
    }
  }
  for (const a of response.answers as unknown[]) {
    if (!isRecord(a) || !isRecord(a.field)) continue
    const id = typeof a.field.id === 'string' ? a.field.id : ''
    const ref = typeof a.field.ref === 'string' ? a.field.ref : ''
    const key = ref || id
    const type = typeof a.type === 'string' ? a.type : ''
    const raw = a[type]
    let text: string
    if (type === 'choice' && isRecord(raw)) text = scalarText(raw.label) || scalarText(raw.other) || ''
    else if (type === 'choices' && isRecord(raw)) {
      const parts = Array.isArray(raw.labels) ? raw.labels.map((l) => valueToText(l)) : []
      const other = scalarText(raw.other)
      if (other) parts.push(other)
      text = parts.filter((p) => p !== '').join(', ')
    } else text = valueToText(raw)
    const hint = type === 'email' ? 'email' : type === 'phone_number' ? 'phone' : undefined
    out.push(key, titles.get(id) ?? titles.get(ref) ?? key, text, hint)
  }
  if (isRecord(response.hidden)) walkRecord(out, response.hidden, '', 1)
  void payload
}

function elementorLike(payload: Record<string, unknown>): boolean {
  if (isRecord(payload.form_fields)) return true
  const fields = payload.fields
  if (!isRecord(fields)) return false
  const items = Object.values(fields)
  return items.length > 0 && items.every((f) => isRecord(f) && 'value' in f)
}

function flattenElementor(out: Collector, payload: Record<string, unknown>): void {
  const fields = payload.fields
  if (isRecord(fields)) {
    for (const [k, f] of Object.entries(fields)) {
      if (!isRecord(f)) continue
      const key = typeof f.id === 'string' && f.id ? f.id : k
      const title = typeof f.title === 'string' && f.title ? f.title : k
      out.push(key, title, valueToText(f.value))
    }
  }
  if (isRecord(payload.meta)) {
    const page = payload.meta.page_url
    out.push('page_url', 'Page URL', valueToText(isRecord(page) ? page.value : page))
  }
  const rest: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(payload)) if (k !== 'fields' && k !== 'meta') rest[k] = v
  walkRecord(out, rest, '', 1)
}

export interface FlattenResult {
  format: FormFormat
  answers: FormAnswer[]
}

/** Reconhece o formato e devolve a lista de respostas. Nunca lança. */
export function flattenFormPayload(input: unknown, files: FormFile[] = []): FlattenResult {
  const payload = Array.isArray(input) && input.length === 1 && isRecord(input[0]) ? input[0] : input
  const out = new Collector()
  let format: FormFormat = 'generic'

  if (isRecord(payload)) {
    const response = payload.form_response
    const data = payload.data
    if (isRecord(response) && Array.isArray(response.answers)) {
      format = 'typeform'
      flattenTypeform(out, payload, response)
    } else if (isRecord(data) && Array.isArray(data.fields) && isQuestionList(data.fields)) {
      format = 'tally'
      emitQuestionList(out, data.fields, false)
    } else if (elementorLike(payload)) {
      format = 'elementor'
      flattenElementor(out, payload)
    } else {
      if (findFieldData(payload)) format = 'meta'
      else if (isRecord(payload.responses) || Array.isArray(payload.responses) || isRecord(payload.namedValues)) format = 'google'
      walkRecord(out, payload, '', 1)
    }
  } else if (Array.isArray(payload)) {
    walkValue(out, 'itens', payload, 1, false)
  } else {
    const text = scalarText(payload)
    if (text) out.push('corpo', 'Corpo', text)
  }

  for (const f of files) out.push(f.field, f.field, `Arquivo ${f.name} (não armazenado)`)
  return { format, answers: out.answers }
}

// ─── Campos do contato ────────────────────────────────────────────────────────

export const FIELD_MAP_TARGETS: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'name', label: 'Nome' },
  { value: 'first_name', label: 'Primeiro nome' },
  { value: 'last_name', label: 'Sobrenome' },
  { value: 'email', label: 'E-mail' },
  { value: 'phone', label: 'Telefone' },
  { value: 'company_name', label: 'Empresa' },
  { value: 'job_title', label: 'Cargo' },
  { value: 'estimated_value', label: 'Valor estimado' },
  { value: 'product', label: 'Produto' },
  { value: 'notes', label: 'Observações' },
  { value: 'tags', label: 'Etiquetas' },
]

/** Alvos aceitos no mapeamento (os três últimos só por compatibilidade: não aparecem na tela). */
export const FORM_TARGET_FIELDS: readonly string[] = [
  ...FIELD_MAP_TARGETS.map((t) => t.value),
  'pipeline_id',
  'stage_id',
  'owner_id',
]

const CUSTOM_TARGET_RE = /^custom:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i

export function isValidFieldMapTarget(target: string): boolean {
  return FORM_TARGET_FIELDS.includes(target) || CUSTOM_TARGET_RE.test(target)
}

/** Minúsculas, sem acento e sem espaço, "_", "-" ou pontuação. */
export function normalizeKey(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
}

const ALIASES: Record<string, string[]> = {
  name: ['nome', 'name', 'nomecompleto', 'fullname', 'seunome', 'seunomecompleto', 'nomeesobrenome', 'contactname', 'nomedocontato', 'nomedolead', 'nomecliente', 'nomedocliente', 'clientname', 'customername', 'yourname'],
  first_name: ['firstname', 'primeironome', 'fname', 'givenname'],
  last_name: ['lastname', 'sobrenome', 'ultimonome', 'lname', 'surname', 'familyname'],
  email: ['email', 'emailaddress', 'seuemail', 'mail', 'emailprincipal', 'emaildecontato', 'workemail'],
  phone: ['telefone', 'phone', 'celular', 'whatsapp', 'phonenumber', 'fone', 'tel', 'seutelefone', 'seucelular', 'seuwhatsapp', 'telefonecelular', 'mobile', 'mobilephone', 'numerodetelefone', 'numerodewhatsapp', 'wpp', 'zap', 'whatsappnumber', 'telefonewhatsapp', 'fonecelular', 'whats', 'yourphone', 'yourtel', 'yourwhatsapp', 'telwhatsapp'],
  company_name: ['empresa', 'company', 'companyname', 'nomedaempresa', 'organizacao', 'organization', 'suaempresa'],
  job_title: ['cargo', 'jobtitle', 'profissao', 'funcao', 'ocupacao', 'job'],
  estimated_value: ['valor', 'estimatedvalue', 'valorestimado'],
  product: ['produto', 'product'],
  notes: ['mensagem', 'message', 'observacoes', 'observacao', 'comentario', 'comentarios', 'obs', 'notes', 'note', 'comments', 'comment', 'suamensagem', 'yourmessage'],
  tags: ['tags', 'tag', 'etiquetas'],
  pipeline_id: ['pipelineid'],
  stage_id: ['stageid'],
  owner_id: ['ownerid'],
}

const ALIAS_LOOKUP = new Map<string, string>()
for (const [target, list] of Object.entries(ALIASES)) for (const a of list) ALIAS_LOOKUP.set(a, target)

/** Só para a pergunta escrita ("Qual é o seu e-mail?"): procura o trecho dentro do texto. */
const CONTAINS_RULES: Array<[string, RegExp]> = [
  ['name', /(seunome|nomecompleto|qualonome|qualseunome|fullname|yourname)/],
  ['email', /mail/],
  ['phone', /(whatsapp|telefone|celular)/],
]

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function looksValid(target: string, value: string): boolean {
  if (target === 'email') return EMAIL_RE.test(value)
  if (target === 'phone') {
    if (!/^[0-9+()\-.\s]+$/.test(value)) return false
    const digits = value.replace(/\D/g, '').length
    return digits >= 8 && digits <= 15
  }
  return true
}

interface Candidate {
  tier: number
  value: string
}

export interface ContactDetection {
  /** Campos do CRM reconhecidos (valores ainda em texto, sem validar). */
  fields: Record<string, string>
  /** Respostas mapeadas para campos personalizados (alvo "custom:<id>"). */
  custom: Array<{ fieldId: string; value: string; key: string }>
}

export function detectContactFields(answers: FormAnswer[], fieldMap: Record<string, string>): ContactDetection {
  const mapEntries = Object.entries(fieldMap)
    .filter(([, target]) => isValidFieldMapTarget(target))
    .map(([from, target]) => ({ from, norm: normalizeKey(from), target }))

  const candidates = new Map<string, Candidate[]>()
  const custom: ContactDetection['custom'] = []
  const add = (target: string, tier: number, value: string) => {
    const list = candidates.get(target) ?? []
    list.push({ tier, value })
    candidates.set(target, list)
  }

  for (const a of answers) {
    const value = a.value.trim()
    if (!value) continue
    const keyNorm = normalizeKey(a.key)
    const labelNorm = normalizeKey(a.label)

    const mapped =
      mapEntries.find((m) => m.from === a.key || m.from === a.label) ??
      mapEntries.find((m) => m.norm !== '' && (m.norm === keyNorm || m.norm === labelNorm))
    if (mapped) {
      const custom_ = CUSTOM_TARGET_RE.exec(mapped.target)
      if (custom_) custom.push({ fieldId: custom_[1].toLowerCase(), value, key: a.key })
      else add(mapped.target, 0, value)
      continue
    }

    if (a.hint) {
      add(a.hint, 1, value)
      continue
    }

    const lastSegment = normalizeKey(a.key.split('.').pop() ?? '')
    // "tel-123", "email-456" (Contact Form 7): o número no fim não faz parte do nome.
    const exactKey =
      ALIAS_LOOKUP.get(keyNorm) ?? ALIAS_LOOKUP.get(lastSegment) ?? ALIAS_LOOKUP.get(keyNorm.replace(/\d+$/, ''))
    if (exactKey) {
      add(exactKey, 2, value)
      continue
    }
    const exactLabel = ALIAS_LOOKUP.get(labelNorm)
    if (exactLabel) {
      add(exactLabel, 3, value)
      continue
    }
    const rule = CONTAINS_RULES.find(([, re]) => re.test(labelNorm))
    if (rule) {
      add(rule[0], 4, value)
      continue
    }
    // Último recurso: o nome técnico do campo ("telefone_whats_cliente").
    const keyRule = CONTAINS_RULES.find(([, re]) => re.test(keyNorm))
    if (keyRule) add(keyRule[0], 5, value)
  }

  const pick = (target: string): string | undefined => {
    const list = candidates.get(target)
    if (!list || list.length === 0) return undefined
    const mapped = list.find((c) => c.tier === 0)
    if (mapped) return mapped.value
    const valid = list.filter((c) => looksValid(target, c.value))
    const pool = valid.length > 0 ? valid : list
    return pool.reduce((best, c) => (c.tier < best.tier ? c : best)).value
  }

  const fields: Record<string, string> = {}
  for (const target of Object.keys(ALIASES)) {
    if (target === 'first_name' || target === 'last_name') continue
    const v = pick(target)
    if (v !== undefined) fields[target] = v
  }
  if (!fields.name) {
    const joined = [pick('first_name'), pick('last_name')].filter((p): p is string => !!p).join(' ')
    if (joined) fields.name = joined
  }
  return { fields, custom }
}

// ─── Origem (UTMs e página) ───────────────────────────────────────────────────

const TRACKING_ALIASES: Record<string, string> = {
  utmsource: 'utm_source',
  utmmedium: 'utm_medium',
  utmcampaign: 'utm_campaign',
  utmterm: 'utm_term',
  utmcontent: 'utm_content',
  utmplacement: 'utm_placement',
  placement: 'utm_placement',
  utmtrack: 'utm_track',
  gclid: 'gclid',
  gbraid: 'gbraid',
  wbraid: 'wbraid',
  fbclid: 'fbclid',
  pageurl: 'page_url',
  paginaurl: 'page_url',
  pageuri: 'page_url',
  sourceurl: 'page_url',
  landingpage: 'page_url',
  referrer: 'referrer',
  referer: 'referrer',
  referrerurl: 'referrer',
  documentreferrer: 'referrer',
}

/**
 * Nomes curtos que costumam trazer o endereço da página ("url", "pagina").
 * Só valem se o valor for um endereço http(s) e se nenhum campo explícito
 * (page_url, landing_page...) tiver vindo.
 */
const WEAK_PAGE_KEYS = new Set(['url', 'pagina', 'page', 'paginadeorigem', 'urldapagina', 'pageorigin'])

/** Parâmetros de anúncio guardados como estão (Meta e Google), além das UTMs. */
const EXTRA_AD_KEYS = new Set([
  'sitesourcename',
  'campaignid',
  'campaignname',
  'adsetid',
  'adsetname',
  'adid',
  'adname',
  'adgroupid',
  'network',
  'device',
  'keyword',
  'matchtype',
  'creative',
])

const MAX_EXTRA_KEYS = 30

/** Endereços (página e referência) cabem até 2000 caracteres; o resto, 500. */
const URL_KEYS = new Set(['page_url', 'referrer'])

const isHttpUrl = (value: string) => /^https?:\/\/\S+$/i.test(value)

/** Nome guardado para um parâmetro extra: o último trecho da chave, em minúsculas ("utm_id", "site_source_name"). */
function extraName(rawKey: string): string {
  return (rawKey.split('.').pop() ?? rawKey).trim().toLowerCase().replace(/[^a-z0-9_]/g, '_').slice(0, 60)
}

/**
 * UTMs (com placement), gclid/gbraid/wbraid, fbclid, página, referência e
 * outros parâmetros de anúncio: primeiro do corpo, depois da URL do webhook.
 */
export function extractTracking(answers: FormAnswer[], query: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {}
  let weakPage: string | undefined
  let extras = 0
  const take = (rawKey: string, value: string) => {
    const text = value.replace(/\u0000/g, '').trim()
    if (!text) return
    const full = normalizeKey(rawKey)
    const last = normalizeKey(rawKey.split('.').pop() ?? '')
    const canonical = TRACKING_ALIASES[full] ?? TRACKING_ALIASES[last]
    if (canonical) {
      if (out[canonical] === undefined) out[canonical] = text.slice(0, URL_KEYS.has(canonical) ? 2000 : 500)
      return
    }
    if (WEAK_PAGE_KEYS.has(last)) {
      if (weakPage === undefined && isHttpUrl(text)) weakPage = text.slice(0, 2000)
      return
    }
    if ((last.startsWith('utm') && last.length > 3) || EXTRA_AD_KEYS.has(last)) {
      const name = extraName(rawKey)
      if (name && out[name] === undefined && extras < MAX_EXTRA_KEYS) {
        out[name] = text.slice(0, 500)
        extras++
      }
    }
  }
  for (const a of answers) take(a.key, a.value)
  for (const [k, v] of Object.entries(query)) take(k, v)
  if (out.page_url === undefined && weakPage !== undefined) out.page_url = weakPage
  return out
}

/**
 * Completa a origem com o que vem dentro do endereço da página
 * (?utm_source=...&utm_placement=...&fbclid=...): muitos sites mandam só o
 * endereço. O que veio como campo do formulário vence o que está no endereço.
 */
export function withPageUrlParams(tracking: Record<string, string>): Record<string, string> {
  const page = tracking.page_url
  if (!page || !isHttpUrl(page)) return tracking
  const params: Record<string, string> = {}
  try {
    new URL(page).searchParams.forEach((value, key) => {
      if (params[key] === undefined) params[key] = value
    })
  } catch {
    return tracking
  }
  const fromUrl = extractTracking([], params)
  const out = { ...tracking }
  const isColumn = (key: string) => (TRACKING_COLUMNS as readonly string[]).includes(key)
  let extras = Object.keys(out).filter((key) => !isColumn(key)).length
  for (const [key, value] of Object.entries(fromUrl)) {
    if (key === 'page_url' || key === 'referrer' || out[key] !== undefined) continue
    if (!isColumn(key)) {
      if (extras >= MAX_EXTRA_KEYS) continue
      extras++
    }
    out[key] = value
  }
  return out
}

/** Colunas do histórico de cadastros (lead_conversions) e do contato. */
export const TRACKING_COLUMNS = [
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'utm_placement',
  'utm_track',
  'page_url',
  'referrer',
  'gclid',
  'gbraid',
  'wbraid',
  'fbclid',
] as const

export type TrackingColumn = (typeof TRACKING_COLUMNS)[number]

/** Separa o que tem coluna própria do resto (guardado em extra_tracking). */
export function splitTracking(tracking: Record<string, string>): {
  columns: Record<TrackingColumn, string | null>
  extra: Record<string, string>
} {
  const columns = Object.fromEntries(TRACKING_COLUMNS.map((k) => [k, tracking[k] ?? null])) as Record<TrackingColumn, string | null>
  const known = new Set<string>(TRACKING_COLUMNS)
  const extra: Record<string, string> = {}
  for (const [k, v] of Object.entries(tracking)) if (!known.has(k)) extra[k] = v
  return { columns, extra }
}

/** Colunas de origem que a aba Contato mostra como "mais recentes". */
export const ORIGIN_COLUMNS = [
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'utm_placement',
  'utm_track',
  'page_url',
] as const

/** O envio trouxe página ou alguma UTM? Só então ele substitui a origem mostrada no contato. */
export function hasOriginData(tracking: Record<string, string>): boolean {
  return ORIGIN_COLUMNS.some((k) => typeof tracking[k] === 'string' && tracking[k].trim() !== '')
}

// ─── Nota do histórico ────────────────────────────────────────────────────────

const VALUE_IN_NOTE = 500

function noteLine(label: string, value: string, cap: number): string {
  const short = value.length > cap ? `${value.slice(0, cap)}…` : value
  return `${label}: ${short.replace(/\s*\n\s*/g, '\n  ')}`
}

/** Texto da nota "Respostas do formulário X". Nunca passa de `max` caracteres. */
export function buildAnswersNote(title: string, answers: FormAnswer[], tracking: Record<string, string>, max = 5000): string {
  const header = `Respostas do formulário ${title}`.slice(0, 200)
  const trackingLines = Object.entries(tracking).map(([k, v]) => noteLine(k, v, 300))
  const origin = trackingLines.length > 0 ? `\n\nOrigem:\n${trackingLines.join('\n')}` : ''
  const footerReserve = 120

  const lines = answers.map((a) => noteLine(a.label || a.key, a.value, VALUE_IN_NOTE))
  const kept: string[] = []
  let size = header.length + 2 + origin.length
  for (const line of lines) {
    const cost = line.length + 1
    if (size + cost > max - footerReserve && kept.length < lines.length) {
      // não cabe: para aqui (se tudo restante couber sem rodapé, o laço continua abaixo)
      const restCost = lines.slice(kept.length).reduce((sum, l) => sum + l.length + 1, 0)
      if (size + restCost <= max) {
        kept.push(...lines.slice(kept.length))
      }
      break
    }
    kept.push(line)
    size += cost
  }

  const dropped = lines.length - kept.length
  let body = kept.join('\n')
  if (dropped > 0) {
    body += `\n… e mais ${dropped} ${dropped === 1 ? 'resposta' : 'respostas'} (a lista completa está em Configurações > Desenvolvedores > Últimos envios).`
  }
  const note = `${header}\n\n${body}${origin}`.trimEnd()
  return note.length > max ? note.slice(0, max - 1) + '…' : note
}

/**
 * Telefone com texto junto ("11977776666 (whatsapp)", "1197777-5555 / 3333-4444"):
 * fica o primeiro número (8 a 15 dígitos). Sem isso, o único contato do lead
 * era descartado.
 */
export function cleanFormPhone(value: unknown): unknown {
  if (typeof value !== 'string') return value
  const text = value.trim()
  if (text === '' || /^[0-9+()\-.\s]+$/.test(text)) return value
  for (const match of Array.from(text.matchAll(/\+?\(?\d[\d\s().-]*\d/g))) {
    const digits = match[0].replace(/\D/g, '').length
    if (digits >= 8 && digits <= 15) return match[0].trim()
  }
  return value
}
