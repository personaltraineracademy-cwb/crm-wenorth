import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database, Json } from '@/types/supabase'
import type { ApiErrorCode } from '@/lib/api/response'
import { formatIssues } from '@/lib/api/http'
import { addHistoryNoteService } from './history-service'
import { notifyNewLeadOwner } from '@/lib/notifications/team'
import { warnWorkspaceLeadLimit } from '@/lib/channels/inbound'
import { InboundFormLeadSchema, leadOriginColumns, processInboundLead } from './inbound-lead-service'
import { validateFieldValue } from './custom-field-validation'
import {
  buildAnswersNote,
  cleanFormPhone,
  detectContactFields,
  extractTracking,
  flattenFormPayload,
  hasOriginData,
  splitTracking,
  withPageUrlParams,
  type FormAnswer,
  type FormFile,
} from './form-payload'
import { z } from 'zod'

/**
 * Envios de formulário pelo webhook de entrada.
 *
 * Regra: todo envio a um webhook válido e ativo é guardado por inteiro
 * (inbound_webhook_submissions), aconteça o que acontecer depois. Se há nome,
 * e-mail ou telefone, vira (ou atualiza) contato e negócio, com todas as
 * respostas numa nota do histórico e nos campos personalizados mapeados.
 */

type Client = SupabaseClient<Database>

export type SubmissionStatus = 'lead_criado' | 'lead_existente' | 'sem_contato' | 'erro' | 'limite_do_plano'

export interface InboundWebhookConfig {
  id: string
  workspace_id: string
  name: string
  pipeline_id: string | null
  default_stage_id: string | null
  default_owner_id: string | null
  default_tags: string[]
  default_product: string | null
  field_map: Json
}

export const CONFIG_COLUMNS =
  'id, workspace_id, name, pipeline_id, default_stage_id, default_owner_id, default_tags, default_product, field_map'

export interface SubmissionOutcome {
  /** Status HTTP sugerido para a resposta. */
  httpStatus: number
  status: SubmissionStatus
  submissionId: string | null
  contactId: string | null
  dealId: string | null
  error?: { code: ApiErrorCode; message: string; details?: unknown }
  duplicate?: boolean
}

export interface SubmissionInput {
  supabase: Client
  config: InboundWebhookConfig
  contentType: string
  /** Corpo já lido (objeto, lista ou texto). */
  payload: unknown
  files?: FormFile[]
  /** Parâmetros da URL do webhook (utm_*, etc.). */
  query?: Record<string, string>
  bodyHash?: string | null
}

const DUPLICATE_WINDOW_MS = 10 * 60_000
const KEEP_PER_WEBHOOK = 500
const RAW_LIMIT = 90_000

// ─── Utilidades ───────────────────────────────────────────────────────────────

/** Converte qualquer valor lido do corpo em JSON seguro para o banco (sem NUL, com profundidade limitada). */
function toJson(value: unknown, depth = 0): Json {
  if (typeof value === 'string') return value.replace(/\u0000/g, '')
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'boolean') return value
  if (value === null || value === undefined) return null
  if (depth > 12) return null
  if (Array.isArray(value)) return value.map((v) => toJson(v, depth + 1))
  if (typeof value === 'object') {
    const out: { [key: string]: Json } = {}
    for (const [k, v] of Object.entries(value)) out[k.replace(/\u0000/g, '')] = toJson(v, depth + 1)
    return out
  }
  return null
}

function rawForStorage(payload: unknown): Json {
  const json = toJson(payload)
  const text = JSON.stringify(json) ?? ''
  if (text.length <= RAW_LIMIT) return json
  return { _truncado: true, _parcial: text.slice(0, RAW_LIMIT) }
}

function answersForStorage(answers: FormAnswer[]): Json {
  return answers.map((a) => ({
    key: a.key.replace(/\u0000/g, ''),
    label: a.label.replace(/\u0000/g, ''),
    value: a.value.replace(/\u0000/g, ''),
  }))
}

function toFieldMap(value: Json): Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(value)) if (typeof v === 'string') out[k] = v
  return out
}

/** Telefone para usar como nome quando o formulário não pergunta o nome. */
function formatPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '')
  const local = digits.length >= 12 && digits.startsWith('55') ? digits.slice(2) : digits
  if (local.length === 11) return `(${local.slice(0, 2)}) ${local.slice(2, 7)}-${local.slice(7)}`
  if (local.length === 10) return `(${local.slice(0, 2)}) ${local.slice(2, 6)}-${local.slice(6)}`
  return phone.trim()
}

// ─── Banco ────────────────────────────────────────────────────────────────────

export async function loadWebhookConfig(supabase: Client, webhookId: string, workspaceId: string): Promise<InboundWebhookConfig | null> {
  const { data } = await supabase
    .from('inbound_webhooks')
    .select(CONFIG_COLUMNS)
    .eq('id', webhookId)
    .eq('workspace_id', workspaceId)
    .maybeSingle()
  return data
}

/** Mesmo corpo recebido neste webhook nos últimos 10 minutos (reenvio automático)? */
export async function findRecentDuplicate(supabase: Client, webhookId: string, bodyHash: string): Promise<SubmissionOutcome | null> {
  const since = new Date(Date.now() - DUPLICATE_WINDOW_MS).toISOString()
  const { data } = await supabase
    .from('inbound_webhook_submissions')
    .select('id, status, contact_id, deal_id')
    .eq('webhook_id', webhookId)
    .eq('body_hash', bodyHash)
    .neq('status', 'erro')
    .gte('received_at', since)
    .order('received_at', { ascending: false })
    .limit(1)
  const row = data?.[0]
  if (!row) return null
  const status = row.status as SubmissionStatus
  return { httpStatus: 200, status, submissionId: row.id, contactId: row.contact_id, dealId: row.deal_id, duplicate: true }
}

/** Mantém só os últimos 500 envios do webhook (barato: usa o índice por data). */
async function pruneSubmissions(supabase: Client, webhookId: string): Promise<void> {
  const { data } = await supabase
    .from('inbound_webhook_submissions')
    .select('received_at')
    .eq('webhook_id', webhookId)
    .order('received_at', { ascending: false })
    .range(KEEP_PER_WEBHOOK - 1, KEEP_PER_WEBHOOK - 1)
  const edge = data?.[0]?.received_at
  if (!edge) return
  await supabase.from('inbound_webhook_submissions').delete().eq('webhook_id', webhookId).lt('received_at', edge)
}

type Finish = {
  status: SubmissionStatus
  contactId?: string | null
  dealId?: string | null
  errorMessage?: string | null
}

async function finishSubmission(supabase: Client, submissionId: string, f: Finish): Promise<void> {
  const { error } = await supabase
    .from('inbound_webhook_submissions')
    .update({
      status: f.status,
      contact_id: f.contactId ?? null,
      deal_id: f.dealId ?? null,
      error_message: f.errorMessage ?? null,
    })
    .eq('id', submissionId)
  if (error) console.error('[inbound-form] falha ao atualizar o envio:', error.message)
}

/** Guarda um envio que nem chegou a ser lido (corpo ilegível ou grande demais). */
export async function recordUnreadableSubmission(
  supabase: Client,
  config: InboundWebhookConfig,
  contentType: string,
  message: string,
  rawText: string | null
): Promise<string | null> {
  const { data, error } = await supabase
    .from('inbound_webhook_submissions')
    .insert({
      workspace_id: config.workspace_id,
      webhook_id: config.id,
      content_type: contentType.slice(0, 200) || null,
      status: 'erro',
      answers: [],
      raw: rawText === null ? null : { _texto: rawText.replace(/\u0000/g, '').slice(0, RAW_LIMIT) },
      error_message: message,
    })
    .select('id')
    .single()
  if (error) console.error('[inbound-form] falha ao guardar envio ilegível:', error.message)
  await pruneSubmissions(supabase, config.id)
  return data?.id ?? null
}

// ─── Campos personalizados ────────────────────────────────────────────────────

async function saveCustomFields(
  supabase: Client,
  workspaceId: string,
  items: Array<{ fieldId: string; value: string }>,
  entities: { contactId: string; dealId: string; companyId: string | null }
): Promise<void> {
  if (items.length === 0) return
  const ids = Array.from(new Set(items.map((i) => i.fieldId)))
  const { data: defs } = await supabase
    .from('custom_field_definitions')
    .select('*')
    .eq('workspace_id', workspaceId)
    .eq('is_active', true)
    .in('id', ids)
  const byId = new Map((defs ?? []).map((d) => [d.id, d]))

  for (const item of items) {
    const def = byId.get(item.fieldId)
    if (!def) continue
    const entityId = def.entity_type === 'deal' ? entities.dealId : def.entity_type === 'company' ? entities.companyId : entities.contactId
    if (!entityId) continue
    const checked = validateFieldValue(def, item.value)
    if (!checked.ok || checked.value === '') continue // fica só na nota
    const { error } = await supabase.from('custom_field_values').upsert(
      {
        workspace_id: workspaceId,
        field_id: def.id,
        entity_id: entityId,
        value: checked.value,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'field_id, entity_id' }
    )
    if (error) console.error('[inbound-form] falha ao gravar campo personalizado:', error.message)
  }
}

// ─── Histórico de cadastros do lead ───────────────────────────────────────────

const cutOrNull = (value: string | null, max: number) => (value ? value.slice(0, max) : null)

/**
 * Duplo clique ou reenvio enquanto o primeiro ainda processava: o mesmo corpo,
 * no mesmo webhook e para o mesmo lead, vira um cadastro só. Roda DEPOIS de
 * gravar: os dois envios se enxergam e só o mais antigo fica (desempate pelo
 * id), mesmo quando chegam ao mesmo tempo.
 */
async function dropIfLaterTwin(
  supabase: Client,
  mine: { id: string; converted_at: string; lead_id: string; webhook_id: string; submission_id: string },
  bodyHash: string | null
): Promise<void> {
  if (!bodyHash) return
  const since = new Date(Date.now() - DUPLICATE_WINDOW_MS).toISOString()
  const { data: twins } = await supabase
    .from('inbound_webhook_submissions')
    .select('id')
    .eq('webhook_id', mine.webhook_id)
    .eq('body_hash', bodyHash)
    .neq('id', mine.submission_id)
    .gte('received_at', since)
    .limit(20)
  if (!twins || twins.length === 0) return
  const { data: others } = await supabase
    .from('lead_conversions')
    .select('id, converted_at')
    .eq('lead_id', mine.lead_id)
    .in('submission_id', twins.map((t) => t.id))
  const mineTime = Date.parse(mine.converted_at)
  const earlier = (others ?? []).some((o) => {
    const t = Date.parse(o.converted_at)
    return t < mineTime || (t === mineTime && o.id < mine.id)
  })
  if (!earlier) return
  const { error } = await supabase.from('lead_conversions').delete().eq('id', mine.id)
  if (error) console.error('[inbound-form] falha ao remover cadastro repetido:', error.message)
}

/**
 * Guarda o cadastro no histórico permanente do lead (lead_conversions): data e
 * hora, página, UTMs com placement, códigos de clique e todas as respostas.
 * Falha aqui não derruba o envio (o lead já foi criado ou atualizado).
 */
async function recordConversion(
  supabase: Client,
  params: {
    config: InboundWebhookConfig
    submissionId: string
    contactId: string
    dealId: string
    isNewLead: boolean
    tracking: Record<string, string>
    answers: FormAnswer[]
    bodyHash: string | null
  }
): Promise<void> {
  const { columns, extra } = splitTracking(params.tracking)
  const { data, error } = await supabase.from('lead_conversions').insert({
    workspace_id: params.config.workspace_id,
    lead_id: params.contactId,
    deal_id: params.dealId,
    webhook_id: params.config.id,
    submission_id: params.submissionId,
    source_name: params.config.name.slice(0, 200),
    is_new_lead: params.isNewLead,
    page_url: cutOrNull(columns.page_url, 2000),
    referrer: cutOrNull(columns.referrer, 2000),
    utm_source: cutOrNull(columns.utm_source, 500),
    utm_medium: cutOrNull(columns.utm_medium, 500),
    utm_campaign: cutOrNull(columns.utm_campaign, 500),
    utm_term: cutOrNull(columns.utm_term, 500),
    utm_content: cutOrNull(columns.utm_content, 500),
    utm_placement: cutOrNull(columns.utm_placement, 500),
    utm_track: cutOrNull(columns.utm_track, 500),
    gclid: cutOrNull(columns.gclid, 500),
    gbraid: cutOrNull(columns.gbraid, 500),
    wbraid: cutOrNull(columns.wbraid, 500),
    fbclid: cutOrNull(columns.fbclid, 500),
    extra_tracking: toJson(extra) ?? {},
    answers: answersForStorage(params.answers) ?? [],
  })
    .select('id, converted_at')
    .single()
  if (error || !data) {
    console.error('[inbound-form] falha ao gravar o histórico de cadastros:', error?.message)
    return
  }
  await dropIfLaterTwin(
    supabase,
    { id: data.id, converted_at: data.converted_at, lead_id: params.contactId, webhook_id: params.config.id, submission_id: params.submissionId },
    params.bodyHash
  )
}

/**
 * Contato que já existia e se cadastrou de novo: a aba Contato passa a mostrar a
 * origem deste cadastro (página e todas as UTMs juntas, para não misturar
 * cadastros). Envio sem página nem UTM não apaga a origem anterior.
 */
async function refreshLeadOrigin(supabase: Client, workspaceId: string, contactId: string, tracking: Record<string, string>): Promise<void> {
  if (!hasOriginData(tracking)) return
  const { error } = await supabase
    .from('leads')
    .update(
      leadOriginColumns({
        utm_source: tracking.utm_source ?? null,
        utm_medium: tracking.utm_medium ?? null,
        utm_campaign: tracking.utm_campaign ?? null,
        utm_term: tracking.utm_term ?? null,
        utm_content: tracking.utm_content ?? null,
        utm_placement: tracking.utm_placement ?? null,
        utm_track: tracking.utm_track ?? null,
        page_url: tracking.page_url ?? null,
      })
    )
    .eq('id', contactId)
    .eq('workspace_id', workspaceId)
  if (error) console.error('[inbound-form] falha ao atualizar a origem do contato:', error.message)
}

// ─── Processamento ────────────────────────────────────────────────────────────

const OPTIONAL_KEYS = new Set(['email', 'phone', 'company_name', 'job_title', 'estimated_value', 'product', 'notes', 'tags', 'stage_id', 'owner_id'])
const ParseSchema = InboundFormLeadSchema.omit({ name: true })

export async function processFormSubmission(input: SubmissionInput): Promise<SubmissionOutcome> {
  const { supabase, config } = input
  const workspaceId = config.workspace_id

  const flat = flattenFormPayload(input.payload, input.files ?? [])
  const tracking = withPageUrlParams(extractTracking(flat.answers, input.query ?? {}))
  const detected = detectContactFields(flat.answers, toFieldMap(config.field_map))
  const f = detected.fields

  // 1. Guarda o envio logo de cara: nada se perde se o resto falhar.
  const { data: row, error: insertError } = await supabase
    .from('inbound_webhook_submissions')
    .insert({
      workspace_id: workspaceId,
      webhook_id: config.id,
      content_type: input.contentType.slice(0, 200) || null,
      status: 'erro',
      answers: answersForStorage(flat.answers),
      raw: rawForStorage(input.payload),
      utm: toJson(tracking),
      error_message: 'Em processamento.',
      body_hash: input.bodyHash ?? null,
    })
    .select('id')
    .single()
  if (insertError || !row) {
    console.error('[inbound-form] falha ao guardar o envio:', insertError?.message)
    return {
      httpStatus: 500,
      status: 'erro',
      submissionId: null,
      contactId: null,
      dealId: null,
      error: { code: 'INTERNAL_ERROR', message: 'Não foi possível guardar o envio.' },
    }
  }
  const submissionId = row.id

  const fail = async (
    httpStatus: number,
    status: SubmissionStatus,
    code: ApiErrorCode,
    message: string,
    details?: unknown
  ): Promise<SubmissionOutcome> => {
    await finishSubmission(supabase, submissionId, { status, errorMessage: message })
    await pruneSubmissions(supabase, config.id)
    return { httpStatus, status, submissionId, contactId: null, dealId: null, error: { code, message, details } }
  }

  try {
    // 2. Tem como identificar a pessoa?
    if (!f.name && !f.email && !f.phone) {
      await finishSubmission(supabase, submissionId, {
        status: 'sem_contato',
        errorMessage: 'O envio não tinha nome, e-mail nem telefone; foi guardado sem criar lead.',
      })
      await pruneSubmissions(supabase, config.id)
      return { httpStatus: 202, status: 'sem_contato', submissionId, contactId: null, dealId: null }
    }

    // 3. Monta o lead. Campos opcionais inválidos saem (ficam na nota); o resto recusa.
    const defaults = config.default_tags ?? []
    const incomingTags = f.tags ? f.tags.split(',') : []
    const candidate: Record<string, unknown> = {
      email: f.email,
      phone: cleanFormPhone(f.phone),
      company_name: f.company_name,
      job_title: f.job_title,
      estimated_value: f.estimated_value,
      notes: f.notes,
      pipeline_id: config.pipeline_id ?? f.pipeline_id,
      stage_id: config.default_stage_id ? undefined : f.stage_id,
      owner_id: config.default_owner_id ? undefined : f.owner_id,
      tags: [...defaults, ...incomingTags],
      product: f.product ?? config.default_product ?? undefined,
      source: config.name,
    }
    if (!candidate.pipeline_id) {
      return fail(422, 'erro', 'UNPROCESSABLE', 'Este webhook não tem funil configurado e o envio não informou pipeline_id.')
    }

    let parsed: z.output<typeof ParseSchema> | null = null
    let lastIssues: z.ZodError | null = null
    for (let attempt = 0; attempt < 12 && !parsed; attempt++) {
      const result = ParseSchema.safeParse(candidate)
      if (result.success) {
        parsed = result.data
        break
      }
      lastIssues = result.error
      const bad = new Set(result.error.issues.map((i) => String(i.path[0] ?? '')))
      const removable = Array.from(bad).filter((k) => OPTIONAL_KEYS.has(k))
      if (removable.length === 0 || removable.length < bad.size) break
      for (const k of removable) delete candidate[k]
    }
    if (!parsed) {
      const issues = lastIssues ? formatIssues(lastIssues) : []
      return fail(400, 'erro', 'VALIDATION_ERROR', 'Dados do envio inválidos para criar o lead.', issues)
    }

    const fullName = (f.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 200)
    const name = fullName || parsed.email || (parsed.phone ? formatPhone(parsed.phone) : '')
    if (!name) {
      await finishSubmission(supabase, submissionId, {
        status: 'sem_contato',
        errorMessage: 'Nome, e-mail e telefone vieram inválidos; o envio foi guardado sem criar lead.',
      })
      await pruneSubmissions(supabase, config.id)
      return { httpStatus: 202, status: 'sem_contato', submissionId, contactId: null, dealId: null }
    }

    // 4. Cria ou atualiza contato e negócio.
    const result = await processInboundLead({ ...parsed, name }, workspaceId, supabase, {
      defaultStageId: config.default_stage_id,
      defaultOwnerId: config.default_owner_id,
      actorUserId: null,
      // UTMs (do corpo ou da URL do webhook) viram campos de origem do lead e do negócio.
      tracking: {
        utm_source: tracking.utm_source ?? null,
        utm_medium: tracking.utm_medium ?? null,
        utm_campaign: tracking.utm_campaign ?? null,
        utm_term: tracking.utm_term ?? null,
        utm_content: tracking.utm_content ?? null,
        utm_placement: tracking.utm_placement ?? null,
        utm_track: tracking.utm_track ?? null,
        page_url: tracking.page_url ?? null,
        origin: 'Formulário',
      },
    })
    if (result.error) {
      const status: SubmissionStatus = result.error.code === 'PLAN_LIMIT' ? 'limite_do_plano' : 'erro'
      await finishSubmission(supabase, submissionId, { status, errorMessage: result.error.message })
      if (status === 'limite_do_plano') await warnWorkspaceLeadLimit(supabase, workspaceId)
      await pruneSubmissions(supabase, config.id)
      return {
        httpStatus: result.error.status,
        status,
        submissionId,
        contactId: null,
        dealId: null,
        error: { code: result.error.code, message: result.error.message },
      }
    }

    const { contact_id: contactId, deal_id: dealId, company_id: companyId, action } = result.data

    // 5. Todas as respostas na nota do histórico e nos campos personalizados.
    const note = buildAnswersNote(config.name, flat.answers, tracking)
    const noteResult = await addHistoryNoteService(dealId, workspaceId, note, null, supabase)
    if (noteResult.error) console.error('[inbound-form] falha ao gravar a nota das respostas:', noteResult.error)
    await saveCustomFields(supabase, workspaceId, detected.custom, { contactId, dealId, companyId })

    const status: SubmissionStatus = action === 'contact_created_deal_created' ? 'lead_criado' : 'lead_existente'

    // 6. Histórico de cadastros e origem mais recente no contato.
    await recordConversion(supabase, {
      config,
      submissionId,
      contactId,
      dealId,
      isNewLead: status === 'lead_criado',
      tracking,
      answers: flat.answers,
      bodyHash: input.bodyHash ?? null,
    })
    if (status === 'lead_existente') await refreshLeadOrigin(supabase, workspaceId, contactId, tracking)

    await finishSubmission(supabase, submissionId, { status, contactId, dealId })
    if (status === 'lead_criado') {
      await notifyNewLeadOwner(supabase, {
        workspaceId,
        dealId,
        leadId: contactId,
        title: `Novo lead do formulário: ${name}`,
        body: `Chegou pelo formulário "${config.name}" e virou negócio no funil, com você como responsável.`,
      })
    }
    await pruneSubmissions(supabase, config.id)
    return { httpStatus: status === 'lead_criado' ? 201 : 200, status, submissionId, contactId, dealId }
  } catch (err) {
    console.error('[inbound-form] erro inesperado:', err)
    return fail(500, 'erro', 'INTERNAL_ERROR', 'Erro inesperado ao processar o envio.')
  }
}
