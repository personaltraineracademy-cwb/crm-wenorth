/**
 * Entrada das mensagens do WhatsApp por QR code (WAHA) no CRM.
 *
 * Usado pelo aviso em tempo real (/api/webhooks/waha) e pela conferência
 * periódica (/api/cron/waha-sync). Tudo aqui pode rodar duas vezes para a mesma
 * mensagem sem duplicar nada: o WAHA repete avisos e não garante a ordem.
 */
import crypto from 'crypto'
import {
  applyMessageToConversation,
  findLeadIdByPhone,
  insertMessage,
  previewFor,
  routeConversation,
  toProviderTimestamp,
} from '@/lib/channels/inbound'
import { MAX_MEDIA_BYTES, MEDIA_BUCKET, buildCachePath, extensionForType, safeServeType } from '@/lib/channels/media'
import { buildBrazilPhoneVariants } from '@/lib/channels/whatsapp-cloud'
import { createServiceClient } from '@/lib/supabase/service'
import type { Conversation } from '@/types/supabase'
import { WahaError, downloadWahaFile, getWahaLidByPhone, getWahaPhoneByLid } from './client'
import { wahaSessionName } from './config'
import {
  ackToStatus,
  buildWahaMediaReference,
  extractWahaMessage,
  isWahaShortId,
  parseWahaMessageId,
  PENDING_SEND_PREFIX,
  statusesReplaceableBy,
  wahaChatKind,
  type WahaMe,
  type WahaMessage,
} from './payload'
import { formatWhatsAppNumber, readWahaConfig, type WahaConnection } from './session'

type ServiceClient = ReturnType<typeof createServiceClient>

/** Mensagens até 1 minuto antes do corte ainda entram (relógios diferentes). */
const ACCEPT_MARGIN_MS = 60_000
/** Espera pelo registro feito por quem enviou, antes de gravar o eco de um envio do CRM. */
const OWN_SEND_ECHO_WAIT_MS = 2_500
/**
 * O WAHA não garante a ordem dos avisos: a confirmação de entrega, a edição ou a
 * exclusão podem chegar um instante antes da própria mensagem. Quando o alvo
 * ainda não existe, espera este tempo e procura mais uma vez.
 */
const OUT_OF_ORDER_WAIT_MS = 2_000
const UNKNOWN_CONTACT = 'Contato do WhatsApp'
const DELETED_PREVIEW = '🚫 Mensagem apagada'

export type IngestOutcome = 'inserted' | 'duplicate' | 'ignored' | 'error'

// ─── Conversa ─────────────────────────────────────────────────────────────────

/** Valor entre aspas para filtros do PostgREST (só chega aqui texto já validado). */
function quoted(values: string[]): string {
  return values.map((value) => `"${value.replace(/[^0-9a-z@._-]/gi, '')}"`).join(',')
}

type Contact = {
  /** Endereço do chat no WhatsApp ("...@c.us" ou "...@lid"); é para onde respondemos. */
  chatId: string
  /** Telefone em dígitos, quando o WhatsApp informa. */
  phone: string | null
  /** O outro endereço do mesmo contato ("...@lid"), quando o WhatsApp informa. */
  lid: string | null
}

/**
 * Conversa do contato neste canal, procurando pelos dois endereços dele
 * (telefone e LID): o mesmo contato pode chegar por um num aviso e pelo outro no
 * seguinte, e não pode virar duas conversas.
 */
async function findConversation(connectionId: string, contact: Contact, supabase: ServiceClient): Promise<Conversation | null> {
  const threads = contact.phone ? buildBrazilPhoneVariants(contact.phone) : []
  const refs = [contact.chatId]
  if (contact.lid) {
    threads.push(contact.lid)
    if (contact.lid !== contact.chatId) refs.push(contact.lid)
  }
  const filters = [`provider_contact_ref.in.(${quoted(refs)})`]
  if (threads.length > 0) filters.push(`provider_thread_id.in.(${quoted(threads)})`)

  const { data, error } = await supabase
    .from('conversations')
    .select('*')
    .eq('channel_connection_id', connectionId)
    .or(filters.join(','))
    .order('last_message_at', { ascending: false })
    .limit(5)
  // Falha na busca não pode passar por "conversa nova": o aviso volta com erro e o WAHA repete.
  if (error) throw new Error(`Falha ao buscar a conversa (${error.code})`)
  const rows = data ?? []
  // Se o contato já tiver duas conversas antigas (uma por endereço), vale sempre a do telefone.
  return rows.find((row) => !row.provider_thread_id.endsWith('@lid')) ?? rows[0] ?? null
}

function isPlaceholderName(name: string | null | undefined, phone: string | null): boolean {
  if (!name) return true
  const clean = name.trim()
  if (clean === UNKNOWN_CONTACT || clean === 'Contato sem nome') return true
  if (/@(lid|c\.us)$/.test(clean)) return true
  const digits = clean.replace(/\D/g, '')
  return Boolean(phone) && digits.length >= 8 && digits === phone && /^[+\d\s().-]+$/.test(clean)
}

/**
 * Acha a conversa do contato ou cria. O mesmo contato pode aparecer como
 * telefone num aviso e como LID em outro; por isso a busca olha os dois.
 */
async function getOrCreateWahaConversation(
  connection: WahaConnection,
  contact: Contact,
  found: Conversation | null,
  pushName: string | null,
  supabase: ServiceClient
): Promise<Conversation | null> {
  let conversation = found

  if (!conversation) {
    const leadId = contact.phone ? await findLeadIdByPhone(connection.workspace_id, contact.phone, supabase) : null
    const { data: created, error } = await supabase
      .from('conversations')
      .insert({
        channel_connection_id: connection.id,
        contact_handle: contact.phone,
        contact_name: pushName ?? formatWhatsAppNumber(contact.phone) ?? UNKNOWN_CONTACT,
        lead_id: leadId,
        provider: 'whatsapp_waha',
        provider_contact_ref: contact.chatId,
        provider_thread_id: contact.phone ?? contact.chatId,
        status: 'open',
        unread_count: 0,
        workspace_id: connection.workspace_id,
      })
      .select('*')
      .single()
    if (created) return created
    if (error?.code !== '23505') {
      console.error('[WAHA] Falha ao criar conversa', error?.code)
      return null
    }
    // Outra entrega criou a mesma conversa no mesmo instante.
    conversation = await findConversation(connection.id, contact, supabase)
    if (!conversation) return null
  }

  // Mantém a conversa atualizada com o que este aviso trouxe de novo.
  const patch: Partial<Pick<Conversation, 'provider_contact_ref' | 'contact_handle' | 'contact_name' | 'lead_id'>> = {}
  if (conversation.provider_contact_ref !== contact.chatId) patch.provider_contact_ref = contact.chatId
  if (contact.phone && !conversation.contact_handle) patch.contact_handle = contact.phone
  if (pushName && isPlaceholderName(conversation.contact_name, contact.phone)) patch.contact_name = pushName
  if (!conversation.lead_id && contact.phone) {
    const leadId = await findLeadIdByPhone(connection.workspace_id, contact.phone, supabase)
    if (leadId) patch.lead_id = leadId
  }

  if (Object.keys(patch).length > 0) {
    const { data: updated } = await supabase.from('conversations').update(patch).eq('id', conversation.id).select('*').maybeSingle()
    if (updated) conversation = updated
  }

  // Conversa que nasceu só com o LID e agora tem telefone: passa a valer o telefone.
  if (contact.phone && conversation.provider_thread_id.endsWith('@lid')) {
    const { data: upgraded, error } = await supabase
      .from('conversations')
      .update({ provider_thread_id: contact.phone })
      .eq('id', conversation.id)
      .select('*')
      .maybeSingle()
    if (upgraded) conversation = upgraded
    else if (error && error.code !== '23505') console.warn('[WAHA] Não foi possível gravar o telefone da conversa', error.code)

    // O lead criado sem telefone ganha o número agora que o WhatsApp informou.
    if (conversation.lead_id) {
      await supabase
        .from('leads')
        .update({ phone: `+${contact.phone}`, whatsapp: `+${contact.phone}` })
        .eq('id', conversation.lead_id)
        .eq('workspace_id', conversation.workspace_id)
        .is('phone', null)
        .is('whatsapp', null)
    }
  }

  // O nome chegou depois: corrige também o lead e o negócio criados sem nome.
  if (patch.contact_name && conversation.lead_id) {
    await renamePlaceholderLead(conversation, patch.contact_name, contact.phone, supabase)
  }

  return conversation
}

async function renamePlaceholderLead(conversation: Conversation, name: string, phone: string | null, supabase: ServiceClient) {
  if (!conversation.lead_id) return
  const { data: lead } = await supabase
    .from('leads')
    .select('id, name')
    .eq('id', conversation.lead_id)
    .eq('workspace_id', conversation.workspace_id)
    .maybeSingle()
  if (!lead || !isPlaceholderName(lead.name, phone)) return

  const clean = name.slice(0, 200)
  await supabase.from('leads').update({ name: clean }).eq('id', lead.id).eq('name', lead.name)
  if (conversation.deal_id) {
    await supabase.from('deals').update({ title: clean }).eq('id', conversation.deal_id).eq('title', lead.name)
  }
}

// ─── Mídia ────────────────────────────────────────────────────────────────────

let mediaBucketReady = false

async function ensureMediaBucket(supabase: ServiceClient) {
  if (mediaBucketReady) return
  const { error } = await supabase.storage.createBucket(MEDIA_BUCKET, { public: false })
  if (error && !/already exists/i.test(error.message)) return
  mediaBucketReady = true
}

/**
 * Copia a mídia do WAHA para o nosso Storage. O WAHA apaga os arquivos dele
 * depois de um tempo, então quem guarda é o CRM. Devolve false quando não deu
 * (a tela tenta de novo sob demanda, pedindo o arquivo ao WAHA pelo id).
 */
export async function storeWahaMedia(
  message: { id: string; workspace_id: string; conversation_id: string; content_type: string },
  fileUrl: string,
  mimetype: string | null,
  service?: ServiceClient
): Promise<boolean> {
  const supabase = service ?? createServiceClient()
  try {
    const file = await downloadWahaFile(fileUrl)
    if (file.body.byteLength === 0 || file.body.byteLength > MAX_MEDIA_BYTES) return false
    await ensureMediaBucket(supabase)
    const { contentType } = safeServeType(message.content_type, mimetype ?? file.contentType)
    const { error } = await supabase.storage.from(MEDIA_BUCKET).upload(buildCachePath(message), file.body, { contentType, upsert: true })
    return !error
  } catch {
    return false
  }
}

// ─── Mensagens ────────────────────────────────────────────────────────────────

export type IngestOptions = {
  /** Conta conectada, como veio no aviso (para ignorar a conversa "comigo mesmo"). */
  me?: WahaMe | null
  /** Aviso em tempo real (true) ou conferência posterior (false). */
  live?: boolean
  service?: ServiceClient
}

/**
 * O envio demorou e o CRM desistiu de esperar: a mensagem ficou gravada como
 * "não confirmada" (com o atendente). O eco que chega depois só confirma essa
 * linha, em vez de criar outra sem autor.
 */
async function confirmPendingSend(conversationId: string, message: WahaMessage, supabase: ServiceClient): Promise<boolean> {
  const content = message.text?.trim()
  if (message.kind !== 'text' || !content) return false
  const { data: pending } = await supabase
    .from('messages')
    .select('id')
    .eq('conversation_id', conversationId)
    .eq('direction', 'outbound')
    .like('provider_message_id', `${PENDING_SEND_PREFIX}%`)
    .eq('content', content)
    .gte('created_at', new Date(Date.now() - 15 * 60_000).toISOString())
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle()
  if (!pending) return false
  const { data: confirmed } = await supabase
    .from('messages')
    .update({ provider_message_id: message.shortId, status: ackToStatus(message.ack) ?? 'sent', status_error_code: null, status_error_message: null })
    .eq('id', pending.id)
    .like('provider_message_id', `${PENDING_SEND_PREFIX}%`)
    .select('id')
    .maybeSingle()
  return Boolean(confirmed)
}

async function messageExists(conversationId: string, shortId: string, supabase: ServiceClient): Promise<boolean> {
  const { data } = await supabase
    .from('messages')
    .select('id')
    .eq('conversation_id', conversationId)
    .eq('provider_message_id', shortId)
    .limit(1)
    .maybeSingle()
  return Boolean(data)
}

/**
 * A consulta ao WAHA falhou: vale devolver erro para o WAHA repetir o aviso?
 * Só quando ele respondeu com erro (sessão reiniciando, falha interna), que
 * costuma passar em segundos. Servidor fora do ar ou recusando a chave não se
 * resolve repetindo, e a mensagem do cliente não pode ficar esperando por isso.
 * Na conferência periódica nunca: lá a mensagem entra com o que se sabe.
 */
function lookupWorthRetrying(error: unknown, live: boolean): boolean {
  return live && error instanceof WahaError && (error.code === 'failed' || error.code === 'session_not_ready')
}

/**
 * Identifica o contato (telefone e LID) e acha a conversa dele, se já existir.
 *
 * Quando o aviso traz só um dos dois endereços e ainda não há conversa, pergunta
 * o outro ao WAHA antes de criar: sem isso, o mesmo contato viraria duas
 * conversas, dois leads e dois negócios. Se a pergunta falhar de um jeito que
 * costuma ser passageiro, devolve "retry" (o WAHA repete o aviso em seguida);
 * nos outros casos segue com o que tem, para a mensagem não ficar presa.
 */
async function locateContact(
  connection: WahaConnection,
  message: WahaMessage,
  live: boolean,
  supabase: ServiceClient
): Promise<{ contact: Contact; conversation: Conversation | null } | 'retry'> {
  const session = readWahaConfig(connection.external_config).sessionName ?? wahaSessionName(connection.id)

  if (wahaChatKind(message.chatId) === 'phone') {
    const contact: Contact = { chatId: message.chatId, phone: message.chatId.slice(0, message.chatId.indexOf('@')), lid: message.lidHint }
    let conversation = await findConversation(connection.id, contact, supabase)
    if (conversation || contact.lid || !contact.phone) return { contact, conversation }
    try {
      contact.lid = await getWahaLidByPhone(session, contact.phone)
    } catch (error) {
      if (lookupWorthRetrying(error, live)) return 'retry'
    }
    if (contact.lid) conversation = await findConversation(connection.id, contact, supabase)
    return { contact, conversation }
  }

  const contact: Contact = { chatId: message.chatId, phone: message.phoneHint, lid: message.chatId }
  let conversation = await findConversation(connection.id, contact, supabase)
  if (conversation) {
    // Conversa que já tem o telefone gravado: não precisa perguntar de novo ao WAHA.
    if (!contact.phone && /^\d{6,20}$/.test(conversation.provider_thread_id)) contact.phone = conversation.provider_thread_id
    return { contact, conversation }
  }
  if (!contact.phone) {
    try {
      const phoneChatId = await getWahaPhoneByLid(session, message.chatId)
      contact.phone = phoneChatId ? phoneChatId.slice(0, phoneChatId.indexOf('@')) : null
    } catch (error) {
      if (lookupWorthRetrying(error, live)) return 'retry'
    }
    if (contact.phone) conversation = await findConversation(connection.id, contact, supabase)
  }
  return { contact, conversation }
}

/**
 * Grava uma mensagem do WhatsApp (recebida, ou enviada pelo celular/CRM).
 * - Grupos, status, canais e listas de transmissão ficam de fora.
 * - Mensagem anterior à conexão (histórico do celular) fica de fora.
 * - Conversa sem negócio vai para o funil configurado.
 */
export async function ingestWahaMessage(connection: WahaConnection, payload: unknown, options: IngestOptions = {}): Promise<IngestOutcome> {
  const message = extractWahaMessage(payload)
  if (!message) return 'ignored'

  const kind = wahaChatKind(message.chatId)
  if (kind !== 'phone' && kind !== 'lid') return 'ignored'

  const config = readWahaConfig(connection.external_config)
  const ownPhone = options.me?.phone ?? config.phone
  if (kind === 'phone' && ownPhone && message.chatId === `${ownPhone}@c.us`) return 'ignored'
  if (kind === 'lid' && options.me?.lid && message.chatId === options.me.lid) return 'ignored'

  if (message.timestampMs && config.acceptFrom && message.timestampMs < Date.parse(config.acceptFrom) - ACCEPT_MARGIN_MS) {
    return 'ignored'
  }

  const supabase = options.service ?? createServiceClient()
  const located = await locateContact(connection, message, options.live === true, supabase)
  if (located === 'retry') return 'error'
  const { contact } = located
  if (contact.phone && ownPhone && contact.phone === ownPhone) return 'ignored'

  const conversation = await getOrCreateWahaConversation(connection, contact, located.conversation, message.pushName, supabase)
  if (!conversation) return 'error'

  // Mensagem enviada pelo próprio CRM: quem enviou grava com o nome do atendente.
  // O eco só grava se, depois de uma espera curta, o registro ainda não existir
  // (rede de segurança para o caso de o envio ter caído antes de gravar).
  if (message.fromMe && message.source === 'api') {
    if (await messageExists(conversation.id, message.shortId, supabase)) return 'duplicate'
    if (options.live) await new Promise((resolve) => setTimeout(resolve, OWN_SEND_ECHO_WAIT_MS))
    if (await confirmPendingSend(conversation.id, message, supabase)) return 'duplicate'
  }

  const timestamp = toProviderTimestamp(message.timestampMs ?? undefined)
  const fallbackLabel = previewFor(message.kind, null)
  // Documento: nome do arquivo na 1ª linha e legenda (se houver) embaixo.
  // Sem nome, vai "Documento.pdf" (senão a legenda viraria o nome do arquivo).
  const documentName =
    message.kind === 'document'
      ? message.media?.filename?.split(/\r?\n/)[0]?.trim() || (message.text ? `Documento${typeExtension(message.media?.mimetype)}` : null)
      : null
  const content =
    message.kind === 'document'
      ? [documentName, message.text].filter((part): part is string => Boolean(part?.trim())).join('\n') || fallbackLabel
      : (message.text ?? fallbackLabel)
  const messageId = crypto.randomUUID()

  const outcome = await insertMessage(
    {
      id: messageId,
      conversation_id: conversation.id,
      workspace_id: connection.workspace_id,
      direction: message.fromMe ? 'outbound' : 'inbound',
      sender_type: message.fromMe ? 'agent' : 'contact',
      content_type: message.kind,
      content,
      media_url: message.media ? buildWahaMediaReference(message.shortId) : null,
      provider_message_id: message.shortId,
      provider_timestamp: timestamp,
      status: message.fromMe ? (ackToStatus(message.ack) ?? 'sent') : 'delivered',
    },
    supabase
  )
  if (outcome === 'error') return 'error'

  if (outcome === 'inserted') {
    await applyMessageToConversation(
      conversation.id,
      {
        timestamp,
        preview: previewFor(message.kind, message.kind === 'document' ? content : message.text),
        incrementUnread: !message.fromMe,
        contactName: message.pushName,
      },
      supabase
    )

    // Respondeu pelo celular: a conversa foi lida lá, então não fica pendente aqui.
    if (message.fromMe && message.source === 'app') {
      await supabase.from('conversations').update({ unread_count: 0 }).eq('id', conversation.id).gt('unread_count', 0)
    }

    if (message.media?.url && !message.media.failed) {
      await storeWahaMedia(
        { id: messageId, workspace_id: connection.workspace_id, conversation_id: conversation.id, content_type: message.kind },
        message.media.url,
        message.media.mimetype,
        supabase
      )
    }
  }

  // Também na repetição: se a primeira tentativa caiu no meio, o funil ainda é garantido.
  if (!conversation.deal_id) {
    const routed = await routeConversation(
      {
        conversationId: conversation.id,
        existingLeadId: conversation.lead_id,
        contactName: isPlaceholderName(conversation.contact_name, contact.phone)
          ? (message.pushName ?? formatWhatsAppNumber(contact.phone))
          : conversation.contact_name,
        phone: contact.phone ? `+${contact.phone}` : null,
      },
      supabase
    )
    // Falha passageira ao criar o lead: o aviso volta com erro e o WAHA repete
    // (a mensagem já está gravada e não duplica; só o funil é tentado de novo).
    if (routed === 'error') return 'error'
  }

  return outcome
}

// ─── Entrega, edição e exclusão ───────────────────────────────────────────────

type KnownMessage = { id: string; conversation_id: string; content_type: string; content: string | null; provider_timestamp: string; workspace_id: string }

function typeExtension(type: string | null | undefined): string {
  const ext = extensionForType(type)
  return ext ? `.${ext}` : ''
}

/** Mensagens deste canal pelos ids curtos do WhatsApp. */
async function findMessages(connection: WahaConnection, shortIds: string[], supabase: ServiceClient): Promise<KnownMessage[]> {
  const ids = Array.from(new Set(shortIds.filter(isWahaShortId))).slice(0, 50)
  if (ids.length === 0) return []
  const { data, error } = await supabase
    .from('messages')
    // messages tem duas chaves para conversations: sem o nome da chave o PostgREST recusa a consulta.
    .select('id, conversation_id, content_type, content, provider_timestamp, workspace_id, conversations!messages_conversation_id_fkey!inner(channel_connection_id)')
    .eq('workspace_id', connection.workspace_id)
    .in('provider_message_id', ids)
    .eq('conversations.channel_connection_id', connection.id)
  // Falha na busca não pode passar por "mensagem desconhecida": o aviso volta com erro e o WAHA repete.
  if (error) throw new Error(`Falha ao buscar mensagens do canal (${error.code})`)
  return (data ?? []).map((row) => ({
    id: row.id,
    conversation_id: row.conversation_id,
    content_type: row.content_type,
    content: row.content,
    provider_timestamp: row.provider_timestamp,
    workspace_id: row.workspace_id,
  }))
}

/**
 * Como findMessages, mas dá uma segunda chance quando o alvo ainda não chegou
 * (aviso fora de ordem). Só espera em aviso em tempo real de conversa com uma
 * pessoa; grupos e afins nunca são gravados, então não adianta esperar.
 */
async function findMessagesPatiently(
  connection: WahaConnection,
  shortIds: string[],
  options: { live: boolean; chatId: string | null },
  supabase: ServiceClient
): Promise<KnownMessage[]> {
  const found = await findMessages(connection, shortIds, supabase)
  if (found.length > 0 || !options.live) return found
  const kind = options.chatId ? wahaChatKind(options.chatId) : null
  if (kind && kind !== 'phone' && kind !== 'lid') return found
  await new Promise((resolve) => setTimeout(resolve, OUT_OF_ORDER_WAIT_MS))
  return findMessages(connection, shortIds, supabase)
}

/** Troca a prévia da conversa quando a mensagem alterada é a última dela. */
async function refreshPreviewIfLatest(message: KnownMessage, preview: string, supabase: ServiceClient) {
  await supabase
    .from('conversations')
    .update({ last_message_preview: preview })
    .eq('id', message.conversation_id)
    .eq('last_message_at', message.provider_timestamp)
}

/** Aviso de entrega/leitura de uma mensagem que nós enviamos. O estado só avança. */
export async function applyWahaAck(
  connection: WahaConnection,
  payload: Record<string, unknown>,
  service?: ServiceClient,
  live = false
): Promise<number> {
  const status = ackToStatus(payload.ack)
  if (!status) return 0
  const key = parseWahaMessageId(payload.id)
  if (payload.fromMe === false || key?.fromMe === false) return 0

  const raw = payload._data && typeof payload._data === 'object' && !Array.isArray(payload._data) ? (payload._data as Record<string, unknown>) : null
  const extraIds = Array.isArray(raw?.MessageIDs) ? raw.MessageIDs.filter(isWahaShortId) : []
  const shortIds = [...(key ? [key.shortId] : []), ...extraIds]

  const replaceable = statusesReplaceableBy(status)
  if (replaceable.length === 0) return 0

  const supabase = service ?? createServiceClient()
  const found = await findMessagesPatiently(connection, shortIds, { live, chatId: key?.chatId ?? null }, supabase)
  if (found.length === 0) return 0

  const { data } = await supabase
    .from('messages')
    .update({ status })
    .in('id', found.map((row) => row.id))
    .eq('direction', 'outbound')
    .in('status', replaceable)
    .select('id')
  return data?.length ?? 0
}

/** O contato (ou a empresa, pelo celular) editou uma mensagem. */
export async function applyWahaEdit(
  connection: WahaConnection,
  payload: Record<string, unknown>,
  service?: ServiceClient,
  live = false
): Promise<boolean> {
  const targetId = payload.editedMessageId
  const body = typeof payload.body === 'string' ? payload.body.trim().slice(0, 65_000) : ''
  if (!isWahaShortId(targetId) || !body) return false

  // Quem editou precisa ser quem escreveu: o contato só mexe no que ele
  // mandou, a empresa só no que ela mandou. Sem isso, um celular modificado
  // reescreveria no histórico uma proposta enviada pela empresa.
  const key = parseWahaMessageId(payload.id)
  const fromMe = typeof payload.fromMe === 'boolean' ? payload.fromMe : key?.fromMe
  if (fromMe === undefined) return false

  const supabase = service ?? createServiceClient()
  const chatId = key?.chatId ?? null
  const [found] = await findMessagesPatiently(connection, [targetId], { live, chatId }, supabase)
  if (!found) return false

  // Hora da edição (do aviso). Aviso velho repetido depois de uma edição mais
  // nova não pode voltar o texto ao anterior.
  const rawTime = typeof payload.timestamp === 'number' && Number.isFinite(payload.timestamp) && payload.timestamp > 0 ? payload.timestamp : null
  const editedMs = rawTime === null ? Date.now() : Math.min(rawTime > 100_000_000_000 ? rawTime : rawTime * 1000, Date.now())
  const editedAt = new Date(editedMs).toISOString()

  // Documento: a edição troca só a legenda; o nome do arquivo (1ª linha) fica.
  const fileName = found.content_type === 'document' ? (found.content ?? '').split('\n')[0]?.trim() : ''
  const content = fileName && !/^\[documento\]$/i.test(fileName) ? `${fileName}\n${body}` : body

  const { data } = await supabase
    .from('messages')
    .update({ content, edited_at: editedAt })
    .eq('id', found.id)
    .eq('direction', fromMe ? 'outbound' : 'inbound')
    .is('deleted_at', null)
    .or(`edited_at.is.null,edited_at.lt."${editedAt}"`)
    .select('id')
    .maybeSingle()
  if (!data) return false

  if (found.content_type === 'text') await refreshPreviewIfLatest(found, body.slice(0, 500), supabase)
  return true
}

/** Mensagem apagada "para todos": some o conteúdo aqui também, fica só o registro. */
export async function applyWahaRevoke(
  connection: WahaConnection,
  payload: Record<string, unknown>,
  service?: ServiceClient,
  live = false
): Promise<boolean> {
  const after = payload.after && typeof payload.after === 'object' && !Array.isArray(payload.after) ? (payload.after as Record<string, unknown>) : null
  const targetId = isWahaShortId(payload.revokedMessageId) ? payload.revokedMessageId : parseWahaMessageId(after?.id)?.shortId
  if (!targetId) return false

  // Só quem mandou pode apagar "para todos" (mesma regra da edição).
  const key = parseWahaMessageId(after?.id) ?? parseWahaMessageId(payload.id)
  const fromMe = typeof after?.fromMe === 'boolean' ? after.fromMe : typeof payload.fromMe === 'boolean' ? payload.fromMe : key?.fromMe
  if (fromMe === undefined) return false

  const supabase = service ?? createServiceClient()
  const chatId = key?.chatId ?? null
  const [found] = await findMessagesPatiently(connection, [targetId], { live, chatId }, supabase)
  if (!found) return false

  const { data } = await supabase
    .from('messages')
    .update({ content: null, media_url: null, deleted_at: new Date().toISOString() })
    .eq('id', found.id)
    .eq('direction', fromMe ? 'outbound' : 'inbound')
    .is('deleted_at', null)
    .select('id')
    .maybeSingle()
  if (!data) return false

  if (found.content_type !== 'text') {
    await supabase.storage.from(MEDIA_BUCKET).remove([buildCachePath(found)]).catch(() => {})
  }
  await refreshPreviewIfLatest(found, DELETED_PREVIEW, supabase)
  return true
}
