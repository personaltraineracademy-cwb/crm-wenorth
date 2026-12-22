'use server'

import { z } from 'zod'
import {
  buildBrazilPhoneVariants,
  countTemplateBodyParams,
  fetchWhatsappCloudTemplates,
  normalizeWhatsAppPhone,
  sendWhatsappCloudMessagePayload,
} from '@/lib/channels/whatsapp-cloud'
import { findLeadIdByPhone } from '@/lib/channels/inbound'
import { toWhatsAppE164 } from '@/lib/channels/phone'
import { describeSendFailure, isSessionWindowOpen } from '@/lib/channels/send'
import { requireMember } from '@/lib/auth/guards'
import { getPlanLimitMessage } from '@/lib/limits'
import { recordDealHistory } from '@/lib/services/history-service'
import { fetchAllRows } from '@/lib/supabase/fetch-all'
import { createServiceClient } from '@/lib/supabase/service'
import { toUserMessage } from '@/lib/utils/errors'
import { WahaError, checkWahaNumber, getWahaLidByPhone, sendWahaSeen, sendWahaText } from '@/lib/waha/client'
import { PENDING_SEND_PREFIX, phoneFromWahaChatId } from '@/lib/waha/payload'
import { WAHA_DISCONNECTED_MESSAGE, describeWahaFailure, describeWahaSendFailure, wahaChatIdOf, wahaConversationPhone } from '@/lib/waha/send'
import type { Conversation as ConversationRow, Message as MessageRow } from '@/types/supabase'
import { SEARCH_COLUMN, searchPatterns } from '@/lib/utils/search'

// ─── Notificações (sino) ──────────────────────────────────────────────────────

export interface InboxNotification {
  id: string
  event_type: string
  title: string
  body: string | null
  related_deal_id: string | null
  related_lead_id: string | null
  related_activity_id: string | null
  read_at: string | null
  created_at: string
}

export async function getInboxNotifications(
  limit = 30
): Promise<{ data?: InboxNotification[]; unreadCount?: number; error?: string }> {
  const guard = await requireMember()
  if (!guard.ok) return { data: [], unreadCount: 0 }
  const { supabase, workspaceId, userId } = guard.ctx
  const pageSize = Math.min(Math.max(Math.trunc(limit) || 30, 1), 100)

  const [listRes, countRes] = await Promise.all([
    supabase
      .from('notifications')
      .select('id, event_type, title, body, related_deal_id, related_lead_id, related_activity_id, read_at, created_at')
      .eq('workspace_id', workspaceId)
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(pageSize),
    supabase
      .from('notifications')
      .select('id', { count: 'exact', head: true })
      .eq('workspace_id', workspaceId)
      .eq('user_id', userId)
      .is('read_at', null),
  ])

  if (listRes.error) return { data: [], unreadCount: 0, error: toUserMessage(listRes.error, 'Não foi possível carregar as notificações.') }
  return { data: listRes.data ?? [], unreadCount: countRes.count ?? 0 }
}

export async function markNotificationRead(id: string): Promise<{ error?: string }> {
  const guard = await requireMember()
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId, userId } = guard.ctx

  const { error } = await supabase
    .from('notifications')
    .update({ read_at: new Date().toISOString() })
    .eq('id', id)
    .eq('user_id', userId)
    .eq('workspace_id', workspaceId)
    .is('read_at', null)

  if (error) return { error: toUserMessage(error, 'Não foi possível marcar a notificação como lida.') }
  return {}
}

export async function markAllNotificationsRead(): Promise<{ error?: string }> {
  const guard = await requireMember()
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId, userId } = guard.ctx

  const { error } = await supabase
    .from('notifications')
    .update({ read_at: new Date().toISOString() })
    .eq('user_id', userId)
    .eq('workspace_id', workspaceId)
    .is('read_at', null)

  if (error) return { error: toUserMessage(error, 'Não foi possível marcar as notificações como lidas.') }
  return {}
}

// ─── Conversas ────────────────────────────────────────────────────────────────

export type Conversation = ConversationRow
export type Message = MessageRow

/** Cursor de paginação: o último item já carregado (data + id para desempate). */
export type PageCursor = { at: string; id: string }

const WHATSAPP_PROVIDERS: Conversation['provider'][] = ['whatsapp_cloud', 'whatsapp_waha', 'whatsapp_zapi']

const CONVERSATION_PAGE_SIZE = 50
const MESSAGE_PAGE_SIZE = 50
const MAX_MESSAGE_LENGTH = 4096

const idSchema = z.guid({ error: 'Identificador inválido.' })
const cursorSchema = z
  .object({ at: z.string().datetime({ offset: true }), id: z.guid() })
  .nullable()
  .optional()

type Credentials = {
  status: string
  access_token: string | null
  external_config: Record<string, unknown>
}

function configString(config: Record<string, unknown>, key: string): string | null {
  const value = config[key]
  return typeof value === 'string' && value.length > 0 ? value : null
}

/**
 * Conversa visível para o usuário (RLS: Membro só vê as dele, as do lead/negócio
 * dele e as sem dono e sem vínculo).
 */
async function getAccessibleConversation(conversationId: string) {
  const guard = await requireMember()
  if (!guard.ok) return { error: guard.error }
  if (!idSchema.safeParse(conversationId).success) return { error: 'Conversa não encontrada.' }

  const { supabase, workspaceId, userId, defaultOwnerId, isPlatformAdmin } = guard.ctx
  const { data } = await supabase
    .from('conversations')
    .select('*')
    .eq('id', conversationId)
    .eq('workspace_id', workspaceId)
    .maybeSingle()

  if (!data) return { error: 'Conversa não encontrada ou você não tem acesso a ela.' }
  return { conversation: data, supabase, workspaceId, userId, defaultOwnerId, isPlatformAdmin }
}

/**
 * Credenciais do canal da conversa. Lidas com a chave de serviço porque só admin
 * lê channel_connections; quem chama já provou acesso à conversa.
 */
async function getChannelCredentials(conversation: Conversation): Promise<{ data?: Credentials; error?: string }> {
  const service = createServiceClient()
  const { data } = await service
    .from('channel_connections')
    .select('status, access_token, external_config')
    .eq('id', conversation.channel_connection_id)
    .eq('workspace_id', conversation.workspace_id)
    .maybeSingle()

  if (!data) return { error: 'O canal desta conversa foi removido. Peça a um administrador para conectá-lo de novo.' }
  if (data.status !== 'connected') {
    return { error: 'O canal desta conversa está desconectado. Peça a um administrador para reconectar em Configurações → Canais.' }
  }
  const config =
    data.external_config && typeof data.external_config === 'object' && !Array.isArray(data.external_config)
      ? (data.external_config as Record<string, unknown>)
      : {}
  return { data: { status: data.status, access_token: data.access_token, external_config: config } }
}

/**
 * Lista de conversas, das mais recentes para as mais antigas, em páginas.
 * Sem parâmetros devolve a primeira página (contrato antigo mantido).
 * Com `search`, procura em TODAS as conversas que o usuário pode ver (nome, @ ou número).
 */
export async function getConversations(options?: {
  before?: PageCursor | null
  limit?: number
  search?: string
}): Promise<{ data: Conversation[]; error: string | null; hasMore?: boolean }> {
  const guard = await requireMember()
  if (!guard.ok) return { data: [], error: guard.error }
  const { supabase, workspaceId } = guard.ctx

  const cursor = cursorSchema.safeParse(options?.before ?? null)
  if (!cursor.success) return { data: [], error: 'Não foi possível carregar mais conversas.' }
  const limit = Math.min(Math.max(Math.trunc(options?.limit ?? CONVERSATION_PAGE_SIZE), 1), 200)
  const search = typeof options?.search === 'string' ? options.search.trim().slice(0, 100) : ''

  let query = supabase
    .from('conversations')
    .select('*')
    .eq('workspace_id', workspaceId)
    .order('last_message_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(limit + 1)

  // search_text = nome, @/número e id da conversa no canal, sem acento (campo
  // calculado no banco). O termo é literal: % e _ não são curinga.
  if (search) {
    const patterns = searchPatterns(search)
    query =
      patterns.length === 1
        ? query.ilike(SEARCH_COLUMN, patterns[0])
        : query.or(patterns.map((pattern) => `${SEARCH_COLUMN}.ilike.${pattern}`).join(','))
  }

  if (cursor.data) {
    query = query.or(
      `last_message_at.lt.${cursor.data.at},and(last_message_at.eq.${cursor.data.at},id.lt.${cursor.data.id})`
    )
  }

  const { data, error } = await query
  if (error) return { data: [], error: toUserMessage(error, 'Não foi possível carregar as conversas.') }

  const rows = data ?? []
  const hasMore = rows.length > limit
  return { data: rows.slice(0, limit), error: null, hasMore }
}

/**
 * Mensagens de uma conversa: as MAIS RECENTES primeiro na busca, devolvidas em
 * ordem cronológica. Para ver as antigas, passe `before` com a mais antiga carregada.
 * Também devolve `lastInboundAt` (janela de 24h calculada no servidor).
 */
export async function getMessages(
  conversationId: string,
  options?: { before?: PageCursor | null; limit?: number }
): Promise<{ data: Message[]; error: string | null; hasMore?: boolean; lastInboundAt?: string | null }> {
  const access = await getAccessibleConversation(conversationId)
  if ('error' in access) return { data: [], error: access.error ?? 'Conversa não encontrada.' }
  const { supabase, workspaceId } = access

  const cursor = cursorSchema.safeParse(options?.before ?? null)
  if (!cursor.success) return { data: [], error: 'Não foi possível carregar mais mensagens.' }
  const limit = Math.min(Math.max(Math.trunc(options?.limit ?? MESSAGE_PAGE_SIZE), 1), 200)

  let query = supabase
    .from('messages')
    .select('*')
    .eq('conversation_id', conversationId)
    .eq('workspace_id', workspaceId)
    .order('provider_timestamp', { ascending: false })
    .order('id', { ascending: false })
    .limit(limit + 1)

  if (cursor.data) {
    query = query.or(
      `provider_timestamp.lt.${cursor.data.at},and(provider_timestamp.eq.${cursor.data.at},id.lt.${cursor.data.id})`
    )
  }

  const [pageRes, inboundRes] = await Promise.all([
    query,
    supabase
      .from('messages')
      .select('provider_timestamp')
      .eq('conversation_id', conversationId)
      .eq('direction', 'inbound')
      .order('provider_timestamp', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ])

  if (pageRes.error) return { data: [], error: toUserMessage(pageRes.error, 'Não foi possível carregar as mensagens.') }

  const rows = pageRes.data ?? []
  return {
    data: rows.slice(0, limit).reverse(),
    error: null,
    hasMore: rows.length > limit,
    lastInboundAt: inboundRes.data?.provider_timestamp ?? null,
  }
}

export async function markConversationAsRead(conversationId: string): Promise<{ error: string | null }> {
  const access = await getAccessibleConversation(conversationId)
  if ('error' in access) return { error: access.error ?? 'Conversa não encontrada.' }
  // Login mestre: olhar não pode mudar nada para o cliente. A conversa continua
  // não lida para a equipe dele e o contato não vê os tiques azuis.
  if (access.isPlatformAdmin) return { error: null }
  if (access.conversation.unread_count === 0) return { error: null }

  const { error } = await access.supabase
    .from('conversations')
    .update({ unread_count: 0 })
    .eq('id', conversationId)
    .eq('workspace_id', access.workspaceId)

  if (error) return { error: toUserMessage(error, 'Não foi possível marcar a conversa como lida.') }

  // WhatsApp por QR code: o contato vê os tiques azuis, como se a mensagem
  // tivesse sido aberta no celular. Se falhar, a conversa continua lida aqui.
  if (access.conversation.provider === 'whatsapp_waha') {
    const credentials = await getChannelCredentials(access.conversation)
    const session = credentials.data ? configString(credentials.data.external_config, 'sessionName') : null
    const chatId = wahaChatIdOf(access.conversation)
    if (session && chatId) await sendWahaSeen({ session, chatId }).catch(() => {})
  }
  return { error: null }
}

export async function linkLeadToConversation(conversationId: string, leadId: string): Promise<{ error: string | null }> {
  if (!idSchema.safeParse(leadId).success) return { error: 'Lead não encontrado.' }
  const access = await getAccessibleConversation(conversationId)
  if ('error' in access) return { error: access.error ?? 'Conversa não encontrada.' }
  const { supabase, workspaceId } = access

  // O lead precisa ser do mesmo workspace e acessível ao usuário.
  const { data: lead } = await supabase
    .from('leads')
    .select('id')
    .eq('id', leadId)
    .eq('workspace_id', workspaceId)
    .maybeSingle()
  if (!lead) return { error: 'Lead não encontrado neste workspace, ou você não tem acesso a ele.' }

  const { error } = await supabase
    .from('conversations')
    .update({ lead_id: leadId })
    .eq('id', conversationId)
    .eq('workspace_id', workspaceId)

  if (error) return { error: toUserMessage(error, 'Não foi possível vincular o lead à conversa.') }
  return { error: null }
}

const createContactSchema = z.object({
  conversationId: idSchema,
  name: z.string().trim().min(1, 'Informe o nome do contato.').max(200, 'O nome pode ter no máximo 200 caracteres.'),
  phone: z.string().trim().max(60).optional().default(''),
  pipelineId: z.guid({ error: 'Selecione um funil.' }),
  stageId: z.guid({ error: 'Selecione uma etapa.' }),
})

/**
 * Cria (ou reaproveita) o lead da conversa e um negócio na etapa escolhida.
 * - WhatsApp: telefone normalizado; se já existe lead com o mesmo número, usa ele.
 * - Instagram: grava o @ no campo Instagram (o ID da conversa não é telefone).
 * - Se o negócio falhar, o lead recém-criado é desfeito (nada fica pela metade).
 */
export async function createInboxContact(params: {
  conversationId: string
  name: string
  phone: string
  pipelineId: string
  stageId: string
}): Promise<{ leadId?: string; dealId?: string; error?: string }> {
  const parsed = createContactSchema.safeParse(params)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Dados inválidos.' }
  const input = parsed.data

  const access = await getAccessibleConversation(input.conversationId)
  if ('error' in access) return { error: access.error }
  const { supabase, workspaceId, userId, defaultOwnerId, conversation } = access
  if (conversation.lead_id) return { error: 'Esta conversa já tem um lead vinculado.' }

  // Funil e etapa do workspace, e a etapa precisa ser do funil.
  const { data: stage } = await supabase
    .from('pipeline_stages')
    .select('id, pipeline_id, pipelines!inner(workspace_id)')
    .eq('id', input.stageId)
    .eq('pipeline_id', input.pipelineId)
    .eq('pipelines.workspace_id', workspaceId)
    .maybeSingle()
  if (!stage) return { error: 'Funil ou etapa inválidos para este workspace.' }

  const isWaha = conversation.provider === 'whatsapp_waha'
  const isWhatsApp = isWaha || conversation.provider === 'whatsapp_cloud' || conversation.provider === 'whatsapp_zapi'
  // No WhatsApp por QR code o identificador pode ser um LID (não é telefone).
  const wahaPhone = isWaha ? wahaConversationPhone(conversation) : null
  const phone = isWaha
    ? wahaPhone ? toWhatsAppE164(`+${wahaPhone}`) : null
    : isWhatsApp ? toWhatsAppE164(conversation.provider_thread_id) : null
  const instagramHandle =
    conversation.provider === 'instagram' && conversation.contact_handle
      ? conversation.contact_handle.replace(/^@/, '')
      : null

  // Lead já existente com o mesmo telefone: reaproveita (se o usuário tiver acesso).
  let leadId: string | null = null
  let createdLead = false
  if (phone) {
    const existingId = await findLeadIdByPhone(workspaceId, phone)
    if (existingId) {
      const { data: visible } = await supabase.from('leads').select('id').eq('id', existingId).maybeSingle()
      if (!visible) {
        return { error: 'Já existe um lead com este telefone, de outro responsável. Peça a um administrador para vincular a conversa.' }
      }
      leadId = existingId
    }
  }

  if (!leadId) {
    const { data: newLead, error: leadErr } = await supabase
      .from('leads')
      .insert({
        name: input.name,
        phone: phone ? `+${phone}` : null,
        whatsapp: phone ? `+${phone}` : null,
        instagram: instagramHandle,
        workspace_id: workspaceId,
        owner_id: defaultOwnerId,
        status: 'new' as const,
      })
      .select('id')
      .single()
    if (leadErr || !newLead) {
      return { error: getPlanLimitMessage(leadErr) ?? toUserMessage(leadErr, 'Não foi possível criar o lead.') }
    }
    leadId = newLead.id
    createdLead = true
  }

  const { data: newDeal, error: dealErr } = await supabase
    .from('deals')
    .insert({
      title: input.name,
      pipeline_id: input.pipelineId,
      stage_id: input.stageId,
      lead_id: leadId,
      workspace_id: workspaceId,
      owner_id: defaultOwnerId,
    })
    .select('id')
    .single()

  if (dealErr || !newDeal) {
    if (createdLead) {
      await createServiceClient().from('leads').delete().eq('id', leadId).eq('workspace_id', workspaceId)
    }
    return { error: toUserMessage(dealErr, 'Não foi possível criar o negócio.') }
  }

  await recordDealHistory(supabase, {
    dealId: newDeal.id,
    workspaceId,
    eventType: 'deal_created',
    details: `Negócio "${input.name}" criado pela caixa de entrada.`,
    userId,
  })

  const { error: linkErr } = await supabase
    .from('conversations')
    .update({ lead_id: leadId, deal_id: newDeal.id })
    .eq('id', conversation.id)
    .eq('workspace_id', workspaceId)

  if (linkErr) {
    return { leadId, dealId: newDeal.id, error: 'Lead e negócio criados, mas não foi possível vincular a conversa. Tente vincular de novo.' }
  }
  return { leadId, dealId: newDeal.id }
}

/**
 * Abre (ou reaproveita) a conversa de WhatsApp do lead.
 * - Telefone normalizado para E.164 (com/sem +55, 9º dígito, máscara).
 * - Só reaproveita conversa de WhatsApp; nunca reescreve o identificador de uma
 *   conversa existente (Instagram usa outro tipo de ID).
 */
export async function startLeadConversation(
  leadId: string,
  requestedDealId?: string
): Promise<{ conversationId?: string; error?: string }> {
  let dealId = requestedDealId
  const guard = await requireMember()
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId } = guard.ctx
  if (!idSchema.safeParse(leadId).success) return { error: 'Lead não encontrado.' }
  if (dealId !== undefined && !idSchema.safeParse(dealId).success) return { error: 'Negócio não encontrado.' }

  const { data: lead } = await supabase
    .from('leads')
    .select('id, name, phone, whatsapp')
    .eq('id', leadId)
    .eq('workspace_id', workspaceId)
    .maybeSingle()
  if (!lead) return { error: 'Lead não encontrado ou você não tem acesso a ele.' }

  if (dealId) {
    const { data: deal } = await supabase
      .from('deals')
      .select('id')
      .eq('id', dealId)
      .eq('workspace_id', workspaceId)
      .maybeSingle()
    if (!deal) return { error: 'Negócio não encontrado ou você não tem acesso a ele.' }
  } else {
    // Aberta pela página do lead (sem negócio): se ele tem um único negócio em
    // aberto que esta pessoa vê, a conversa já nasce ligada a ele. Assim notas
    // internas e tarefas da conversa funcionam sem vincular à mão.
    const { data: openDeals } = await supabase
      .from('deals')
      .select('id')
      .eq('workspace_id', workspaceId)
      .eq('lead_id', leadId)
      .eq('status', 'open')
      .limit(2)
    if (openDeals?.length === 1) dealId = openDeals[0].id
  }

  const rawPhone = lead.whatsapp || lead.phone
  if (!rawPhone) return { error: 'Cadastre o telefone ou WhatsApp do lead para iniciar a conversa.' }
  const threadId = toWhatsAppE164(rawPhone)
  if (!threadId) return { error: 'O telefone do lead parece incompleto. Confira o DDD e o número (ex.: +55 11 98888-7777).' }

  const service = createServiceClient()

  // 1. O lead já tem conversa de WhatsApp? Reaproveita a mais recente.
  const { data: existingByLead } = await supabase
    .from('conversations')
    .select('id, deal_id')
    .eq('workspace_id', workspaceId)
    .eq('lead_id', leadId)
    .in('provider', WHATSAPP_PROVIDERS)
    .order('last_message_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (existingByLead) {
    if (!existingByLead.deal_id && dealId) {
      await supabase
        .from('conversations')
        .update({ deal_id: dealId })
        .eq('id', existingByLead.id)
        .eq('workspace_id', workspaceId)
        .is('deal_id', null)
    }
    return { conversationId: existingByLead.id }
  }

  // 2. Canal de WhatsApp conectado. O oficial vem primeiro; depois o WhatsApp
  //    por QR code e, por último, a Z-API.
  const { data: connections } = await service
    .from('channel_connections')
    .select('id, provider, external_config')
    .eq('workspace_id', workspaceId)
    .eq('status', 'connected')
    .in('provider', WHATSAPP_PROVIDERS)
    .order('connected_at', { ascending: false })

  const connection =
    connections?.find((item) => item.provider === 'whatsapp_cloud') ??
    connections?.find((item) => item.provider === 'whatsapp_waha') ??
    connections?.[0] ??
    null
  if (!connection) return { error: 'Nenhum WhatsApp conectado neste workspace. Peça a um administrador para conectar em Configurações → Canais.' }

  // WhatsApp por QR code: pergunta ao WhatsApp se o número existe e qual é o
  // endereço certo do chat (resolve o 9º dígito dos números brasileiros).
  let contactRef: string | null = null
  let canonicalThread = threadId
  /** O outro endereço do contato ("...@lid"): quem já escreveu por LID tem a conversa guardada nele. */
  let contactLid: string | null = null
  if (connection.provider === 'whatsapp_waha') {
    const wahaConfig =
      connection.external_config && typeof connection.external_config === 'object' && !Array.isArray(connection.external_config)
        ? (connection.external_config as Record<string, unknown>)
        : {}
    const session = configString(wahaConfig, 'sessionName')
    if (!session) return { error: WAHA_DISCONNECTED_MESSAGE }
    try {
      const check = await checkWahaNumber(session, threadId)
      if (!check.exists || !check.chatId) return { error: 'Este número não tem WhatsApp. Confira o telefone no cadastro do lead.' }
      contactRef = check.chatId
      const confirmedPhone = phoneFromWahaChatId(check.phoneChatId) ?? phoneFromWahaChatId(check.chatId)
      if (confirmedPhone) canonicalThread = confirmedPhone
    } catch (error) {
      return { error: describeWahaFailure(error, 'Não foi possível conferir este número no WhatsApp. Tente de novo.') }
    }
    contactLid = /^\d{4,30}@lid$/.test(contactRef ?? '')
      ? contactRef
      : await getWahaLidByPhone(session, canonicalThread).catch(() => null)
  }

  // 3. Já existe conversa para este número (em qualquer formato)?
  //    Procura também pelo LID: o contato pode ter escrito antes só por ele.
  const variants = Array.from(new Set([...buildBrazilPhoneVariants(threadId), ...buildBrazilPhoneVariants(canonicalThread)]))
  const threads = variants.length > 0 ? variants : [threadId]
  if (contactLid) threads.push(contactLid)
  const quotedList = (values: string[]) => values.map((value) => `"${value}"`).join(',')
  const threadFilters = [`provider_thread_id.in.(${quotedList(threads)})`]
  if (contactLid) threadFilters.push(`provider_contact_ref.eq."${contactLid}"`)
  const { data: existingByThread } = await service
    .from('conversations')
    .select('id, lead_id, deal_id')
    .eq('channel_connection_id', connection.id)
    .or(threadFilters.join(','))
    .order('last_message_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (existingByThread) {
    if (existingByThread.lead_id && existingByThread.lead_id !== leadId) {
      // Comum quando a pessoa escreveu antes pelo WhatsApp (que criou um lead
      // com o nome do perfil) e depois foi cadastrada de novo. Diz qual é o
      // outro lead, se quem pediu pode vê-lo.
      const { data: other } = await supabase
        .from('leads')
        .select('name')
        .eq('id', existingByThread.lead_id)
        .eq('workspace_id', workspaceId)
        .maybeSingle()
      return {
        error: other?.name
          ? `Este número já conversa no WhatsApp como o lead "${other.name}". Abra a conversa por esse lead ou pela Caixa de entrada.`
          : 'Este número já tem uma conversa vinculada a outro contato. Confira o cadastro do lead.',
      }
    }
    // Ligar a conversa ao lead daria a quem pediu acesso a todo o histórico.
    // Só liga se essa pessoa já podia ver a conversa (admin, ou atribuída a
    // ela); senão, um vendedor leria o atendimento de outro.
    const { data: visible } = await supabase
      .from('conversations')
      .select('id')
      .eq('id', existingByThread.id)
      .eq('workspace_id', workspaceId)
      .maybeSingle()
    if (!visible) {
      return { error: 'Este número já está em atendimento com outra pessoa da equipe. Peça a um administrador para passar o lead dessa conversa para você (no lead, em Responsável).' }
    }
    const { error } = await service
      .from('conversations')
      .update({
        lead_id: leadId,
        deal_id: existingByThread.deal_id ?? dealId ?? null,
        ...(contactRef ? { provider_contact_ref: contactRef } : {}),
      })
      .eq('id', existingByThread.id)
      .eq('workspace_id', workspaceId)
    if (error) return { error: toUserMessage(error, 'Não foi possível abrir a conversa.') }
    return { conversationId: existingByThread.id }
  }

  // 4. Cria a conversa.
  const { data: created, error: createErr } = await supabase
    .from('conversations')
    .insert({
      channel_connection_id: connection.id,
      contact_handle: canonicalThread,
      contact_name: lead.name,
      lead_id: leadId,
      deal_id: dealId ?? null,
      provider: connection.provider,
      provider_contact_ref: contactRef,
      provider_thread_id: canonicalThread,
      status: 'open',
      unread_count: 0,
      workspace_id: workspaceId,
    })
    .select('id')
    .single()

  if (created) return { conversationId: created.id }
  if (createErr?.code === '23505') {
    const { data: raced } = await service
      .from('conversations')
      .select('id')
      .eq('channel_connection_id', connection.id)
      .eq('provider_thread_id', canonicalThread)
      .maybeSingle()
    if (raced) return { conversationId: raced.id }
  }
  return { error: toUserMessage(createErr, 'Não foi possível criar a conversa.') }
}

/** Adota o wa_id canônico devolvido pela Meta, sem colidir com outra conversa do mesmo canal. */
async function adoptCanonicalWaId(conversation: Conversation, waId: string | null | undefined) {
  const canonical = normalizeWhatsAppPhone(waId)
  if (!canonical || canonical === conversation.provider_thread_id) return
  const { error } = await createServiceClient()
    .from('conversations')
    .update({ contact_handle: canonical, provider_thread_id: canonical })
    .eq('id', conversation.id)
    .eq('workspace_id', conversation.workspace_id)
  if (error && error.code !== '23505') console.warn('[Inbox] Não foi possível ajustar o número da conversa', error.code)
}

async function recordOutbound(
  conversation: Conversation,
  userId: string,
  providerMessageId: string,
  content: string,
  unconfirmed?: { message: string }
): Promise<boolean> {
  const service = createServiceClient()
  const now = new Date().toISOString()
  const { error } = await service.from('messages').insert({
    conversation_id: conversation.id,
    workspace_id: conversation.workspace_id,
    direction: 'outbound',
    sender_type: 'agent',
    sender_id: userId,
    provider_message_id: providerMessageId,
    content_type: 'text',
    content,
    status: unconfirmed ? 'failed' : 'sent',
    ...(unconfirmed ? { status_error_message: unconfirmed.message } : {}),
    provider_timestamp: now,
  })
  // 23505: o eco do provedor chegou antes e já gravou esta mensagem.
  if (error && error.code !== '23505') {
    console.error('[Inbox] Mensagem enviada, mas não gravada no histórico', error.code)
    return false
  }
  if (error?.code === '23505') {
    // O eco não sabe quem enviou: completa o registro com o atendente.
    await service
      .from('messages')
      .update({ sender_id: userId })
      .eq('conversation_id', conversation.id)
      .eq('provider_message_id', providerMessageId)
      .eq('direction', 'outbound')
      .is('sender_id', null)
  }

  await service
    .from('conversations')
    .update({ last_message_at: now, last_message_preview: content.slice(0, 500) })
    .eq('id', conversation.id)
    .eq('workspace_id', conversation.workspace_id)
  return true
}

async function readGraphError(res: Response): Promise<{ code?: number }> {
  const data = (await res.json().catch(() => null)) as { error?: { code?: unknown } } | null
  const code = data?.error?.code
  return typeof code === 'number' ? { code } : {}
}

/**
 * Envia texto pela conversa. Se o provedor recusar, devolve o motivo em português
 * e nada é gravado (o texto volta para a caixa e pode ser reenviado). Se o provedor
 * aceitou, nunca devolve erro (evita reenvio em duplicidade).
 */
export async function sendMessage(
  conversationId: string,
  content: string
): Promise<{ error: string | null; warning?: string }> {
  const text = typeof content === 'string' ? content.trim() : ''
  if (!text) return { error: 'Escreva uma mensagem antes de enviar.' }
  if (text.length > MAX_MESSAGE_LENGTH) return { error: 'A mensagem pode ter no máximo 4.096 caracteres.' }

  const access = await getAccessibleConversation(conversationId)
  if ('error' in access) return { error: access.error ?? 'Conversa não encontrada.' }
  const { conversation, userId } = access

  const credentials = await getChannelCredentials(conversation)
  if (!credentials.data) return { error: credentials.error ?? 'Canal indisponível.' }
  const { access_token: accessToken, external_config: config } = credentials.data

  let providerMessageId: string | null = null

  if (conversation.provider === 'whatsapp_zapi') {
    const instanceId = configString(config, 'instanceId')
    const token = configString(config, 'token')
    if (!instanceId || !token) return { error: 'O canal da Z-API está com a configuração incompleta. Peça a um administrador para reconectar.' }

    const { sendZApiMessage } = await import('@/lib/zapi/client')
    const result = await sendZApiMessage(instanceId, token, conversation.provider_thread_id, text)
    if (result.error) return { error: result.error }
    providerMessageId = result.messageId ?? null
  } else if (conversation.provider === 'whatsapp_cloud') {
    const phoneNumberId = configString(config, 'phoneNumberId')
    if (!accessToken || !phoneNumberId) return { error: 'O WhatsApp oficial está com a configuração incompleta. Peça a um administrador para reconectar.' }

    const { data: lastInbound } = await createServiceClient()
      .from('messages')
      .select('provider_timestamp')
      .eq('conversation_id', conversation.id)
      .eq('direction', 'inbound')
      .order('provider_timestamp', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (!isSessionWindowOpen(lastInbound?.provider_timestamp)) {
      return { error: 'Fora da janela de 24h. Envie um modelo aprovado do WhatsApp para reabrir a conversa.' }
    }

    try {
      const waData = (await sendWhatsappCloudMessagePayload(accessToken, phoneNumberId, {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        text: { body: text },
        to: conversation.provider_thread_id,
        type: 'text',
      })) as { contacts?: Array<{ wa_id?: string }>; messages?: Array<{ id?: string }> }
      providerMessageId = waData.messages?.[0]?.id ?? null
      await adoptCanonicalWaId(conversation, waData.contacts?.[0]?.wa_id)
    } catch (error) {
      console.error('[Inbox] O WhatsApp recusou o envio')
      return { error: describeSendFailure(error, 'Não foi possível enviar pelo WhatsApp. Tente de novo.') }
    }
  } else if (conversation.provider === 'whatsapp_waha') {
    const session = configString(config, 'sessionName')
    const chatId = wahaChatIdOf(conversation)
    if (!session || !chatId) return { error: WAHA_DISCONNECTED_MESSAGE }

    try {
      providerMessageId = await sendWahaText({ session, chatId, text })
    } catch (error) {
      console.error('[Inbox] O WhatsApp (QR code) recusou o envio', error instanceof WahaError ? error.code : 'erro')
      if (error instanceof WahaError && error.timedOut) return recordUnconfirmedWahaSend(conversation, userId, text)
      return { error: describeWahaSendFailure(error, 'Não foi possível enviar pelo WhatsApp. Tente de novo.') }
    }
  } else if (conversation.provider === 'instagram') {
    if (!accessToken) return { error: 'O Instagram está com a configuração incompleta. Peça a um administrador para reconectar.' }

    try {
      const url = new URL('https://graph.instagram.com/v19.0/me/messages')
      url.searchParams.set('access_token', accessToken)
      const igRes = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ recipient: { id: conversation.provider_thread_id }, message: { text } }),
        signal: AbortSignal.timeout(15_000),
      })
      if (!igRes.ok) {
        const graphError = await readGraphError(igRes)
        console.error('[Inbox] O Instagram recusou o envio', graphError.code)
        return {
          error:
            graphError.code === 10 || graphError.code === 551
              ? 'O Instagram só permite responder até 24h depois da última mensagem do contato.'
              : describeSendFailure(graphError, 'Não foi possível enviar pelo Instagram. Tente de novo.'),
        }
      }
      const igData = (await igRes.json().catch(() => ({}))) as { message_id?: unknown }
      providerMessageId = typeof igData.message_id === 'string' ? igData.message_id : null
    } catch {
      return { error: 'O Instagram não respondeu. Tente de novo.' }
    }
  } else {
    return { error: 'Este canal ainda não permite responder pelo Inbox.' }
  }

  const saved = await recordOutbound(conversation, userId, providerMessageId ?? `out_${crypto.randomUUID()}`, text)
  return saved
    ? { error: null }
    : { error: null, warning: 'A mensagem foi enviada, mas pode demorar a aparecer no histórico.' }
}

/**
 * O WAHA não respondeu no prazo, mas a mensagem pode ter saído. Ela fica na
 * conversa como "não confirmada" (com o atendente) e a caixa de texto é limpa,
 * para ninguém reenviar sem querer. Quando o eco do WhatsApp chega, a marca
 * some sozinha (ver confirmPendingSend em lib/waha/ingest.ts).
 */
async function recordUnconfirmedWahaSend(
  conversation: Conversation,
  userId: string,
  text: string
): Promise<{ error: string | null; warning?: string }> {
  const service = createServiceClient()
  // O eco pode ter chegado antes do prazo acabar: então a mensagem já está
  // gravada, só falta dizer quem enviou.
  // Acha uma só e atualiza pelo id: no update, o limit é ignorado e marcaria
  // como deste atendente outras mensagens iguais enviadas pelo celular.
  const { data: echoed } = await service
    .from('messages')
    .select('id')
    .eq('conversation_id', conversation.id)
    .eq('direction', 'outbound')
    .is('sender_id', null)
    .eq('content', text)
    .gte('created_at', new Date(Date.now() - 2 * 60_000).toISOString())
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (echoed) {
    const { error: authorError } = await service
      .from('messages')
      .update({ sender_id: userId })
      .eq('id', echoed.id)
      .is('sender_id', null)
    if (!authorError) return { error: null }
  }

  const saved = await recordOutbound(conversation, userId, `${PENDING_SEND_PREFIX}${crypto.randomUUID()}`, text, {
    message: 'O WhatsApp não confirmou o envio a tempo. Se a mensagem chegou ao cliente, este aviso some sozinho em instantes; se continuar aqui, envie de novo.',
  })
  return {
    error: null,
    warning: saved
      ? 'O WhatsApp demorou para confirmar o envio. A mensagem ficou na conversa como "não confirmada" e o aviso some sozinho se ela chegar ao cliente. Não envie de novo antes de conferir.'
      : 'O WhatsApp demorou para confirmar o envio e ele pode ter saído. Espere um minuto antes de enviar de novo.',
  }
}

// ─── Modelos do WhatsApp ──────────────────────────────────────────────────────

export interface WhatsappTemplate {
  bodyText: string
  category: string | null
  language: string
  name: string
  paramCount: number
}

// Lista modelos APROVADOS da conta conectada. Usados para reabrir conversa fora da
// janela de 24h (única forma permitida pela Meta nesse caso).
export async function listWhatsappTemplates(
  conversationId: string
): Promise<{ data?: WhatsappTemplate[]; error?: string }> {
  const access = await getAccessibleConversation(conversationId)
  if ('error' in access) return { error: access.error }
  const { conversation } = access

  if (conversation.provider !== 'whatsapp_cloud') {
    return { error: 'Modelos só estão disponíveis no WhatsApp oficial.' }
  }

  const credentials = await getChannelCredentials(conversation)
  if (!credentials.data) return { error: credentials.error }
  const wabaId = configString(credentials.data.external_config, 'wabaId')
  if (!credentials.data.access_token || !wabaId) {
    return { error: 'O WhatsApp oficial está com a configuração incompleta. Peça a um administrador para reconectar.' }
  }

  try {
    const raw = await fetchWhatsappCloudTemplates(credentials.data.access_token, wabaId)
    const templates: WhatsappTemplate[] = raw
      .filter((t) => t.status === 'APPROVED')
      .map((t) => {
        const bodyText = t.components?.find((c) => c.type === 'BODY')?.text ?? ''
        return {
          bodyText,
          category: t.category ?? null,
          language: t.language ?? 'pt_BR',
          name: t.name ?? '',
          paramCount: countTemplateBodyParams(bodyText),
        }
      })
      .filter((t) => t.name.length > 0)

    return { data: templates }
  } catch (error) {
    console.error('[Inbox] Falha ao listar modelos do WhatsApp')
    return { error: describeSendFailure(error, 'Não foi possível carregar os modelos aprovados. Tente de novo.') }
  }
}

const templateSendSchema = z.object({
  templateName: z.string().trim().regex(/^[a-z0-9_]{1,512}$/, 'Modelo inválido.'),
  languageCode: z.string().trim().regex(/^[a-z]{2,3}(_[A-Z]{2})?$/, 'Idioma do modelo inválido.'),
  bodyParams: z
    .array(z.string().trim().min(1, 'Preencha todas as variáveis do modelo.').max(1024, 'Uma variável está longa demais.'))
    .max(20),
  previewText: z.string().max(4096),
})

// Envia um modelo aprovado. previewText é o corpo já com os parâmetros
// substituídos, usado apenas para exibir a mensagem no chat.
export async function sendWhatsappTemplate(
  conversationId: string,
  templateName: string,
  languageCode: string,
  bodyParams: string[],
  previewText: string
): Promise<{ error: string | null; warning?: string }> {
  const parsed = templateSendSchema.safeParse({ templateName, languageCode, bodyParams, previewText })
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Dados do modelo inválidos.' }
  const input = parsed.data

  const access = await getAccessibleConversation(conversationId)
  if ('error' in access) return { error: access.error ?? 'Conversa não encontrada.' }
  const { conversation, userId } = access

  if (conversation.provider !== 'whatsapp_cloud') {
    return { error: 'Modelos só estão disponíveis no WhatsApp oficial.' }
  }

  const credentials = await getChannelCredentials(conversation)
  if (!credentials.data) return { error: credentials.error ?? 'Canal indisponível.' }
  const phoneNumberId = configString(credentials.data.external_config, 'phoneNumberId')
  if (!credentials.data.access_token || !phoneNumberId) {
    return { error: 'O WhatsApp oficial está com a configuração incompleta. Peça a um administrador para reconectar.' }
  }

  const components = input.bodyParams.length
    ? [{ parameters: input.bodyParams.map((text) => ({ text, type: 'text' })), type: 'body' }]
    : []

  let providerMessageId: string | null = null
  try {
    const waData = (await sendWhatsappCloudMessagePayload(credentials.data.access_token, phoneNumberId, {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      template: {
        language: { code: input.languageCode },
        name: input.templateName,
        ...(components.length ? { components } : {}),
      },
      to: conversation.provider_thread_id,
      type: 'template',
    })) as { contacts?: Array<{ wa_id?: string }>; messages?: Array<{ id?: string }> }
    providerMessageId = waData.messages?.[0]?.id ?? null
    await adoptCanonicalWaId(conversation, waData.contacts?.[0]?.wa_id)
  } catch (error) {
    console.error('[Inbox] O WhatsApp recusou o modelo')
    return { error: describeSendFailure(error, 'Não foi possível enviar o modelo pelo WhatsApp. Tente de novo.') }
  }

  const messageContent = input.previewText.trim() || `[modelo: ${input.templateName}]`
  const saved = await recordOutbound(conversation, userId, providerMessageId ?? `out_${crypto.randomUUID()}`, messageContent)
  return saved
    ? { error: null }
    : { error: null, warning: 'O modelo foi enviado, mas pode demorar a aparecer no histórico.' }
}

// ─── Contadores ───────────────────────────────────────────────────────────────

/** Total de mensagens não lidas nas conversas que o usuário pode ver (sem o corte de 1.000 linhas). */
export async function getUnreadConversationsCount(): Promise<number> {
  const guard = await requireMember()
  if (!guard.ok) return 0
  const { supabase, workspaceId } = guard.ctx

  const { data, error } = await fetchAllRows<{ unread_count: number }>((from, to) =>
    supabase
      .from('conversations')
      .select('unread_count, id')
      .eq('workspace_id', workspaceId)
      .gt('unread_count', 0)
      .order('id')
      .range(from, to)
  )
  if (error) return 0
  return data.reduce((sum, conv) => sum + (conv.unread_count || 0), 0)
}

export async function getConversationsByLead(leadId: string): Promise<{ data: Conversation[]; error: string | null }> {
  const guard = await requireMember()
  if (!guard.ok) return { data: [], error: guard.error }
  if (!idSchema.safeParse(leadId).success) return { data: [], error: 'Lead não encontrado.' }
  const { supabase, workspaceId } = guard.ctx

  const { data, error } = await supabase
    .from('conversations')
    .select('*')
    .eq('workspace_id', workspaceId)
    .eq('lead_id', leadId)
    .order('last_message_at', { ascending: false })
    .limit(50)

  if (error) return { data: [], error: toUserMessage(error, 'Não foi possível carregar as conversas.') }
  return { data: data ?? [], error: null }
}

/** Dados de contato do lead da conversa (para os botões Ligar / E-mail do painel). */
export async function getConversationLeadContact(
  leadId: string
): Promise<{ data?: { phone: string | null; email: string | null; instagram: string | null }; error?: string }> {
  const guard = await requireMember()
  if (!guard.ok) return { error: guard.error }
  if (!idSchema.safeParse(leadId).success) return { error: 'Lead não encontrado.' }
  const { supabase, workspaceId } = guard.ctx

  const { data } = await supabase
    .from('leads')
    .select('phone, whatsapp, email, instagram')
    .eq('id', leadId)
    .eq('workspace_id', workspaceId)
    .maybeSingle()
  if (!data) return { error: 'Lead não encontrado.' }
  return { data: { phone: data.whatsapp || data.phone || null, email: data.email || null, instagram: data.instagram || null } }
}

/** Há WhatsApp conectado no workspace? (Só o sim/não: Membro não lê channel_connections.) */
export async function hasConnectedWhatsApp(): Promise<boolean> {
  const guard = await requireMember()
  if (!guard.ok) return false
  const { count } = await createServiceClient()
    .from('channel_connections')
    .select('id', { count: 'exact', head: true })
    .eq('workspace_id', guard.ctx.workspaceId)
    .eq('status', 'connected')
    .in('provider', WHATSAPP_PROVIDERS)
  return (count ?? 0) > 0
}
