/**
 * Descrição única da API v1, usada pela página de referência (/developers/reference)
 * e pelo OpenAPI (/api/openapi.json). Ao mudar uma rota em app/api/v1, mude aqui.
 */
import { DEFAULT_PAGE_LIMIT, MAX_PAGE_LIMIT } from '@/lib/api/pagination'
import {
  ACTIVITY_PRIORITIES, ACTIVITY_TYPES, COLORS, DEAL_STATUSES, LEAD_STATUSES, TEMPERATURES,
} from '@/lib/api/schemas'
import { ALL_WEBHOOK_EVENTS } from '@/lib/webhooks/events'

export type HttpMethod = 'GET' | 'POST' | 'PATCH' | 'DELETE'

export type FieldType = 'string' | 'integer' | 'number' | 'boolean' | 'uuid' | 'date' | 'date-time' | 'email' | 'uri' | 'string[]' | 'object'

export interface ApiField {
  name: string
  type: FieldType
  required?: boolean
  description?: string
  enum?: readonly string[]
}

export interface ApiEndpoint {
  method: HttpMethod
  path: string
  summary: string
  /** Escopos exigidos. `anyScope`: basta um deles. null = sem token (chave na URL). */
  scopes: string[] | null
  anyScope?: boolean
  group: string
  query?: ApiField[]
  body?: ApiField[]
  /** Status de sucesso. */
  status: 200 | 201 | 204
  paginated?: boolean
  /** Erros específicos além de 400/401/403/404/429/500. */
  errors?: number[]
  notes?: string
}

const PAGE: ApiField[] = [
  { name: 'page', type: 'integer', description: 'Página, a partir de 1. Padrão: 1.' },
  { name: 'limit', type: 'integer', description: `Itens por página, de 1 a ${MAX_PAGE_LIMIT}. Padrão: ${DEFAULT_PAGE_LIMIT}.` },
]

const sort = (fields: readonly string[], fallback: string): ApiField => ({
  name: 'sort',
  type: 'string',
  description: `Ordenação. Campos: ${fields.join(', ')}. Use "-" na frente para decrescente. Padrão: ${fallback}.`,
})

const query: ApiField = { name: 'query', type: 'string', description: 'Busca por nome (até 100 caracteres).' }

const CONTACT_FIELDS: ApiField[] = [
  { name: 'email', type: 'email' },
  { name: 'phone', type: 'string', description: 'De 8 a 15 dígitos (pontuação é ignorada).' },
  { name: 'whatsapp', type: 'string', description: 'De 8 a 15 dígitos.' },
  { name: 'instagram', type: 'string' },
  { name: 'company', type: 'string', description: 'Nome da empresa em texto livre.' },
  { name: 'company_id', type: 'uuid', description: 'Empresa do mesmo workspace.' },
  { name: 'job_title', type: 'string' },
  { name: 'birthdate', type: 'date', description: 'AAAA-MM-DD.' },
  { name: 'notes', type: 'string' },
  { name: 'origin', type: 'string' },
  { name: 'website', type: 'string' },
  { name: 'utm_source', type: 'string' },
  { name: 'utm_medium', type: 'string' },
  { name: 'utm_campaign', type: 'string' },
  { name: 'utm_term', type: 'string' },
  { name: 'utm_content', type: 'string' },
  { name: 'status', type: 'string', enum: LEAD_STATUSES },
]

const COMPANY_FIELDS: ApiField[] = [
  'website', 'cnpj', 'city', 'state', 'category', 'segment', 'employee_count', 'current_crm',
  'faturamento_estimado', 'linkedin_url', 'notes',
].map((name) => ({ name, type: 'string' as const }))

const DEAL_FIELDS: ApiField[] = [
  { name: 'contact_id', type: 'uuid', description: 'Contato do mesmo workspace.' },
  { name: 'company_id', type: 'uuid', description: 'Empresa do mesmo workspace.' },
  { name: 'value', type: 'number', description: 'Valor do negócio (≥ 0, até 2 casas decimais).' },
  { name: 'product_name', type: 'string' },
  { name: 'temperature', type: 'string', enum: TEMPERATURES },
  { name: 'expected_close_date', type: 'date' },
  { name: 'due_date', type: 'date' },
  { name: 'lost_reason', type: 'string', description: 'Só vale quando o negócio fica perdido.' },
  { name: 'utm_source', type: 'string' },
  { name: 'utm_medium', type: 'string' },
  { name: 'utm_campaign', type: 'string' },
  { name: 'utm_content', type: 'string' },
  { name: 'utm_term', type: 'string' },
  { name: 'origin_page', type: 'string' },
  { name: 'acquisition_channel', type: 'string' },
  { name: 'landing_page_url', type: 'string' },
  { name: 'proposal_url', type: 'string' },
  { name: 'payment_url', type: 'string' },
  { name: 'scheduling_url', type: 'string' },
  { name: 'contract_url', type: 'string' },
]

const STAGE_STATUS_NOTE =
  'A etapa manda no status: etapa de ganho → won, de perda → lost, aberta → open. Enviando stage_id e status juntos, vale a etapa. Enviando só status, o negócio vai para a etapa de ganho/perda do funil. closed_at é preenchido pelo servidor.'

const ACTIVITY_FIELDS: ApiField[] = [
  { name: 'activity_type', type: 'string', enum: ACTIVITY_TYPES, description: 'Padrão: task.' },
  { name: 'icon_key', type: 'string' },
  { name: 'script', type: 'string' },
  { name: 'notes', type: 'string' },
  { name: 'day_offset', type: 'integer', description: 'Dias a partir de hoje (-3650 a 3650). Padrão: 0.' },
  { name: 'order_index', type: 'integer' },
  { name: 'due_date', type: 'date-time', description: 'ISO 8601 com fuso.' },
  { name: 'priority', type: 'string', enum: ACTIVITY_PRIORITIES, description: 'Padrão: normal.' },
  { name: 'assigned_to', type: 'uuid', description: 'Membro do workspace.' },
]

const FIELD_TYPES = [
  'text', 'number', 'monetary', 'date', 'datetime', 'phone', 'email', 'url', 'select', 'multi_select', 'textarea', 'checkbox',
] as const

const INBOUND_FIELDS: ApiField[] = [
  { name: 'name', type: 'string', required: true },
  { name: 'email', type: 'email', description: 'Informe e-mail ou telefone.' },
  { name: 'phone', type: 'string', description: 'Informe e-mail ou telefone.' },
  { name: 'company_name', type: 'string' },
  { name: 'job_title', type: 'string' },
  { name: 'stage_id', type: 'uuid', description: 'Etapa do funil. Padrão: a primeira etapa aberta.' },
  { name: 'owner_id', type: 'uuid', description: 'Membro do workspace. Padrão: dono do workspace.' },
  { name: 'tags', type: 'string[]', description: 'Lista ou texto separado por vírgulas (até 20, 50 caracteres cada).' },
  { name: 'product', type: 'string' },
  { name: 'estimated_value', type: 'number', description: 'Valor do negócio. Aceita "1.500,00".' },
  { name: 'source', type: 'string' },
  { name: 'notes', type: 'string' },
]

export const API_GROUPS = [
  'Conta e usuários', 'Contatos', 'Empresas', 'Negócios', 'Atividades', 'Notas', 'Etiquetas',
  'Campos personalizados', 'Funis e etapas', 'Webhooks', 'Captura de leads',
] as const

export const API_ENDPOINTS: ApiEndpoint[] = [
  // ── Conta e usuários
  { group: 'Conta e usuários', method: 'GET', path: '/account', summary: 'Dados do workspace (nome, plano, fuso, moeda e número de membros)', scopes: ['account:read'], status: 200 },
  { group: 'Conta e usuários', method: 'GET', path: '/users', summary: 'Listar membros do workspace', scopes: ['users:read'], status: 200, paginated: true, query: PAGE },
  { group: 'Conta e usuários', method: 'GET', path: '/users/{id}', summary: 'Ver um membro', scopes: ['users:read'], status: 200 },

  // ── Contatos
  {
    group: 'Contatos', method: 'GET', path: '/contacts', summary: 'Listar contatos', scopes: ['contacts:read'], status: 200, paginated: true,
    query: [
      ...PAGE, query,
      { name: 'status', type: 'string', enum: LEAD_STATUSES },
      { name: 'owner_id', type: 'uuid' },
      { name: 'company_id', type: 'uuid' },
      sort(['created_at', 'updated_at', 'name', 'email', 'status'], '-created_at'),
    ],
  },
  {
    group: 'Contatos', method: 'POST', path: '/contacts', summary: 'Criar contato', scopes: ['contacts:write'], status: 201, errors: [402, 422],
    body: [{ name: 'name', type: 'string', required: true }, { name: 'owner_id', type: 'uuid', description: 'Padrão: dono do workspace.' }, ...CONTACT_FIELDS],
    notes: 'No plano Free, passar do limite de leads responde 402 (PLAN_LIMIT).',
  },
  { group: 'Contatos', method: 'GET', path: '/contacts/{id}', summary: 'Ver um contato', scopes: ['contacts:read'], status: 200 },
  {
    group: 'Contatos', method: 'PATCH', path: '/contacts/{id}', summary: 'Alterar contato', scopes: ['contacts:write'], status: 200, errors: [422],
    body: [{ name: 'name', type: 'string' }, { name: 'owner_id', type: 'uuid' }, ...CONTACT_FIELDS],
  },
  { group: 'Contatos', method: 'DELETE', path: '/contacts/{id}', summary: 'Excluir contato', scopes: ['contacts:write'], status: 204, errors: [409] },
  { group: 'Contatos', method: 'GET', path: '/contacts/{id}/history', summary: 'Histórico do contato', scopes: ['contacts:read'], status: 200, paginated: true, query: PAGE },

  // ── Empresas
  {
    group: 'Empresas', method: 'GET', path: '/companies', summary: 'Listar empresas', scopes: ['companies:read'], status: 200, paginated: true,
    query: [...PAGE, query, sort(['created_at', 'updated_at', 'name', 'city', 'segment'], '-created_at')],
  },
  { group: 'Empresas', method: 'POST', path: '/companies', summary: 'Criar empresa', scopes: ['companies:write'], status: 201, body: [{ name: 'name', type: 'string', required: true }, ...COMPANY_FIELDS] },
  { group: 'Empresas', method: 'GET', path: '/companies/{id}', summary: 'Ver uma empresa', scopes: ['companies:read'], status: 200 },
  { group: 'Empresas', method: 'PATCH', path: '/companies/{id}', summary: 'Alterar empresa', scopes: ['companies:write'], status: 200, body: [{ name: 'name', type: 'string' }, ...COMPANY_FIELDS] },
  { group: 'Empresas', method: 'DELETE', path: '/companies/{id}', summary: 'Excluir empresa', scopes: ['companies:write'], status: 204, errors: [409] },

  // ── Negócios
  {
    group: 'Negócios', method: 'GET', path: '/deals', summary: 'Listar negócios', scopes: ['deals:read'], status: 200, paginated: true,
    query: [
      ...PAGE, { name: 'query', type: 'string', description: 'Busca pelo título.' },
      { name: 'pipeline_id', type: 'uuid' }, { name: 'stage_id', type: 'uuid' }, { name: 'contact_id', type: 'uuid' },
      { name: 'company_id', type: 'uuid' }, { name: 'owner_id', type: 'uuid' },
      { name: 'status', type: 'string', enum: DEAL_STATUSES }, { name: 'temperature', type: 'string', enum: TEMPERATURES },
      sort(['created_at', 'updated_at', 'title', 'value', 'expected_close_date', 'closed_at', 'stage_entered_at'], '-created_at'),
    ],
  },
  {
    group: 'Negócios', method: 'POST', path: '/deals', summary: 'Criar negócio', scopes: ['deals:write'], status: 201, errors: [422],
    body: [
      { name: 'title', type: 'string', required: true },
      { name: 'pipeline_id', type: 'uuid', required: true },
      { name: 'stage_id', type: 'uuid', description: 'Etapa do mesmo funil. Padrão: a primeira etapa aberta.' },
      { name: 'status', type: 'string', enum: DEAL_STATUSES },
      { name: 'owner_id', type: 'uuid', description: 'Padrão: dono do workspace.' },
      ...DEAL_FIELDS,
    ],
    notes: STAGE_STATUS_NOTE,
  },
  { group: 'Negócios', method: 'GET', path: '/deals/{id}', summary: 'Ver um negócio', scopes: ['deals:read'], status: 200 },
  {
    group: 'Negócios', method: 'PATCH', path: '/deals/{id}', summary: 'Alterar ou mover negócio', scopes: ['deals:write'], status: 200, errors: [422],
    body: [
      { name: 'title', type: 'string' }, { name: 'stage_id', type: 'uuid', description: 'Pode ser de outro funil do workspace (o funil acompanha).' },
      { name: 'status', type: 'string', enum: DEAL_STATUSES }, { name: 'owner_id', type: 'uuid' }, ...DEAL_FIELDS,
    ],
    notes: `${STAGE_STATUS_NOTE} Gera histórico e os webhooks deal.updated, deal.stage_changed, deal.won e deal.lost, como na tela.`,
  },
  { group: 'Negócios', method: 'DELETE', path: '/deals/{id}', summary: 'Excluir negócio', scopes: ['deals:write'], status: 204 },
  { group: 'Negócios', method: 'GET', path: '/deals/{id}/history', summary: 'Histórico do negócio', scopes: ['deals:read'], status: 200, paginated: true, query: PAGE },
  { group: 'Negócios', method: 'POST', path: '/deals/{id}/apply-template', summary: 'Criar as atividades do modelo da etapa atual', scopes: ['deals:write'], status: 200 },

  // ── Atividades
  {
    group: 'Atividades', method: 'GET', path: '/activities', summary: 'Listar atividades', scopes: ['activities:read'], status: 200, paginated: true,
    query: [...PAGE, { name: 'deal_id', type: 'uuid' }, { name: 'completed', type: 'string', enum: ['true', 'false'] }],
  },
  {
    group: 'Atividades', method: 'POST', path: '/activities', summary: 'Criar atividade', scopes: ['activities:write'], status: 201, errors: [422],
    body: [{ name: 'deal_id', type: 'uuid', required: true }, { name: 'title', type: 'string', required: true }, ...ACTIVITY_FIELDS],
  },
  { group: 'Atividades', method: 'GET', path: '/activities/{id}', summary: 'Ver uma atividade', scopes: ['activities:read'], status: 200 },
  { group: 'Atividades', method: 'PATCH', path: '/activities/{id}', summary: 'Alterar atividade', scopes: ['activities:write'], status: 200, errors: [422], body: [{ name: 'title', type: 'string' }, ...ACTIVITY_FIELDS] },
  { group: 'Atividades', method: 'DELETE', path: '/activities/{id}', summary: 'Excluir atividade', scopes: ['activities:write'], status: 204 },
  { group: 'Atividades', method: 'POST', path: '/activities/{id}/complete', summary: 'Concluir atividade', scopes: ['activities:write'], status: 200 },
  { group: 'Atividades', method: 'POST', path: '/activities/{id}/reopen', summary: 'Reabrir atividade', scopes: ['activities:write'], status: 200 },

  // ── Notas
  { group: 'Notas', method: 'GET', path: '/notes', summary: 'Listar notas de um negócio', scopes: ['deals:read'], status: 200, paginated: true, query: [...PAGE, { name: 'deal_id', type: 'uuid', required: true }] },
  { group: 'Notas', method: 'POST', path: '/notes', summary: 'Adicionar nota a um negócio', scopes: ['deals:write'], status: 201, errors: [422], body: [{ name: 'deal_id', type: 'uuid', required: true }, { name: 'details', type: 'string', required: true, description: 'Até 5.000 caracteres.' }] },
  { group: 'Notas', method: 'PATCH', path: '/notes/{id}', summary: 'Alterar nota', scopes: ['deals:write'], status: 200, body: [{ name: 'details', type: 'string', required: true }] },
  { group: 'Notas', method: 'DELETE', path: '/notes/{id}', summary: 'Excluir nota', scopes: ['deals:write'], status: 204 },

  // ── Etiquetas
  { group: 'Etiquetas', method: 'GET', path: '/tags', summary: 'Listar etiquetas', scopes: ['contacts:read'], status: 200, paginated: true, query: PAGE },
  { group: 'Etiquetas', method: 'POST', path: '/tags', summary: 'Criar etiqueta', scopes: ['contacts:write'], status: 201, errors: [409], body: [{ name: 'name', type: 'string', required: true, description: 'Até 50 caracteres, sem repetir (maiúsculas não contam).' }, { name: 'color', type: 'string', enum: COLORS }] },
  { group: 'Etiquetas', method: 'PATCH', path: '/tags/{id}', summary: 'Alterar etiqueta', scopes: ['contacts:write'], status: 200, errors: [409], body: [{ name: 'name', type: 'string' }, { name: 'color', type: 'string', enum: COLORS }] },
  { group: 'Etiquetas', method: 'DELETE', path: '/tags/{id}', summary: 'Excluir etiqueta', scopes: ['contacts:write'], status: 204 },

  // ── Campos personalizados
  {
    group: 'Campos personalizados', method: 'GET', path: '/custom-fields', summary: 'Listar campos personalizados', scopes: ['contacts:read', 'companies:read', 'deals:read'], anyScope: true, status: 200,
    query: [{ name: 'entity_type', type: 'string', enum: ['contact', 'company', 'deal'], description: 'Sem filtro, lista as entidades cujos escopos de leitura o token tem.' }],
  },
  {
    group: 'Campos personalizados', method: 'POST', path: '/custom-fields', summary: 'Criar campo personalizado', scopes: ['contacts:write', 'companies:write', 'deals:write'], anyScope: true, status: 201, errors: [409, 422],
    body: [
      { name: 'entity_type', type: 'string', required: true, enum: ['contact', 'company', 'deal'], description: 'Exige o escopo de escrita da entidade.' },
      { name: 'label', type: 'string', required: true },
      { name: 'field_type', type: 'string', required: true, enum: FIELD_TYPES },
      { name: 'group_name', type: 'string' },
      { name: 'placeholder', type: 'string' },
      { name: 'options', type: 'string[]', description: 'Obrigatório em select e multi_select.' },
      { name: 'is_required', type: 'boolean' },
      { name: 'sort_order', type: 'integer' },
    ],
  },
  {
    group: 'Campos personalizados', method: 'PATCH', path: '/custom-fields/{id}', summary: 'Alterar campo personalizado', scopes: ['contacts:write', 'companies:write', 'deals:write'], anyScope: true, status: 200,
    body: [
      { name: 'label', type: 'string' }, { name: 'group_name', type: 'string' }, { name: 'placeholder', type: 'string' },
      { name: 'options', type: 'string[]' }, { name: 'is_required', type: 'boolean' }, { name: 'sort_order', type: 'integer' }, { name: 'is_active', type: 'boolean' },
    ],
  },
  { group: 'Campos personalizados', method: 'DELETE', path: '/custom-fields/{id}', summary: 'Excluir campo personalizado', scopes: ['contacts:write', 'companies:write', 'deals:write'], anyScope: true, status: 204 },

  // ── Funis e etapas
  { group: 'Funis e etapas', method: 'GET', path: '/pipelines', summary: 'Listar funis com as etapas', scopes: ['pipelines:read'], status: 200, paginated: true, query: PAGE },
  {
    group: 'Funis e etapas', method: 'POST', path: '/pipelines', summary: 'Criar funil', scopes: ['pipelines:write'], status: 201, errors: [422],
    body: [
      { name: 'name', type: 'string', required: true },
      { name: 'stages', type: 'object', description: 'Lista de { name, color?, status_kind: open|won|lost }. Mínimo 3, com exatamente 1 de ganho e 1 de perda. Sem a lista, usa as etapas padrão.' },
    ],
  },
  { group: 'Funis e etapas', method: 'GET', path: '/pipelines/{id}', summary: 'Ver um funil', scopes: ['pipelines:read'], status: 200 },
  { group: 'Funis e etapas', method: 'PATCH', path: '/pipelines/{id}', summary: 'Renomear funil', scopes: ['pipelines:write'], status: 200, body: [{ name: 'name', type: 'string', required: true }] },
  { group: 'Funis e etapas', method: 'DELETE', path: '/pipelines/{id}', summary: 'Excluir funil sem negócios', scopes: ['pipelines:write'], status: 204, errors: [409] },
  { group: 'Funis e etapas', method: 'GET', path: '/pipelines/{id}/stages', summary: 'Listar etapas do funil', scopes: ['pipelines:read'], status: 200 },
  {
    group: 'Funis e etapas', method: 'POST', path: '/pipelines/{id}/stages', summary: 'Criar etapa aberta', scopes: ['pipelines:write'], status: 201,
    body: [{ name: 'name', type: 'string', required: true }, { name: 'color', type: 'string', enum: COLORS }, { name: 'order_index', type: 'integer', description: 'Posição (0 = primeira). Padrão: antes das etapas de ganho e perda.' }],
  },
  {
    group: 'Funis e etapas', method: 'PATCH', path: '/stages/{id}', summary: 'Alterar ou mover etapa', scopes: ['pipelines:write'], status: 200,
    body: [{ name: 'name', type: 'string' }, { name: 'color', type: 'string', enum: COLORS }, { name: 'order_index', type: 'integer' }],
  },
  { group: 'Funis e etapas', method: 'DELETE', path: '/stages/{id}', summary: 'Excluir etapa aberta sem negócios', scopes: ['pipelines:write'], status: 204, errors: [409], notes: 'Etapas de ganho e perda e a última etapa aberta não podem ser excluídas.' },

  // ── Webhooks
  { group: 'Webhooks', method: 'GET', path: '/webhooks', summary: 'Listar webhooks de saída', scopes: ['webhooks:read'], status: 200, paginated: true, query: PAGE },
  {
    group: 'Webhooks', method: 'POST', path: '/webhooks', summary: 'Criar webhook de saída', scopes: ['webhooks:write'], status: 201, errors: [422],
    body: [
      { name: 'name', type: 'string', required: true },
      { name: 'url', type: 'uri', required: true, description: 'https, endereço público (redes internas são recusadas).' },
      { name: 'events', type: 'string[]', required: true, enum: ALL_WEBHOOK_EVENTS },
    ],
    notes: 'A resposta traz o campo secret uma única vez.',
  },
  { group: 'Webhooks', method: 'GET', path: '/webhooks/{id}', summary: 'Ver um webhook', scopes: ['webhooks:read'], status: 200 },
  {
    group: 'Webhooks', method: 'PATCH', path: '/webhooks/{id}', summary: 'Alterar webhook', scopes: ['webhooks:write'], status: 200, errors: [422],
    body: [{ name: 'name', type: 'string' }, { name: 'url', type: 'uri' }, { name: 'events', type: 'string[]', enum: ALL_WEBHOOK_EVENTS }, { name: 'is_active', type: 'boolean' }],
  },
  { group: 'Webhooks', method: 'DELETE', path: '/webhooks/{id}', summary: 'Excluir webhook', scopes: ['webhooks:write'], status: 204 },
  { group: 'Webhooks', method: 'POST', path: '/webhooks/{id}/test', summary: 'Enviar evento de teste', scopes: ['webhooks:write'], status: 200 },

  // ── Captura de leads
  {
    group: 'Captura de leads', method: 'POST', path: '/inbound/leads', summary: 'Receber lead com deduplicação', scopes: ['contacts:write', 'deals:write'], status: 201, errors: [402, 422],
    body: [INBOUND_FIELDS[0], ...INBOUND_FIELDS.slice(1, 5), { name: 'pipeline_id', type: 'uuid', required: true }, ...INBOUND_FIELDS.slice(5)],
    notes: 'Responde 201 quando cria contato e negócio novos e 200 quando aproveita um contato ou negócio que já existia.',
  },
  {
    group: 'Captura de leads', method: 'POST', path: '/inbound/webhooks/{key}', summary: 'Receber formulário ou lead por webhook de entrada (sem token)', scopes: null, status: 201, errors: [400, 402, 413, 422, 429],
    body: INBOUND_FIELDS,
    notes: 'A chave da URL autentica. Aceita qualquer formulário: JSON, application/x-www-form-urlencoded, multipart/form-data (só texto) e text/plain, inclusive nos formatos do Meta Lead Ads, Typeform, Elementor, Tally e Google Forms. Nome, e-mail, telefone, empresa, cargo, valor, produto e mensagem são reconhecidos pelo nome do campo (ou pelo mapeamento do webhook); todas as respostas ficam guardadas e vão para uma nota do negócio. Responde 201 quando cria um lead novo, 200 quando o lead já existia (ou quando o mesmo corpo chegou de novo em até 10 minutos) e 202 quando guarda o envio sem criar lead por falta de nome, e-mail e telefone. A resposta é { ok, status, submission_id, contact_id, deal_id }. Em formulário HTML (Accept: text/html), _redirect no corpo ou na URL responde 303 para o endereço informado. OPTIONS responde ao pré-voo de CORS (Access-Control-Allow-Origin: *). Corpo de até 100 KB; até 30 requisições por minuto por chave e IP (300 por chave).',
  },
]

/** Os escopos de um endpoint em texto. */
export function scopeLabel(endpoint: ApiEndpoint): string {
  if (!endpoint.scopes) return 'Chave na URL'
  return endpoint.scopes.join(endpoint.anyScope ? ' ou ' : ' + ')
}
