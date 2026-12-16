/**
 * Métricas de atendimento (puro: sem banco, sem imports do projeto, para rodar
 * nos testes e no servidor).
 *
 * Definições (tempo corrido, sem descontar horário comercial):
 * - Conversa nova: conversa criada dentro do período.
 * - Mensagens recebidas/enviadas: mensagens do período, sem as apagadas.
 *   "Enviadas" inclui automáticas; só as de pessoas contam como resposta.
 * - Bloco: sequência de mensagens do contato até a primeira resposta humana.
 *   Começa na primeira mensagem recebida depois da última resposta.
 * - Primeira resposta: nas conversas novas, do primeiro bloco até a resposta.
 *   Quem não teve resposta fica fora do tempo e entra em "sem resposta".
 * - Tempo de resposta na conversa: todos os blocos que começaram no período
 *   e foram respondidos (a resposta pode vir depois do fim do período).
 * - Faixas de prazo: % das conversas novas com mensagem recebida que foram
 *   respondidas dentro do limite (sem resposta pesa contra).
 * - Resposta enviada antes da mensagem recebida é ignorada.
 */

export const AUTOMATED_SENDER_TYPES: readonly string[] = ['bot', 'system', 'automation', 'automated', 'workflow']

export interface AttConversation {
  id: string
  provider: string
  createdAt: string
  assignedTo: string | null
}

export interface AttMessage {
  conversationId: string
  direction: 'inbound' | 'outbound'
  senderType: string
  senderId: string | null
  at: string
  deletedAt?: string | null
}

export interface TimeRange {
  gte: string
  lt: string
}

export interface AttendanceInput {
  conversations: AttConversation[]
  messages: AttMessage[]
  range: TimeRange
  timeZone: string
  now?: Date
}

export interface SlaBand {
  label: string
  limitSeconds: number
  within: number
  total: number
  /** Fração de 0 a 1; null sem conversas. */
  rate: number | null
}

export interface ProviderVolume {
  provider: string
  label: string
  conversations: number
  inbound: number
  outbound: number
}

export interface AgentRow {
  /** null = conversas sem atendente definido. */
  userId: string | null
  conversations: number
  sent: number
  firstResponseMedianSeconds: number | null
  unanswered: number
}

export interface AttendanceMetrics {
  newConversations: number
  inboundMessages: number
  outboundMessages: number
  firstResponse: {
    answered: number
    unanswered: number
    medianSeconds: number | null
    averageSeconds: number | null
  }
  responseTime: { count: number; medianSeconds: number | null; averageSeconds: number | null }
  sla: SlaBand[]
  byProvider: ProviderVolume[]
  /** [dia da semana 0=domingo][hora 0-23] = mensagens recebidas. */
  heatmap: number[][]
  heatmapMax: number
  byAgent: AgentRow[]
}

export const SLA_LIMITS: { label: string; seconds: number }[] = [
  { label: 'Até 5 min', seconds: 5 * 60 },
  { label: 'Até 15 min', seconds: 15 * 60 },
  { label: 'Até 1 h', seconds: 60 * 60 },
]

const PROVIDER_LABELS: Record<string, string> = {
  whatsapp_cloud: 'WhatsApp',
  whatsapp_zapi: 'WhatsApp',
  whatsapp_waha: 'WhatsApp',
  instagram: 'Instagram',
}

export function providerLabel(provider: string): string {
  return PROVIDER_LABELS[provider] ?? 'Outro canal'
}

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

export function average(values: readonly number[]): number | null {
  if (values.length === 0) return null
  return values.reduce((sum, v) => sum + v, 0) / values.length
}

function isHumanSender(senderType: string): boolean {
  return !AUTOMATED_SENDER_TYPES.includes(senderType)
}

interface Block {
  conversationId: string
  start: number
  replyAt: number | null
  replierId: string | null
}

/** Blocos "recebida → resposta humana" de uma conversa, na ordem em que aconteceram. */
function blocksOf(conversationId: string, messages: { at: number; msg: AttMessage }[]): Block[] {
  const blocks: Block[] = []
  let open: Block | null = null
  for (const { at, msg } of messages) {
    if (msg.direction === 'inbound') {
      if (!open) open = { conversationId, start: at, replyAt: null, replierId: null }
    } else if (open && isHumanSender(msg.senderType)) {
      open.replyAt = at
      open.replierId = msg.senderId
      blocks.push(open)
      open = null
    }
  }
  if (open) blocks.push(open)
  return blocks
}

const WEEKDAYS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }
const zonedFormatters = new Map<string, Intl.DateTimeFormat>()

function weekdayAndHour(ms: number, timeZone: string): { weekday: number; hour: number } {
  let fmt = zonedFormatters.get(timeZone)
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short', hour: '2-digit', hourCycle: 'h23' })
    zonedFormatters.set(timeZone, fmt)
  }
  let weekday = 0
  let hour = 0
  for (const part of fmt.formatToParts(new Date(ms))) {
    if (part.type === 'weekday') weekday = WEEKDAYS[part.value] ?? 0
    else if (part.type === 'hour') hour = Number(part.value) % 24
  }
  return { weekday, hour }
}

export function buildAttendanceMetrics(input: AttendanceInput): AttendanceMetrics {
  const gte = new Date(input.range.gte).getTime()
  const lt = new Date(input.range.lt).getTime()
  const inRange = (ms: number) => ms >= gte && ms < lt

  const convById = new Map(input.conversations.map((c) => [c.id, c]))
  const cohort = new Set(
    input.conversations.filter((c) => inRange(new Date(c.createdAt).getTime())).map((c) => c.id)
  )

  // Mensagens válidas, por conversa, em ordem de tempo (empate mantém a ordem recebida).
  const byConv = new Map<string, { at: number; msg: AttMessage }[]>()
  for (const msg of input.messages) {
    if (msg.deletedAt) continue
    const at = new Date(msg.at).getTime()
    if (Number.isNaN(at)) continue
    const list = byConv.get(msg.conversationId)
    if (list) list.push({ at, msg })
    else byConv.set(msg.conversationId, [{ at, msg }])
  }
  byConv.forEach((list) => list.sort((a, b) => a.at - b.at))

  const providerOf = (conversationId: string) => convById.get(conversationId)?.provider ?? 'desconhecido'
  const providers = new Map<string, ProviderVolume>()
  // Linha por nome do canal: as variações de WhatsApp (Cloud, Z-API, WAHA) somam juntas.
  const providerRow = (provider: string): ProviderVolume => {
    const label = providerLabel(provider)
    let row = providers.get(label)
    if (!row) {
      row = { provider, label, conversations: 0, inbound: 0, outbound: 0 }
      providers.set(label, row)
    }
    return row
  }
  cohort.forEach((id) => {
    providerRow(providerOf(id)).conversations += 1
  })

  const heatmap = Array.from({ length: 7 }, () => new Array<number>(24).fill(0))
  let inboundMessages = 0
  let outboundMessages = 0

  const agentIds = new Map<string | null, { conversations: Set<string>; sent: number; answeredTimes: number[]; unanswered: number }>()
  const agent = (id: string | null) => {
    let row = agentIds.get(id)
    if (!row) {
      row = { conversations: new Set(), sent: 0, answeredTimes: [], unanswered: 0 }
      agentIds.set(id, row)
    }
    return row
  }

  const firstTimes: number[] = []
  const responseTimes: number[] = []
  let unanswered = 0
  let withInbound = 0
  const slaWithin = SLA_LIMITS.map(() => 0)

  byConv.forEach((list, conversationId) => {
    const conversation = convById.get(conversationId)
    const provider = providerOf(conversationId)

    for (const { at, msg } of list) {
      if (!inRange(at)) continue
      if (msg.direction === 'inbound') {
        inboundMessages += 1
        providerRow(provider).inbound += 1
        const { weekday, hour } = weekdayAndHour(at, input.timeZone)
        heatmap[weekday][hour] += 1
      } else {
        outboundMessages += 1
        providerRow(provider).outbound += 1
        if (isHumanSender(msg.senderType)) {
          const row = agent(msg.senderId)
          row.sent += 1
          row.conversations.add(conversationId)
        }
      }
      // Sem responsável também conta (linha "Sem atendente"), senão ela mostrava
      // 0 conversas e, ao lado, conversas sem resposta.
      agent(conversation?.assignedTo ?? null).conversations.add(conversationId)
    }

    const blocks = blocksOf(conversationId, list)
    for (const block of blocks) {
      if (block.replyAt !== null && inRange(block.start)) responseTimes.push((block.replyAt - block.start) / 1000)
    }

    if (cohort.has(conversationId) && blocks.length > 0) {
      const first = blocks[0]
      withInbound += 1
      if (first.replyAt === null) {
        unanswered += 1
        agent(conversation?.assignedTo ?? null).unanswered += 1
      } else {
        const seconds = (first.replyAt - first.start) / 1000
        firstTimes.push(seconds)
        agent(first.replierId).answeredTimes.push(seconds)
        SLA_LIMITS.forEach((limit, i) => {
          if (seconds <= limit.seconds) slaWithin[i] += 1
        })
      }
    }
  })

  const byAgent: AgentRow[] = Array.from(agentIds, ([userId, row]) => ({
    userId,
    conversations: row.conversations.size,
    sent: row.sent,
    firstResponseMedianSeconds: median(row.answeredTimes),
    unanswered: row.unanswered,
  }))
    .filter((row) => row.conversations > 0 || row.sent > 0 || row.unanswered > 0 || row.firstResponseMedianSeconds !== null)
    .sort((a, b) => b.conversations - a.conversations || b.sent - a.sent)

  return {
    newConversations: cohort.size,
    inboundMessages,
    outboundMessages,
    firstResponse: {
      answered: firstTimes.length,
      unanswered,
      medianSeconds: median(firstTimes),
      averageSeconds: average(firstTimes),
    },
    responseTime: { count: responseTimes.length, medianSeconds: median(responseTimes), averageSeconds: average(responseTimes) },
    sla: SLA_LIMITS.map((limit, i) => ({
      label: limit.label,
      limitSeconds: limit.seconds,
      within: slaWithin[i],
      total: withInbound,
      rate: withInbound === 0 ? null : slaWithin[i] / withInbound,
    })),
    byProvider: Array.from(providers.values()).sort(
      (a, b) => b.inbound + b.outbound - (a.inbound + a.outbound) || b.conversations - a.conversations
    ),
    heatmap,
    heatmapMax: heatmap.reduce((max, row) => Math.max(max, ...row), 0),
    byAgent,
  }
}

export interface WaitingRow {
  conversationId: string
  /** Desde quando o contato espera (primeira mensagem sem resposta). */
  waitingSince: string
  provider: string
  contactName: string | null
  leadId: string | null
}

export interface WaitingItem {
  conversationId: string
  waitingSeconds: number
  provider: string
  providerLabel: string
  contactName: string
  leadId: string | null
}

export interface WaitingSummary {
  total: number
  longestSeconds: number | null
  items: WaitingItem[]
}

/** Conversas abertas esperando resposta, da espera mais longa para a mais curta. */
export function rankWaiting(rows: readonly WaitingRow[], now: Date, limit: number): WaitingSummary {
  const items: WaitingItem[] = rows
    .map((row) => ({
      conversationId: row.conversationId,
      waitingSeconds: Math.max(0, Math.floor((now.getTime() - new Date(row.waitingSince).getTime()) / 1000)),
      provider: row.provider,
      providerLabel: providerLabel(row.provider),
      contactName: row.contactName?.trim() || 'Sem nome',
      leadId: row.leadId,
    }))
    .sort((a, b) => b.waitingSeconds - a.waitingSeconds)
  return {
    total: items.length,
    longestSeconds: items.length > 0 ? items[0].waitingSeconds : null,
    items: items.slice(0, limit),
  }
}
