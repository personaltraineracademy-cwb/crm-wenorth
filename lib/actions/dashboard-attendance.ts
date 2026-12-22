'use server'

import { z } from 'zod'
import { requireMember } from '@/lib/auth/guards'
import { fetchAllRows } from '@/lib/supabase/fetch-all'
import { getWorkspaceLocaleById } from '@/lib/supabase/workspace-locale'
import { loadMasterNames } from '@/lib/platform/access'
import { loadMemberNames, type PersonName } from '@/lib/services/dashboard-people'
import {
  buildAttendanceMetrics,
  rankWaiting,
  type AttConversation,
  type AttMessage,
  type AttendanceMetrics,
  type WaitingRow,
  type WaitingSummary,
} from '@/lib/services/attendance-metrics'
import { resolveOverviewRange, type DayRange, type OverviewQuery } from '@/lib/actions/dashboard-period'

const DAY_MS = 86_400_000
/** Antes do início: mensagens que ajudam a ver onde um bloco de espera começou. */
const LOOKBACK_MS = DAY_MS
/** Depois do fim: tempo extra para achar a resposta de quem escreveu no último dia. */
const LOOKAHEAD_MS = 3 * DAY_MS
const MESSAGE_LIMIT = 200_000
const WAITING_LIST_SIZE = 8

export interface AttendanceDashboardData {
  range: DayRange
  timezone: string
  metrics: AttendanceMetrics
  waiting: WaitingSummary
  people: PersonName[]
  /** true quando havia mensagens demais e o resultado pode estar incompleto. */
  truncated: boolean
}

const waitingRowSchema = z.object({
  conversation_id: z.string(),
  waiting_since: z.string().nullable(),
  provider: z.string(),
  contact_name: z.string().nullable(),
  lead_id: z.string().nullable(),
})

const edgeRowSchema = z.object({
  conversation_id: z.string(),
  direction: z.enum(['inbound', 'outbound']),
  sender_type: z.string(),
  sender_id: z.string().nullable(),
  at: z.string(),
})

/** A função SQL é nova e ainda não está nos tipos gerados; o resultado é validado aqui. */
type RpcCaller = {
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message: string } | null }>
}

/** Números do atendimento no período (só o que a pessoa pode ver; o RLS cuida do resto). */
export async function getAttendanceDashboard(query: OverviewQuery): Promise<AttendanceDashboardData> {
  const guard = await requireMember()
  if (!guard.ok) throw new Error(guard.error)
  const { supabase, workspaceId } = guard.ctx

  const now = new Date()
  const locale = await getWorkspaceLocaleById(workspaceId)
  const range = resolveOverviewRange(query, locale.timezone, now)

  const startMs = new Date(range.gte).getTime() - LOOKBACK_MS
  const endMs = Math.min(now.getTime(), new Date(range.lt).getTime() + LOOKAHEAD_MS)
  const windowStart = new Date(startMs).toISOString()
  const windowEnd = new Date(Math.max(endMs, startMs)).toISOString()

  const [conversationsResult, messagesResult, waitingResult, members, masters] = await Promise.all([
    fetchAllRows<{ id: string; provider: string; created_at: string; assigned_to: string | null }>((from, to) =>
      supabase.from('conversations').select('id, provider, created_at, assigned_to')
        .eq('workspace_id', workspaceId).gte('last_message_at', windowStart)
        .order('created_at', { ascending: true }).order('id', { ascending: true }).range(from, to)
    ),
    fetchAllRows<{
      conversation_id: string
      direction: 'inbound' | 'outbound'
      sender_type: string
      sender_id: string | null
      provider_timestamp: string
      deleted_at: string | null
    }>((from, to) =>
      supabase.from('messages').select('conversation_id, direction, sender_type, sender_id, provider_timestamp, deleted_at')
        .eq('workspace_id', workspaceId).gte('provider_timestamp', windowStart).lt('provider_timestamp', windowEnd)
        .order('provider_timestamp', { ascending: true }).order('id', { ascending: true }).range(from, to),
      { maxRows: MESSAGE_LIMIT }
    ),
    (supabase as unknown as RpcCaller).rpc('attendance_waiting_conversations', { p_workspace_id: workspaceId }),
    loadMemberNames(supabase, workspaceId),
    loadMasterNames(workspaceId),
  ])

  // Pontas fora da janela: espera que começou antes e resposta que veio depois.
  // Sem elas, o tempo de resposta saía curto demais ou a conversa virava "sem resposta".
  const edgesResult = await (supabase as unknown as RpcCaller).rpc('attendance_edges', {
    p_workspace_id: workspaceId,
    p_from: windowStart,
    p_to: windowEnd,
  })
  if (edgesResult.error) {
    console.error('[dashboard-atendimento] pontas da janela', edgesResult.error)
    throw new Error('Não foi possível carregar as mensagens do painel.')
  }
  const edges = z.array(edgeRowSchema).safeParse(edgesResult.data ?? [])
  if (!edges.success) throw new Error('Resposta inesperada ao carregar as mensagens do painel.')

  if (conversationsResult.error) {
    console.error('[dashboard-atendimento] conversas', conversationsResult.error)
    throw new Error('Não foi possível carregar as conversas do painel.')
  }
  if (messagesResult.error) {
    console.error('[dashboard-atendimento] mensagens', messagesResult.error)
    throw new Error('Não foi possível carregar as mensagens do painel.')
  }
  if (waitingResult.error) {
    console.error('[dashboard-atendimento] aguardando', waitingResult.error)
    throw new Error('Não foi possível carregar as conversas aguardando resposta.')
  }

  const conversations: AttConversation[] = conversationsResult.data.map((c) => ({
    id: c.id,
    provider: c.provider,
    createdAt: c.created_at,
    assignedTo: c.assigned_to,
  }))
  const messages: AttMessage[] = messagesResult.data.map((m) => ({
    conversationId: m.conversation_id,
    direction: m.direction,
    senderType: m.sender_type,
    senderId: m.sender_id,
    at: m.provider_timestamp,
    deletedAt: m.deleted_at,
  }))
  for (const edge of edges.data) {
    messages.push({ conversationId: edge.conversation_id, direction: edge.direction, senderType: edge.sender_type, senderId: edge.sender_id, at: edge.at })
  }
  const metrics = buildAttendanceMetrics({ conversations, messages, range, timeZone: locale.timezone, now })

  const parsed = z.array(waitingRowSchema).safeParse(waitingResult.data ?? [])
  if (!parsed.success) throw new Error('Resposta inesperada ao carregar as conversas aguardando resposta.')
  const waitingRows: WaitingRow[] = parsed.data.flatMap((row) =>
    row.waiting_since
      ? [{ conversationId: row.conversation_id, waitingSince: row.waiting_since, provider: row.provider, contactName: row.contact_name, leadId: row.lead_id }]
      : []
  )

  return {
    range,
    timezone: locale.timezone,
    metrics,
    waiting: rankWaiting(waitingRows, now, WAITING_LIST_SIZE),
    people: [...members, ...masters],
    truncated: messagesResult.truncated || conversationsResult.truncated,
  }
}
