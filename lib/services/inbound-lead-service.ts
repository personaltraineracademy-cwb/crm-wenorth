import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/supabase'
import { canAddLead, getPlanLimitMessage, LEAD_LIMIT_MESSAGE } from '@/lib/limits'
import { parseMoneyInput } from '@/lib/utils/money'
import {
  optionalEmail,
  optionalPhone,
  optionalText,
  requiredName,
  tagList,
  uuid,
} from '@/lib/api/schemas'
import type { ApiErrorCode } from '@/lib/api/response'
import { dispatchEvent } from '@/lib/webhooks/dispatcher'
import { WEBHOOK_EVENTS } from '@/lib/webhooks/events'
import { addDealHistoryEvent, addHistoryNoteService } from './history-service'
import { instantiateStagePlaybookForDeal } from './playbook-service'

/**
 * Entrada de leads (POST /api/v1/inbound/leads e webhook de entrada).
 *
 * Ordem: valida tudo (funil, etapa, responsável, limite do plano) ANTES de
 * gravar; acha o contato existente (e-mail sem diferenciar maiúsculas ou
 * telefone pelos dígitos); cria ou completa o contato; cria o negócio (ou usa
 * o aberto que já existe no funil); aplica as etiquetas sem repetir; grava o
 * histórico e dispara os webhooks de saída, como a tela faz.
 * Se o negócio falhar depois de criar o contato, o contato criado é desfeito.
 */

type Client = SupabaseClient<Database>

/** Campos que o mapeamento do webhook de entrada pode preencher. */
export const INBOUND_TARGET_FIELDS = [
  'name',
  'email',
  'phone',
  'company_name',
  'job_title',
  'tags',
  'product',
  'estimated_value',
  'notes',
  'pipeline_id',
  'stage_id',
  'owner_id',
] as const

/** Valor em dinheiro vindo de formulário: número ou texto ("1.500,00"). */
const inboundMoney = z
  .union([z.number(), z.string()])
  .nullable()
  .optional()
  .transform((value, ctx) => {
    if (value === undefined) return undefined
    const parsed = parseMoneyInput(value)
    if (!parsed.ok) {
      ctx.addIssue({ code: 'custom', message: parsed.error })
      return z.NEVER
    }
    return parsed.value
  })

const InboundLeadObject = z.object({
  name: requiredName(200),
  email: optionalEmail,
  phone: optionalPhone,
  company_name: optionalText(200),
  job_title: optionalText(200),
  pipeline_id: uuid,
  stage_id: uuid.nullable().optional(),
  owner_id: uuid.nullable().optional(),
  tags: tagList.optional(),
  product: optionalText(200),
  estimated_value: inboundMoney,
  source: optionalText(100),
  notes: optionalText(5000),
})

/** API com token: exige e-mail ou telefone. */
export const InboundLeadSchema = InboundLeadObject.refine((d) => !!d.email || !!d.phone, {
  message: 'Informe e-mail ou telefone.',
  path: ['email'],
})

/** Webhook de formulário: aceita só o nome (o contato não tem como ser reconhecido de novo). */
export const InboundFormLeadSchema = InboundLeadObject

export type InboundLeadPayload = z.output<typeof InboundLeadSchema>

export type InboundLeadAction =
  | 'contact_created_deal_created'
  | 'contact_updated_deal_created'
  | 'contact_existing_deal_created'
  | 'contact_updated_deal_existing'
  | 'contact_existing_deal_existing'

export interface InboundLeadResult {
  action: InboundLeadAction
  contact_id: string
  deal_id: string
  company_id: string | null
  dedup_info: {
    contact_was_existing: boolean
    deal_was_existing: boolean
    matched_by: 'email' | 'phone' | null
  }
}

export interface InboundLeadError {
  status: number
  code: ApiErrorCode
  message: string
}

export interface InboundLeadOptions {
  /** Etapa padrão do webhook (se não for mais do funil, usa a primeira etapa aberta). */
  defaultStageId?: string | null
  /** Responsável padrão do webhook (se saiu do workspace, usa o dono do workspace). */
  defaultOwnerId?: string | null
  /** Autor do histórico (admin dono do token). Null no webhook público. */
  actorUserId?: string | null
  /** Origem do formulário (UTMs e "Formulário"): vai para o lead e o negócio novos. */
  tracking?: InboundTracking
}

export interface InboundTracking {
  utm_source?: string | null
  utm_medium?: string | null
  utm_campaign?: string | null
  utm_term?: string | null
  utm_content?: string | null
  /** Só no contato (o negócio não tem essas colunas). */
  utm_placement?: string | null
  utm_track?: string | null
  page_url?: string | null
  /** Texto curto da origem (ex.: "Formulário"). */
  origin?: string | null
}

const cutText = (value: string | null | undefined, max: number) => (value?.trim() ? value.trim().slice(0, max) : null)

/** UTMs que o negócio também guarda. */
function trackingColumns(tracking: InboundTracking | undefined) {
  return {
    utm_source: cutText(tracking?.utm_source, 255),
    utm_medium: cutText(tracking?.utm_medium, 255),
    utm_campaign: cutText(tracking?.utm_campaign, 255),
    utm_term: cutText(tracking?.utm_term, 255),
    utm_content: cutText(tracking?.utm_content, 255),
  }
}

/** Origem completa do contato: UTMs, placement, track e página. */
export function leadOriginColumns(tracking: InboundTracking | undefined) {
  return {
    ...trackingColumns(tracking),
    utm_placement: cutText(tracking?.utm_placement, 500),
    utm_track: cutText(tracking?.utm_track, 255),
    page_url: cutText(tracking?.page_url, 2000),
  }
}

function fail(status: number, code: ApiErrorCode, message: string): { error: InboundLeadError } {
  return { error: { status, code, message } }
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`)
}

export function phoneDigits(phone: string): string {
  return phone.replace(/\D/g, '')
}

/**
 * Chave para comparar telefones do Brasil escritos de jeitos diferentes: tira
 * 00 / 0 / 55 do começo e o 9º dígito do celular ("0055 11 98888-7777",
 * "011988887777" e "11 8888-7777" viram "1188887777").
 */
export function phoneKey(phone: string): string {
  let digits = phoneDigits(phone)
  if (digits.startsWith('00')) digits = digits.slice(2)
  if (digits.startsWith('0') && (digits.length === 11 || digits.length === 12)) digits = digits.slice(1)
  if (digits.startsWith('55') && (digits.length === 12 || digits.length === 13)) digits = digits.slice(2)
  if (digits.length === 11 && digits[2] === '9') digits = digits.slice(0, 2) + digits.slice(3)
  return digits
}

/** Mesmo telefone? Compara pela chave acima (dígitos, sem DDI, prefixo nem 9º dígito). */
export function samePhone(a: string, b: string): boolean {
  const x = phoneKey(a)
  const y = phoneKey(b)
  return x.length >= 8 && x === y
}

async function findContactByEmail(sb: Client, workspaceId: string, email: string): Promise<string | null> {
  const { data } = await sb
    .from('leads')
    .select('id')
    .eq('workspace_id', workspaceId)
    .ilike('email', escapeLike(email))
    .order('created_at', { ascending: true })
    .order('id', { ascending: true })
    .limit(1)
  return data?.[0]?.id ?? null
}

async function findContactByPhone(sb: Client, workspaceId: string, phone: string): Promise<string | null> {
  const digits = phoneDigits(phone)
  if (digits.length < 8) return null
  // Busca larga pelos últimos 8 dígitos (o banco guarda o telefone como foi digitado)
  // e confirma em código comparando só os dígitos.
  // Telefone ou WhatsApp do lead (quem foi cadastrado só com o WhatsApp também conta).
  const pattern = `%${digits.slice(-8).split('').join('%')}%`
  const { data } = await sb
    .from('leads')
    .select('id, phone, whatsapp, created_at')
    .eq('workspace_id', workspaceId)
    .or(`phone.ilike.${pattern},whatsapp.ilike.${pattern}`)
    .order('created_at', { ascending: true })
    .order('id', { ascending: true })
    .limit(200)
  const match = (data ?? []).find(
    (row) => (row.phone && samePhone(row.phone, phone)) || (row.whatsapp && samePhone(row.whatsapp, phone))
  )
  return match?.id ?? null
}

/** Etiqueta pelo nome (sem diferenciar maiúsculas). Cria se não existir; tolera criação simultânea. */
async function ensureTag(sb: Client, workspaceId: string, name: string): Promise<string | null> {
  const find = async () => {
    const { data } = await sb
      .from('tags')
      .select('id')
      .eq('workspace_id', workspaceId)
      .ilike('name', escapeLike(name))
      .order('created_at', { ascending: true })
      .limit(1)
    return data?.[0]?.id ?? null
  }

  const existing = await find()
  if (existing) return existing

  const { data, error } = await sb.from('tags').insert({ workspace_id: workspaceId, name }).select('id').single()
  if (data) return data.id
  if (error?.code === '23505') return find()
  if (error) console.error('[inbound] falha ao criar etiqueta:', error.message)
  return null
}

async function resolveOwner(
  sb: Client,
  workspaceId: string,
  explicitOwnerId: string | null | undefined,
  defaultOwnerId: string | null | undefined
): Promise<{ ownerId: string } | { error: InboundLeadError }> {
  const isMember = async (userId: string) => {
    const { data } = await sb
      .from('workspace_members')
      .select('user_id')
      .eq('workspace_id', workspaceId)
      .eq('user_id', userId)
      .maybeSingle()
    return !!data
  }

  if (explicitOwnerId) {
    if (await isMember(explicitOwnerId)) return { ownerId: explicitOwnerId }
    return fail(422, 'UNPROCESSABLE', 'owner_id não corresponde a um membro deste workspace.')
  }
  if (defaultOwnerId && (await isMember(defaultOwnerId))) return { ownerId: defaultOwnerId }

  const { data: ws } = await sb.from('workspaces').select('owner_id').eq('id', workspaceId).maybeSingle()
  if (!ws?.owner_id) return fail(500, 'INTERNAL_ERROR', 'Workspace sem dono definido.')
  return { ownerId: ws.owner_id }
}

async function resolveStage(
  sb: Client,
  pipelineId: string,
  explicitStageId: string | null | undefined,
  defaultStageId: string | null | undefined
): Promise<{ stageId: string } | { error: InboundLeadError }> {
  const inPipeline = async (stageId: string) => {
    const { data } = await sb
      .from('pipeline_stages')
      .select('id')
      .eq('id', stageId)
      .eq('pipeline_id', pipelineId)
      .maybeSingle()
    return !!data
  }

  if (explicitStageId) {
    if (await inPipeline(explicitStageId)) return { stageId: explicitStageId }
    return fail(422, 'UNPROCESSABLE', 'stage_id não corresponde a uma etapa deste funil.')
  }
  if (defaultStageId && (await inPipeline(defaultStageId))) return { stageId: defaultStageId }

  const { data: first } = await sb
    .from('pipeline_stages')
    .select('id')
    .eq('pipeline_id', pipelineId)
    .eq('status_kind', 'open')
    .order('order_index', { ascending: true })
    .order('id', { ascending: true })
    .limit(1)
  const stageId = first?.[0]?.id
  if (!stageId) return fail(422, 'UNPROCESSABLE', 'O funil não tem etapas abertas para receber o lead.')
  return { stageId }
}

/**
 * Duas entradas iguais ao mesmo tempo podem criar o mesmo registro duas vezes
 * (não há índice único). Depois de criar, se já existe um MAIS ANTIGO igual,
 * desfaz o nosso e usa o dele.
 */
async function olderDuplicateContact(sb: Client, workspaceId: string, contactId: string, email: string | null, phone: string | null): Promise<string | null> {
  const other = email
    ? await findContactByEmail(sb, workspaceId, email)
    : phone
      ? await findContactByPhone(sb, workspaceId, phone)
      : null
  return other && other !== contactId ? other : null
}

async function findOpenDeal(sb: Client, workspaceId: string, contactId: string, pipelineId: string): Promise<string | null> {
  const { data } = await sb
    .from('deals')
    .select('id')
    .eq('workspace_id', workspaceId)
    .eq('lead_id', contactId)
    .eq('pipeline_id', pipelineId)
    .eq('status', 'open')
    .order('created_at', { ascending: true })
    .order('id', { ascending: true })
    .limit(1)
  return data?.[0]?.id ?? null
}

export async function processInboundLead(
  payload: InboundLeadPayload,
  workspaceId: string,
  supabase: Client,
  options: InboundLeadOptions = {}
): Promise<{ data: InboundLeadResult; error?: undefined } | { data?: undefined; error: InboundLeadError }> {
  const source = payload.source || 'API'
  const actor = options.actorUserId ?? null

  // 1. Valida tudo antes de gravar --------------------------------------------
  const { data: pipeline } = await supabase
    .from('pipelines')
    .select('id')
    .eq('id', payload.pipeline_id)
    .eq('workspace_id', workspaceId)
    .maybeSingle()
  if (!pipeline) return fail(422, 'UNPROCESSABLE', 'pipeline_id não corresponde a um funil deste workspace.')

  const stage = await resolveStage(supabase, payload.pipeline_id, payload.stage_id, options.defaultStageId)
  if ('error' in stage) return stage
  const owner = await resolveOwner(supabase, workspaceId, payload.owner_id, options.defaultOwnerId)
  if ('error' in owner) return owner

  const email = payload.email ?? null
  const phone = payload.phone ?? null

  // 2. Contato existente? --------------------------------------------------------
  let contactId: string | null = null
  let matchedBy: 'email' | 'phone' | null = null
  if (email) {
    contactId = await findContactByEmail(supabase, workspaceId, email)
    if (contactId) matchedBy = 'email'
  }
  if (!contactId && phone) {
    contactId = await findContactByPhone(supabase, workspaceId, phone)
    if (contactId) matchedBy = 'phone'
  }

  if (!contactId && !(await canAddLead(workspaceId))) {
    return fail(402, 'PLAN_LIMIT', LEAD_LIMIT_MESSAGE)
  }

  // 3. Empresa -------------------------------------------------------------------
  let companyId: string | null = null
  let companyCreated = false
  if (payload.company_name) {
    const { data: found } = await supabase
      .from('companies')
      .select('id')
      .eq('workspace_id', workspaceId)
      .ilike('name', escapeLike(payload.company_name))
      .order('created_at', { ascending: true })
      .limit(1)
    companyId = found?.[0]?.id ?? null
    if (!companyId) {
      const { data: newCompany, error } = await supabase
        .from('companies')
        .insert({ workspace_id: workspaceId, name: payload.company_name })
        .select('id')
        .single()
      if (error) console.error('[inbound] falha ao criar empresa:', error.message)
      companyId = newCompany?.id ?? null
      companyCreated = !!newCompany
    }
  }

  // 4. Cria ou completa o contato -------------------------------------------------
  const contactWasExisting = !!contactId
  let contactWasUpdated = false
  let contactCreatedNow = false

  if (contactId) {
    const { data: current } = await supabase
      .from('leads')
      .select('email, phone, company, company_id, job_title')
      .eq('id', contactId)
      .eq('workspace_id', workspaceId)
      .single()

    type LeadUpdate = Database['public']['Tables']['leads']['Update']
    const updates: LeadUpdate = {}
    if (!current?.email && email) updates.email = email
    if (!current?.phone && phone) updates.phone = phone
    if (!current?.company && payload.company_name) updates.company = payload.company_name
    if (!current?.company_id && companyId) updates.company_id = companyId
    if (!current?.job_title && payload.job_title) updates.job_title = payload.job_title

    if (Object.keys(updates).length > 0) {
      const { error } = await supabase.from('leads').update(updates).eq('id', contactId).eq('workspace_id', workspaceId)
      if (error) {
        console.error('[inbound] falha ao completar contato:', error.message)
      } else {
        contactWasUpdated = true
      }
    }
  } else {
    const { data: newContact, error } = await supabase
      .from('leads')
      .insert({
        workspace_id: workspaceId,
        name: payload.name,
        email,
        phone,
        company: payload.company_name ?? null,
        company_id: companyId,
        job_title: payload.job_title ?? null,
        owner_id: owner.ownerId,
        status: 'new',
        ...leadOriginColumns(options.tracking),
        origin: options.tracking?.origin?.trim().slice(0, 100) || null,
      })
      .select('id')
      .single()

    if (error || !newContact) {
      if (companyCreated && companyId) await supabase.from('companies').delete().eq('id', companyId)
      const planMessage = getPlanLimitMessage(error)
      if (planMessage) return fail(402, 'PLAN_LIMIT', planMessage)
      console.error('[inbound] falha ao criar contato:', error?.message)
      return fail(500, 'INTERNAL_ERROR', 'Não foi possível criar o contato.')
    }

    contactId = newContact.id
    contactCreatedNow = true

    // Entrada simultânea do mesmo lead: fica o contato mais antigo.
    const older = await olderDuplicateContact(supabase, workspaceId, contactId, email, phone)
    if (older) {
      await supabase.from('leads').delete().eq('id', contactId).eq('workspace_id', workspaceId)
      contactId = older
      contactCreatedNow = false
      matchedBy = email ? 'email' : 'phone'
    }
  }

  const finalContactId: string = contactId
  const contactIsNew = contactCreatedNow

  // 5. Negócio -------------------------------------------------------------------
  let dealId = await findOpenDeal(supabase, workspaceId, finalContactId, payload.pipeline_id)
  let created = false

  if (!dealId) {
    const { data: newDeal, error } = await supabase
      .from('deals')
      .insert({
        workspace_id: workspaceId,
        lead_id: finalContactId,
        pipeline_id: payload.pipeline_id,
        stage_id: stage.stageId,
        company_id: companyId,
        owner_id: owner.ownerId,
        title: payload.name,
        product_name: payload.product ?? null,
        value: payload.estimated_value ?? null,
        ...trackingColumns(options.tracking),
        acquisition_channel: options.tracking?.origin?.trim().slice(0, 255) || null,
      })
      .select('id')
      .single()

    if (error || !newDeal) {
      // Não deixa contato (nem empresa) órfão criado nesta chamada.
      if (contactIsNew) await supabase.from('leads').delete().eq('id', finalContactId).eq('workspace_id', workspaceId)
      if (companyCreated && companyId) await supabase.from('companies').delete().eq('id', companyId)
      console.error('[inbound] falha ao criar negócio:', error?.message)
      if (error?.code === '23514' || error?.code === '23503') {
        return fail(422, 'UNPROCESSABLE', 'Não foi possível criar o negócio com o funil, a etapa ou o responsável informados.')
      }
      return fail(500, 'INTERNAL_ERROR', 'Não foi possível criar o negócio.')
    }
    dealId = newDeal.id
    created = true

    // Entrada simultânea: fica o negócio aberto mais antigo.
    const older = await findOpenDeal(supabase, workspaceId, finalContactId, payload.pipeline_id)
    if (older && older !== dealId) {
      await supabase.from('deals').delete().eq('id', dealId).eq('workspace_id', workspaceId)
      dealId = older
      created = false
    }
  }

  const finalDealId: string = dealId

  // 6. Etiquetas -----------------------------------------------------------------
  for (const tagName of payload.tags ?? []) {
    const tagId = await ensureTag(supabase, workspaceId, tagName)
    if (!tagId) continue
    const { error } = await supabase
      .from('deal_tags')
      .upsert({ deal_id: finalDealId, tag_id: tagId, workspace_id: workspaceId }, { onConflict: 'deal_id,tag_id', ignoreDuplicates: true })
    if (error) console.error('[inbound] falha ao aplicar etiqueta:', error.message)
  }

  // 7. Histórico (no negócio: o contato não tem linha do tempo própria) ----------
  if (created) {
    await addDealHistoryEvent(
      finalDealId,
      workspaceId,
      'deal_created',
      `Negócio criado automaticamente via entrada de lead (${source}).`,
      actor,
      supabase
    )
    instantiateStagePlaybookForDeal(finalDealId, stage.stageId, workspaceId, supabase).catch(() => {})
  }

  const lines: string[] = []
  if (contactIsNew) lines.push(`Contato criado via ${source}.`)
  else if (contactWasUpdated) lines.push(`Lead recebido novamente via ${source}; dados do contato completados.`)
  else lines.push(`Lead recebido novamente via ${source}.`)
  if (!created) lines.push('O negócio aberto neste funil foi mantido.')
  if (payload.notes) lines.push(`Observação: ${payload.notes}`)
  const noteResult = await addHistoryNoteService(finalDealId, workspaceId, lines.join('\n'), actor, supabase)
  if (noteResult.error) console.error('[inbound] falha ao gravar histórico:', noteResult.error)

  // 8. Webhooks de saída (mesmos eventos da tela) ---------------------------------
  if (companyCreated && companyId) {
    dispatchEvent(workspaceId, WEBHOOK_EVENTS.COMPANY_CREATED, { id: companyId, name: payload.company_name }).catch(() => {})
  }
  if (contactIsNew) {
    dispatchEvent(workspaceId, WEBHOOK_EVENTS.CONTACT_CREATED, {
      id: finalContactId,
      name: payload.name,
      email,
      phone,
      company: payload.company_name ?? null,
      job_title: payload.job_title ?? null,
      owner_id: owner.ownerId,
    }).catch(() => {})
  } else if (contactWasUpdated) {
    dispatchEvent(workspaceId, WEBHOOK_EVENTS.CONTACT_UPDATED, { id: finalContactId }).catch(() => {})
  }
  if (created) {
    dispatchEvent(workspaceId, WEBHOOK_EVENTS.DEAL_CREATED, {
      id: finalDealId,
      title: payload.name,
      lead_id: finalContactId,
      pipeline_id: payload.pipeline_id,
      stage_id: stage.stageId,
      owner_id: owner.ownerId,
      value: payload.estimated_value ?? null,
    }).catch(() => {})
  }

  // 9. Resultado -------------------------------------------------------------------
  const contactExisting = contactWasExisting || !contactIsNew
  let action: InboundLeadAction
  if (!contactExisting && created) action = 'contact_created_deal_created'
  else if (contactWasUpdated && created) action = 'contact_updated_deal_created'
  else if (created) action = 'contact_existing_deal_created'
  else if (contactWasUpdated) action = 'contact_updated_deal_existing'
  else action = 'contact_existing_deal_existing'

  return {
    data: {
      action,
      contact_id: finalContactId,
      deal_id: finalDealId,
      company_id: companyId,
      dedup_info: {
        contact_was_existing: contactExisting,
        deal_was_existing: !created,
        matched_by: matchedBy,
      },
    },
  }
}
