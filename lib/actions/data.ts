'use server'

import { revalidatePath } from 'next/cache'
import { requireMember } from '@/lib/auth/guards'
import { getLeadQuota, getPlanLimitKind, LEAD_LIMIT_MESSAGE } from '@/lib/limits'
import { fetchAllRows } from '@/lib/supabase/fetch-all'
import { createServiceClient } from '@/lib/supabase/service'
import { toUserMessage } from '@/lib/utils/errors'
import type { Database } from '@/types/supabase'
import { csvLine } from '@/components/leads/csv'
import { isLeadStatus, normalizeLeadFields, type LeadStatusValue } from '@/components/leads/lead-rules'
import { phoneKey } from '@/lib/services/inbound-lead-service'
import { dispatchEvent } from '@/lib/webhooks/dispatcher'
import { WEBHOOK_EVENTS } from '@/lib/webhooks/events'

type LeadInsert = Database['public']['Tables']['leads']['Insert']

/** Rótulos em português usados na exportação (e aceitos na importação). */
const STATUS_LABELS: Record<LeadStatusValue, string> = {
  new: 'Novo Lead',
  contacted: 'Contatado',
  proposal: 'Proposta Enviada',
  negotiation: 'Negociação',
  won: 'Fechado Ganho',
  lost: 'Fechado Perdido',
}

const STATUS_ALIASES: Record<string, LeadStatusValue> = {
  novo: 'new', novolead: 'new', lead: 'new',
  contatado: 'contacted', contato: 'contacted', contatorealizado: 'contacted',
  proposta: 'proposal', propostaenviada: 'proposal',
  negociacao: 'negotiation', emnegociacao: 'negotiation',
  ganho: 'won', fechadoganho: 'won', ganhou: 'won', cliente: 'won',
  perdido: 'lost', fechadoperdido: 'lost', perdeu: 'lost',
}

function statusFromText(raw: string): LeadStatusValue | null {
  const value = raw.trim()
  if (!value) return null
  if (isLeadStatus(value.toLowerCase())) return value.toLowerCase() as LeadStatusValue
  const key = value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]/g, '')
  return STATUS_ALIASES[key] ?? null
}

const CSV_HEADERS = ['nome', 'email', 'telefone', 'empresa', 'cargo', 'status', 'anotacoes', 'origem', 'website', 'instagram', 'whatsapp']

/** Linhas por parte da exportação: cada resposta fica bem abaixo do limite de tamanho da hospedagem. */
const EXPORT_PAGE_ROWS = 5_000
const EXPORT_MAX_ROWS = 50_000

/**
 * Uma parte da exportação de leads em CSV, a partir de `offset`. A primeira
 * parte traz o cabeçalho; a tela chama de novo com `nextOffset` até ele vir
 * null e junta as partes.
 */
export async function exportLeadsCSV(offset = 0): Promise<
  | { csv: string; count: number; error: null; nextOffset: number | null; truncated?: boolean }
  | { error: string; csv?: never; count?: never; nextOffset?: never }
> {
  const guard = await requireMember()
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId } = guard.ctx

  const start = Number.isInteger(offset) && offset > 0 ? Math.min(offset, EXPORT_MAX_ROWS) : 0
  const limit = Math.min(EXPORT_PAGE_ROWS, EXPORT_MAX_ROWS - start)

  // Lê em páginas de 1.000, uma linha a mais para saber se ainda há outra parte.
  const { data: leads, error } = await fetchAllRows(
    (from, to) =>
      supabase
        .from('leads')
        .select('id, name, email, phone, company, job_title, status, notes, origin, website, instagram, whatsapp')
        .eq('workspace_id', workspaceId)
        .order('created_at', { ascending: true })
        .order('id', { ascending: true })
        .range(start + from, start + to),
    { maxRows: limit + 1 }
  )

  if (error) return { error: toUserMessage(error, 'Não foi possível exportar os leads.') }

  const hasMore = leads.length > limit
  const rows = leads.slice(0, limit)

  // Separador ";" (padrão do Excel em português); a célula vem protegida contra fórmula.
  const lines = start === 0 ? [csvLine(CSV_HEADERS)] : []
  for (const lead of rows) {
    lines.push(
      csvLine([
        lead.name,
        lead.email,
        lead.phone,
        lead.company,
        lead.job_title,
        STATUS_LABELS[lead.status] ?? lead.status,
        lead.notes,
        lead.origin,
        lead.website,
        lead.instagram,
        lead.whatsapp,
      ])
    )
  }

  const end = start + rows.length
  const truncated = hasMore && end >= EXPORT_MAX_ROWS
  return {
    csv: lines.length > 0 ? lines.join('\r\n') + '\r\n' : '',
    count: rows.length,
    error: null,
    nextOffset: hasMore && !truncated ? end : null,
    truncated,
  }
}

/** Uma linha da planilha já mapeada para os campos do lead. */
export interface ParsedRow {
  /** Linha do arquivo (para o relatório). */
  line?: number
  name: string
  email?: string
  phone?: string
  company?: string
  job_title?: string
  status?: string
  notes?: string
  origin?: string
  website?: string
  instagram?: string
  whatsapp?: string
}

export interface ImportIssue {
  row: number
  message: string
}

export interface ImportResult {
  imported: number
  /** Linhas ignoradas por já existir lead com o mesmo e-mail (no arquivo ou no workspace). */
  skipped: number
  duplicates: ImportIssue[]
  /** Linhas válidas que ficaram de fora por causa do limite do plano Free. */
  skippedByLimit: number
  limitRows: ImportIssue[]
  /** Linhas com erro (não importadas). */
  errors: ImportIssue[]
  /** Linhas importadas com algum ajuste (ex.: status desconhecido virou "Novo Lead"). */
  warnings: ImportIssue[]
  /** Empresas novas cadastradas a partir da coluna empresa. */
  companiesCreated: number
  /** Mensagem do limite, quando ele cortou linhas. */
  limitMessage?: string
}

const MAX_IMPORT_ROWS = 500
const INSERT_BATCH = 100

type PreparedRow = {
  line: number
  insert: LeadInsert
  companyName: string | null
}

export async function importLeadsCSV(
  rows: ParsedRow[]
): Promise<{ data?: ImportResult; error: string | null }> {
  const guard = await requireMember()
  if (!guard.ok) return { error: guard.error }
  const { supabase, workspaceId, defaultOwnerId } = guard.ctx

  const result: ImportResult = {
    imported: 0,
    skipped: 0,
    duplicates: [],
    skippedByLimit: 0,
    limitRows: [],
    errors: [],
    warnings: [],
    companiesCreated: 0,
  }

  if (!Array.isArray(rows) || rows.length === 0) return { error: 'O arquivo não tem linhas de dados para importar.' }
  if (rows.length > MAX_IMPORT_ROWS) {
    return { error: `O arquivo tem ${rows.length} linhas. O máximo é ${MAX_IMPORT_ROWS} leads por importação: divida a planilha e importe em partes.` }
  }

  // E-mails e telefones que já existem no workspace inteiro (inclusive leads de
  // outros membros). Lead sem e-mail é reconhecido pelo telefone ou WhatsApp,
  // como no formulário; senão reimportar a mesma planilha duplicava esses leads.
  const service = createServiceClient()
  const existing = await fetchAllRows<{ id: string; email: string | null; phone: string | null; whatsapp: string | null }>((from, to) =>
    service
      .from('leads')
      .select('id, email, phone, whatsapp')
      .eq('workspace_id', workspaceId)
      .order('id')
      .range(from, to)
  )
  if (existing.error) return { error: 'Não foi possível conferir os leads que já existem. Tente de novo.' }
  const knownEmails = new Set(existing.data.map((l) => (l.email ?? '').trim().toLowerCase()).filter(Boolean))
  const usablePhoneKey = (value: string | null | undefined) => {
    const key = value ? phoneKey(value) : ''
    return key.length >= 8 ? key : null
  }
  const knownPhones = new Set(
    existing.data.flatMap((l) => [usablePhoneKey(l.phone), usablePhoneKey(l.whatsapp)]).filter((key): key is string => Boolean(key))
  )

  // 1. Valida cada linha (uma linha ruim não derruba as outras).
  const prepared: PreparedRow[] = []
  rows.forEach((row, index) => {
    const line = Number.isInteger(row.line) && (row.line ?? 0) > 0 ? (row.line as number) : index + 2

    let status: LeadStatusValue = 'new'
    if (row.status?.trim()) {
      const mapped = statusFromText(row.status)
      if (mapped) status = mapped
      else result.warnings.push({ row: line, message: `Status "${row.status.trim()}" desconhecido: importado como "Novo Lead".` })
    }

    const fields = normalizeLeadFields(
      {
        name: row.name,
        email: row.email,
        phone: row.phone,
        whatsapp: row.whatsapp,
        job_title: row.job_title,
        notes: row.notes,
        origin: row.origin,
        website: row.website,
        instagram: row.instagram,
        status,
      },
      'create'
    )
    if (!fields.ok) {
      result.errors.push({ row: line, message: fields.error })
      return
    }

    const email = fields.value.email ?? null
    if (email) {
      if (knownEmails.has(email)) {
        result.skipped++
        result.duplicates.push({ row: line, message: `Já existe um lead com o e-mail ${email}.` })
        return
      }
      knownEmails.add(email) // repetido mais abaixo no mesmo arquivo também é ignorado
      // O telefone desta linha também passa a ser conhecido: uma linha mais
      // abaixo só com esse telefone é a mesma pessoa.
      ;[usablePhoneKey(fields.value.phone), usablePhoneKey(fields.value.whatsapp)].forEach((key) => {
        if (key) knownPhones.add(key)
      })
    } else {
      // Sem e-mail: o telefone (ou WhatsApp) identifica a pessoa.
      const keys = [usablePhoneKey(fields.value.phone), usablePhoneKey(fields.value.whatsapp)].filter((key): key is string => Boolean(key))
      const shown = fields.value.phone ?? fields.value.whatsapp
      if (keys.some((key) => knownPhones.has(key))) {
        result.skipped++
        result.duplicates.push({ row: line, message: `Já existe um lead com o telefone ${shown}.` })
        return
      }
      keys.forEach((key) => knownPhones.add(key))
    }

    const companyName = (row.company ?? '').replace(/\s+/g, ' ').trim()
    if (companyName.length > 255) {
      result.errors.push({ row: line, message: 'Empresa: no máximo 255 caracteres.' })
      return
    }

    prepared.push({
      line,
      companyName: companyName || null,
      insert: {
        ...fields.value,
        name: fields.value.name ?? '',
        company: companyName || null,
        workspace_id: workspaceId,
        owner_id: defaultOwnerId,
      },
    })
  })

  // 2. Limite do plano Free: entra só o que cabe; o resto é listado.
  const quota = await getLeadQuota(workspaceId)
  let toImport = prepared
  if (quota.remaining !== null && prepared.length > quota.remaining) {
    toImport = prepared.slice(0, quota.remaining)
    for (const row of prepared.slice(quota.remaining)) {
      result.limitRows.push({ row: row.line, message: 'Não importada: limite de leads do plano Free.' })
    }
    result.skippedByLimit = result.limitRows.length
    result.limitMessage = LEAD_LIMIT_MESSAGE
  }

  // 3. Empresas: liga à existente com o mesmo nome (sem diferenciar maiúsculas) ou cadastra.
  const createdCompanyIds = new Set<string>()
  const companyIdByName = new Map<string, string>()
  const companyNameById = new Map<string, string>()
  const wantedNames = Array.from(new Set(toImport.map((r) => r.companyName).filter((n): n is string => Boolean(n))))
  if (wantedNames.length > 0) {
    const companies = await fetchAllRows<{ id: string; name: string }>((from, to) =>
      supabase.from('companies').select('id, name').eq('workspace_id', workspaceId).order('created_at').order('id').range(from, to)
    )
    if (companies.error) return { error: 'Não foi possível conferir as empresas. Tente de novo.' }
    for (const c of companies.data) {
      const key = c.name.trim().toLowerCase()
      if (!companyIdByName.has(key)) companyIdByName.set(key, c.id)
      companyNameById.set(c.id, c.name)
    }
    const missing = wantedNames.filter((n) => !companyIdByName.has(n.toLowerCase()))
    // Mesma empresa escrita de jeitos diferentes: vale a primeira grafia do arquivo.
    const firstSpelling = new Map<string, string>()
    for (const n of missing) if (!firstSpelling.has(n.toLowerCase())) firstSpelling.set(n.toLowerCase(), n)
    const uniqueMissing = Array.from(firstSpelling.values())
    for (let i = 0; i < uniqueMissing.length; i += INSERT_BATCH) {
      const batch = uniqueMissing.slice(i, i + INSERT_BATCH)
      const { data: created, error } = await supabase
        .from('companies')
        .insert(batch.map((name) => ({ workspace_id: workspaceId, name })))
        .select('id, name')
      if (error) {
        // Sem a empresa, o lead entra só com o nome em texto (como antes).
        result.warnings.push({ row: 0, message: 'Algumas empresas não puderam ser cadastradas; os leads ficaram só com o nome da empresa.' })
        continue
      }
      for (const c of created ?? []) {
        companyIdByName.set(c.name.trim().toLowerCase(), c.id)
        companyNameById.set(c.id, c.name)
        createdCompanyIds.add(c.id)
      }
    }
  }
  for (const row of toImport) {
    if (!row.companyName) continue
    const id = companyIdByName.get(row.companyName.toLowerCase()) ?? null
    row.insert.company_id = id
    // O texto da empresa no lead fica igual ao nome cadastrado (como no formulário).
    if (id && companyNameById.has(id)) row.insert.company = companyNameById.get(id) ?? row.insert.company
  }

  // 4. Grava em lotes; se um lote falhar, tenta linha a linha para achar a culpada.
  const usedCompanyIds = new Set<string>()
  let limitHit = false
  const markLimit = (row: PreparedRow) => {
    result.limitRows.push({ row: row.line, message: 'Não importada: limite de leads do plano Free.' })
    result.skippedByLimit++
    result.limitMessage = LEAD_LIMIT_MESSAGE
  }

  // Leads gravados, para os webhooks de saída (contact.created), como na tela e na API.
  const createdLeads: Record<string, unknown>[] = []
  const EVENT_COLUMNS = 'id, name, email, phone, whatsapp, company, company_id, job_title, origin, status, owner_id, created_at'

  for (let i = 0; i < toImport.length; i += INSERT_BATCH) {
    const batch = toImport.slice(i, i + INSERT_BATCH)
    if (limitHit) { batch.forEach(markLimit); continue }

    const { data: inserted, error } = await supabase.from('leads').insert(batch.map((r) => r.insert)).select(EVENT_COLUMNS)
    if (!error) {
      result.imported += batch.length
      createdLeads.push(...(inserted ?? []))
      batch.forEach((r) => { if (r.insert.company_id) usedCompanyIds.add(r.insert.company_id) })
      continue
    }

    for (const row of batch) {
      if (limitHit) { markLimit(row); continue }
      const single = await supabase.from('leads').insert(row.insert).select(EVENT_COLUMNS).maybeSingle()
      if (!single.error) {
        result.imported++
        if (single.data) createdLeads.push(single.data)
        if (row.insert.company_id) usedCompanyIds.add(row.insert.company_id)
      } else if (getPlanLimitKind(single.error) === 'leads') {
        limitHit = true
        markLimit(row)
      } else {
        result.errors.push({ row: row.line, message: toUserMessage(single.error, 'Não foi possível gravar esta linha.') })
      }
    }
  }

  // Empresas criadas para leads que não entraram não ficam sobrando.
  const unused = Array.from(createdCompanyIds).filter((id) => !usedCompanyIds.has(id))
  for (let i = 0; i < unused.length; i += INSERT_BATCH) {
    await supabase.from('companies').delete().eq('workspace_id', workspaceId).in('id', unused.slice(i, i + INSERT_BATCH))
  }
  result.companiesCreated = createdCompanyIds.size - unused.length

  // Webhooks de saída: um evento por lead e por empresa nova (em segundo plano).
  if (createdLeads.length > 0 || result.companiesCreated > 0) {
    const { data: hooks } = await service
      .from('webhook_subscriptions')
      .select('id')
      .eq('workspace_id', workspaceId)
      .eq('is_active', true)
      .limit(1)
    if (hooks && hooks.length > 0) {
      for (const id of Array.from(createdCompanyIds).filter((cid) => usedCompanyIds.has(cid))) {
        dispatchEvent(workspaceId, WEBHOOK_EVENTS.COMPANY_CREATED, { id, name: companyNameById.get(id) ?? null }).catch(() => {})
      }
      for (const lead of createdLeads) dispatchEvent(workspaceId, WEBHOOK_EVENTS.CONTACT_CREATED, lead).catch(() => {})
    }
  }

  result.errors.sort((a, b) => a.row - b.row)
  result.limitRows.sort((a, b) => a.row - b.row)
  // Aviso de "importada com ajuste" só vale para linha que entrou de fato.
  const notImported = new Set([...result.errors, ...result.duplicates, ...result.limitRows].map((i) => i.row))
  result.warnings = result.warnings.filter((w) => w.row === 0 || !notImported.has(w.row))

  if (result.imported > 0) revalidatePath('/leads')
  return { data: result, error: null }
}
