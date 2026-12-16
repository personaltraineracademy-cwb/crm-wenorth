/**
 * Peças comuns dos webhooks de entrada (WhatsApp Cloud, Instagram, Z-API).
 * Rodam com service role: quem chama já autenticou a requisição (assinatura/segredo).
 */
import crypto from 'crypto'
import { createServiceClient } from '@/lib/supabase/service'
import type { ChannelConnection, Conversation, Database } from '@/types/supabase'
import { buildBrazilPhoneVariants, normalizeWhatsAppPhone } from './whatsapp-cloud'
import { phoneSuffix } from './phone'
import { notifyNewLeadOwner } from '@/lib/notifications/team'

type ServiceClient = ReturnType<typeof createServiceClient>
type ChannelProvider = Database['public']['Enums']['channel_provider']
type MessageInsert = Database['public']['Tables']['messages']['Insert']

/** Comparação de segredos em tempo constante. */
export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a, 'utf8')
  const right = Buffer.from(b, 'utf8')
  if (left.length !== right.length) {
    // Compara mesmo assim para não revelar o tamanho pelo tempo de resposta.
    crypto.timingSafeEqual(left, left)
    return false
  }
  return crypto.timingSafeEqual(left, right)
}

/** Confere o cabeçalho X-Hub-Signature-256 da Meta. Sem segredo configurado, recusa. */
export function verifyMetaSignature(bodyText: string, header: string | null, appSecret: string | undefined): boolean {
  if (!header || !appSecret) return false
  const match = /^sha256=([a-f0-9]{64})$/i.exec(header.trim())
  if (!match) return false
  const expected = crypto.createHmac('sha256', appSecret).update(bodyText).digest('hex')
  return safeEqual(match[1].toLowerCase(), expected)
}

/** Lê o JSON sem lançar erro. */
export function parseJsonObject(bodyText: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(bodyText)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null
  } catch {
    return null
  }
}

/** Instante do provedor (segundos ou milissegundos) em ISO; ausente ou inválido = agora. */
export function toProviderTimestamp(value: unknown): string {
  const numeric = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN
  if (!Number.isFinite(numeric) || numeric <= 0) return new Date().toISOString()
  const ms = numeric > 9_999_999_999 ? numeric : numeric * 1000
  const date = new Date(ms)
  if (Number.isNaN(date.getTime())) return new Date().toISOString()
  // Hora no futuro (relógio errado do provedor) vira agora, para não "fixar" a conversa no topo.
  return date.getTime() > Date.now() + 5 * 60 * 1000 ? new Date().toISOString() : date.toISOString()
}

/**
 * Procura o lead pelo telefone, aceitando máscara, com/sem 55 e com/sem 9º dígito.
 * Filtra no banco pelos últimos dígitos e compara as variantes no código.
 */
export async function findLeadIdByPhone(workspaceId: string, phone: string | null | undefined, service?: ServiceClient) {
  const digits = normalizeWhatsAppPhone(phone)
  if (!digits || digits.length < 8) return null

  const wanted = new Set(buildBrazilPhoneVariants(digits))
  const suffix = phoneSuffix(digits)
  const supabase = service ?? createServiceClient()
  const { data } = await supabase
    .from('leads')
    .select('id, phone, whatsapp, created_at')
    .eq('workspace_id', workspaceId)
    .or(`phone.ilike.%${suffix},whatsapp.ilike.%${suffix}`)
    .order('created_at', { ascending: true })
    .limit(500)

  for (const lead of data ?? []) {
    for (const value of [lead.whatsapp, lead.phone]) {
      const variants = buildBrazilPhoneVariants(value)
      if (variants.some((variant) => wanted.has(variant))) return lead.id
    }
  }
  return null
}

/** Procura o lead pelo @ do Instagram (com ou sem @, sem diferenciar maiúsculas). */
export async function findLeadIdByInstagram(workspaceId: string, handle: string | null | undefined, service?: ServiceClient) {
  const clean = handle?.trim().replace(/^@/, '')
  if (!clean || !/^[A-Za-z0-9._]{1,30}$/.test(clean)) return null
  const supabase = service ?? createServiceClient()
  const { data } = await supabase
    .from('leads')
    .select('id')
    .eq('workspace_id', workspaceId)
    .or(`instagram.ilike.${clean},instagram.ilike.@${clean}`)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle()
  return data?.id ?? null
}

type GetOrCreateInput = {
  connection: Pick<ChannelConnection, 'id' | 'workspace_id'>
  provider: ChannelProvider
  threadId: string
  /** Formas equivalentes do mesmo contato (ex.: com/sem 9º dígito). */
  threadVariants?: string[]
  contactName?: string | null
  contactHandle?: string | null
  contactAvatarUrl?: string | null
  leadId?: string | null
}

/**
 * Acha a conversa do contato (por qualquer variante do identificador) ou cria.
 * Duas entregas ao mesmo tempo não criam duas conversas: a UNIQUE
 * (channel_connection_id, provider_thread_id) recusa a segunda e relemos.
 * O lead é vinculado só quando a conversa ainda não tem lead.
 */
export async function getOrCreateConversation(input: GetOrCreateInput, service?: ServiceClient): Promise<Conversation | null> {
  const supabase = service ?? createServiceClient()
  const lookup = Array.from(new Set([input.threadId, ...(input.threadVariants ?? [])]))

  const select = () =>
    supabase
      .from('conversations')
      .select('*')
      .eq('channel_connection_id', input.connection.id)
      .in('provider_thread_id', lookup)
      .order('last_message_at', { ascending: false })
      .limit(1)
      .maybeSingle()

  let { data: conversation } = await select()

  if (!conversation) {
    const { data: created, error } = await supabase
      .from('conversations')
      .insert({
        channel_connection_id: input.connection.id,
        contact_avatar_url: input.contactAvatarUrl ?? null,
        contact_handle: input.contactHandle ?? input.threadId,
        contact_name: input.contactName ?? input.threadId,
        lead_id: input.leadId ?? null,
        provider: input.provider,
        provider_thread_id: input.threadId,
        status: 'open',
        unread_count: 0,
        workspace_id: input.connection.workspace_id,
      })
      .select('*')
      .single()

    if (created) return created
    if (error?.code === '23505') {
      conversation = (await select()).data
    } else {
      console.error('[Inbox] Falha ao criar conversa', error?.code)
      return null
    }
  }

  if (conversation && input.leadId && !conversation.lead_id) {
    const { data: updated } = await supabase
      .from('conversations')
      .update({ lead_id: input.leadId })
      .eq('id', conversation.id)
      .is('lead_id', null)
      .select('*')
      .maybeSingle()
    if (updated) conversation = updated
  }

  return conversation ?? null
}

// ─── Funil automático ─────────────────────────────────────────────────────────

export type RoutingStatus =
  | 'routed'
  | 'already_routed'
  | 'disabled'
  | 'no_pipeline'
  | 'no_stage'
  | 'no_owner'
  | 'lead_limit'
  | 'not_found'
  | 'error'

/**
 * Garante lead e negócio para a conversa, no funil configurado em
 * Configurações → Canais (ou no funil padrão). Vale para todos os canais.
 * Toda a regra mora no banco (função route_new_conversation), que trava a
 * conversa para não criar dois negócios quando chegam duas mensagens juntas.
 * Falha aqui não derruba a mensagem: ela já está gravada, e a próxima
 * mensagem da mesma conversa tenta de novo.
 */
export async function routeConversation(
  input: { conversationId: string; existingLeadId?: string | null; contactName?: string | null; phone?: string | null; instagram?: string | null },
  service?: ServiceClient
): Promise<RoutingStatus> {
  const supabase = service ?? createServiceClient()
  const { data, error } = await supabase.rpc('route_new_conversation', {
    p_conversation_id: input.conversationId,
    p_existing_lead_id: input.existingLeadId ?? null,
    p_contact_name: input.contactName ?? null,
    p_phone: input.phone ?? null,
    p_instagram: input.instagram ?? null,
  })
  if (error) {
    console.error('[Inbox] Falha ao enviar a conversa para o funil', error.code)
    return 'error'
  }
  const outcome = data && typeof data === 'object' && !Array.isArray(data) ? data : null
  const status = outcome?.status
  const result = typeof status === 'string' ? (status as RoutingStatus) : 'error'
  if (result === 'lead_limit') await warnLeadLimit(supabase, input.conversationId)
  if (result === 'routed' && outcome?.created_deal === true && typeof outcome.deal_id === 'string') {
    await warnNewConversationOwner(supabase, input.conversationId, outcome.deal_id, typeof outcome.lead_id === 'string' ? outcome.lead_id : null)
  }
  return result
}

const CHANNEL_LABELS: Record<string, string> = {
  whatsapp_waha: 'WhatsApp',
  whatsapp_cloud: 'WhatsApp',
  whatsapp_zapi: 'WhatsApp',
  instagram: 'Instagram',
}

/** Conversa nova virou lead e negócio: avisa o responsável no sino. */
async function warnNewConversationOwner(supabase: ServiceClient, conversationId: string, dealId: string, leadId: string | null): Promise<void> {
  const { data: conversation } = await supabase
    .from('conversations')
    .select('workspace_id, provider, contact_name')
    .eq('id', conversationId)
    .maybeSingle()
  if (!conversation) return
  const channel = CHANNEL_LABELS[conversation.provider] ?? 'canal de mensagens'
  const name = conversation.contact_name?.trim() || 'Contato sem nome'
  await notifyNewLeadOwner(supabase, {
    workspaceId: conversation.workspace_id,
    dealId,
    leadId,
    title: `Nova conversa no ${channel}: ${name}`,
    body: 'Virou lead e negócio no funil, com você como responsável. Responda pela caixa de entrada.',
  })
}

/** Um aviso por dia, no máximo, para não encher o sino a cada mensagem. */
const LEAD_LIMIT_WARNING_EVERY_MS = 24 * 60 * 60 * 1000

/**
 * Plano Free no limite de leads: a conversa chegou, mas o lead e o negócio não
 * foram criados. Sem aviso, parecia que o WhatsApp tinha parado. Avisa os
 * admins no sino (uma vez por dia), com o caminho para o upgrade.
 */
async function warnLeadLimit(supabase: ServiceClient, conversationId: string): Promise<void> {
  const { data: conversation } = await supabase.from('conversations').select('workspace_id').eq('id', conversationId).maybeSingle()
  if (conversation) await warnWorkspaceLeadLimit(supabase, conversation.workspace_id)
}

/** Mesmo aviso, para qualquer entrada de lead (conversa, formulário). */
export async function warnWorkspaceLeadLimit(supabase: ServiceClient, workspaceId: string): Promise<void> {
  try {
    const since = new Date(Date.now() - LEAD_LIMIT_WARNING_EVERY_MS).toISOString()
    const { count } = await supabase
      .from('notifications')
      .select('id', { count: 'exact', head: true })
      .eq('workspace_id', workspaceId)
      .eq('event_type', 'plan_lead_limit')
      .gte('created_at', since)
    if ((count ?? 0) > 0) return
    const { data: admins } = await supabase.from('workspace_members').select('user_id').eq('workspace_id', workspaceId).eq('role', 'admin')
    if (!admins?.length) return
    await supabase.from('notifications').insert(
      admins.map((admin) => ({
        workspace_id: workspaceId,
        user_id: admin.user_id,
        event_type: 'plan_lead_limit',
        title: 'Limite de leads do plano Free atingido',
        body: 'Novas conversas continuam chegando na caixa de entrada e os envios de formulário ficam guardados, mas nenhum vira lead nem negócio. Faça o upgrade para o Pro para voltar a criar automaticamente.',
      }))
    )
  } catch (error) {
    console.error('[Inbox] Falha ao avisar o limite de leads', error instanceof Error ? error.message : error)
  }
}

/** Telefone para exibir como nome quando o contato não tem nome: "+55 11 99999-8888". */
export function displayPhone(digits: string | null | undefined): string | null {
  const clean = digits?.replace(/\D/g, '')
  if (!clean) return null
  if (clean.startsWith('55') && (clean.length === 12 || clean.length === 13)) {
    const rest = clean.slice(4)
    return `+55 ${clean.slice(2, 4)} ${rest.slice(0, rest.length - 4)}-${rest.slice(-4)}`
  }
  return `+${clean}`
}

export type InsertOutcome = 'inserted' | 'duplicate' | 'error'

/** Grava a mensagem; repetida (mesmo provider_message_id na conversa) é ignorada. */
export async function insertMessage(row: MessageInsert, service?: ServiceClient): Promise<InsertOutcome> {
  const supabase = service ?? createServiceClient()
  const { error } = await supabase.from('messages').insert(row)
  if (!error) return 'inserted'
  if (error.code === '23505') return 'duplicate'
  console.error('[Inbox] Falha ao gravar mensagem', error.code)
  return 'error'
}

/**
 * Atualiza prévia, hora e não lidas da conversa depois de uma mensagem NOVA.
 * - A prévia e a hora só avançam (mensagem atrasada não "volta" a conversa).
 * - O contador é incrementado com troca condicional (lê, grava só se ninguém mudou
 *   no meio, repete), para duas mensagens simultâneas não perderem uma.
 */
export async function applyMessageToConversation(
  conversationId: string,
  update: { timestamp: string; preview: string | null; incrementUnread: boolean; contactName?: string | null },
  service?: ServiceClient
) {
  const supabase = service ?? createServiceClient()
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const { data: current } = await supabase
      .from('conversations')
      .select('unread_count, last_message_at, last_message_preview, contact_name')
      .eq('id', conversationId)
      .maybeSingle()
    if (!current) return

    const isNewer =
      !current.last_message_preview ||
      new Date(update.timestamp).getTime() >= new Date(current.last_message_at).getTime()

    const nextUnread = update.incrementUnread ? current.unread_count + 1 : current.unread_count
    if (!isNewer && nextUnread === current.unread_count && (current.contact_name || !update.contactName)) return

    const { data: saved } = await supabase
      .from('conversations')
      .update({
        ...(isNewer ? { last_message_at: update.timestamp, last_message_preview: update.preview } : {}),
        ...(!current.contact_name && update.contactName ? { contact_name: update.contactName } : {}),
        // Mensagem nova do contato reabre conversa resolvida.
        ...(update.incrementUnread ? { status: 'open' as const } : {}),
        unread_count: nextUnread,
      })
      .eq('id', conversationId)
      .eq('unread_count', current.unread_count)
      .eq('last_message_at', current.last_message_at)
      .select('id')
      .maybeSingle()

    if (saved) return
  }
  console.warn('[Inbox] Não foi possível atualizar a conversa após 5 tentativas', conversationId)
}

/** Prévia que a lista de conversas sabe exibir ("[imagem]" vira "📷 Imagem"). */
export function previewFor(kind: 'text' | 'image' | 'audio' | 'video' | 'document', text: string | null | undefined) {
  const clean = text?.trim()
  if (clean) return clean.slice(0, 500)
  switch (kind) {
    case 'image':
      return '[imagem]'
    case 'audio':
      return '[audio]'
    case 'video':
      return '[video]'
    case 'document':
      return '[documento]'
    default:
      return '[mensagem]'
  }
}
