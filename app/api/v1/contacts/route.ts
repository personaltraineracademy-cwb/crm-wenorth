export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import {
  authorize,
  dbError,
  enumParam,
  pageResponse,
  pagination,
  readBody,
  searchParam,
  sortParam,
  uuidParam,
} from '@/lib/api/http'
import { created, apiError } from '@/lib/api/response'
import { SCOPES } from '@/lib/api/scopes'
import { LEAD_STATUSES } from '@/lib/api/schemas'
import { CONTACT_SORT_FIELDS, CreateContactSchema } from '@/lib/api/contact-schemas'
import { checkLinks, getWorkspaceOwnerId } from '@/lib/api/references'
import { canAddLead, LEAD_LIMIT_MESSAGE } from '@/lib/limits'
import { phoneKey } from '@/lib/services/inbound-lead-service'
import { dispatchEvent } from '@/lib/webhooks/dispatcher'
import { WEBHOOK_EVENTS } from '@/lib/webhooks/events'

/** GET /api/v1/contacts — lista paginada. Escopo: contacts:read. */
export async function GET(request: Request) {
  const auth = await authorize(request, SCOPES.CONTACTS_READ)
  if (!auth.ok) return auth.response
  const { supabase, workspaceId } = auth.value

  const url = new URL(request.url)
  const page = pagination(url)
  if (!page.ok) return page.response
  const status = enumParam(url, 'status', LEAD_STATUSES)
  if (!status.ok) return status.response
  const ownerId = uuidParam(url, 'owner_id')
  if (!ownerId.ok) return ownerId.response
  const companyId = uuidParam(url, 'company_id')
  if (!companyId.ok) return companyId.response
  const sort = sortParam(url, CONTACT_SORT_FIELDS, '-created_at')
  if (!sort.ok) return sort.response
  const query = searchParam(url)
  // Achar um contato pelo e-mail (exato, sem diferenciar maiúsculas) ou pelo
  // telefone (só os dígitos; com ou sem 55 e 9º dígito). Antes esses filtros
  // eram ignorados e a lista inteira voltava.
  const email = searchParam(url, 'email')
  const phoneRaw = url.searchParams.get('phone')?.replace(/\D/g, '') ?? ''
  if (url.searchParams.has('phone') && phoneRaw.length < 8) {
    return apiError('VALIDATION_ERROR', 'phone precisa ter pelo menos 8 dígitos.', 400)
  }
  // Com DDD, o DDD também precisa bater ("11 98888-7777" não acha "21 98888-7777").
  // Sem DDD, vale o final de 8 dígitos.
  const key = phoneRaw ? phoneKey(phoneRaw) : ''
  const phonePatterns = !key
    ? null
    : key.length === 10
      ? [`%${key}%`, ...(/[6-9]/.test(key[2]) ? [`%${key.slice(0, 2)}9${key.slice(2)}%`] : [])]
      : [`%${key.slice(-8)}%`]
  const p = page.value

  // Mesma consulta, com os mesmos filtros, para a lista e para a recontagem.
  const filtered = (head: boolean) => {
    let q = supabase.from('leads').select('*', { count: 'exact', head }).eq('workspace_id', workspaceId)
    if (query) q = q.ilike('name', `%${query}%`)
    if (email) q = q.ilike('email', email)
    if (phonePatterns) q = q.or(phonePatterns.map((pattern) => `search_text.ilike.${pattern}`).join(','))
    if (status.value) q = q.eq('status', status.value)
    if (ownerId.value) q = q.eq('owner_id', ownerId.value)
    if (companyId.value) q = q.eq('company_id', companyId.value)
    return q
  }

  const result = await filtered(false)
    .order(sort.value.field, { ascending: sort.value.ascending })
    .order('id', { ascending: true })
    .range(p.offset, p.offset + p.limit - 1)

  return pageResponse(
    result,
    p,
    () => filtered(true),
    'Não foi possível listar os contatos.'
  )
}

/** POST /api/v1/contacts — cria um contato. Escopo: contacts:write. */
export async function POST(request: Request) {
  const auth = await authorize(request, SCOPES.CONTACTS_WRITE)
  if (!auth.ok) return auth.response
  const { supabase, workspaceId } = auth.value

  const body = await readBody(request, CreateContactSchema)
  if (!body.ok) return body.response
  const input = body.value

  const linkError = await checkLinks(supabase, workspaceId, { companyId: input.company_id, ownerId: input.owner_id })
  if (linkError) return linkError

  // Sem responsável informado: o dono do workspace (o mesmo padrão da entrada de leads).
  const ownerId = input.owner_id ?? (await getWorkspaceOwnerId(supabase, workspaceId))
  if (!ownerId) return apiError('INTERNAL_ERROR', 'Workspace sem dono definido.', 500)

  if (!(await canAddLead(workspaceId))) return apiError('PLAN_LIMIT', LEAD_LIMIT_MESSAGE, 402)

  const { data, error } = await supabase
    .from('leads')
    .insert({ ...input, workspace_id: workspaceId, owner_id: ownerId })
    .select()
    .single()

  if (error) return dbError(error, 'Não foi possível criar o contato.')

  dispatchEvent(workspaceId, WEBHOOK_EVENTS.CONTACT_CREATED, data).catch(() => {})
  return created(data)
}
