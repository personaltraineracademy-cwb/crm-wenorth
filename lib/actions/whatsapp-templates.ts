'use server'

import { revalidatePath } from 'next/cache'
import {
  countTemplateBodyParams,
  createWhatsappCloudTemplate,
  fetchWhatsappCloudTemplates,
  type WhatsappCloudTemplateRaw,
} from '@/lib/channels/whatsapp-cloud'
import { describeSendFailure } from '@/lib/channels/send'
import { requireAdmin } from '@/lib/auth/guards'
import { createServiceClient } from '@/lib/supabase/service'

type TemplateCategory = 'UTILITY' | 'MARKETING' | 'AUTHENTICATION'

export type WhatsappTemplateManagerItem = {
  bodyText: string
  category: string | null
  footerText: string | null
  headerText: string | null
  language: string
  name: string
  status: string | null
}

export type WhatsappTemplateCreateInput = {
  bodyText: string
  bodySamples: string[]
  buttonText?: string
  category: TemplateCategory
  footerText?: string
  headerSamples: string[]
  headerText?: string
  language: string
  name: string
}

/** Por que a lista de modelos não carregou (a tela escolhe o título certo). */
export type WhatsappTemplateErrorReason = 'forbidden' | 'not_connected' | 'load_failed'

const SUPPORTED_LANGUAGES = new Set(['pt_BR', 'en_US', 'es_ES'])
const SUPPORTED_CATEGORIES = new Set<TemplateCategory>(['UTILITY', 'MARKETING', 'AUTHENTICATION'])
const TEMPLATE_NAME_PATTERN = /^[a-z0-9_]+$/

async function requireTemplateManagerContext(): Promise<
  | { error: string; reason: WhatsappTemplateErrorReason }
  | { accessToken: string; wabaId: string; workspaceId: string }
> {
  const guard = await requireAdmin('Apenas administradores podem gerenciar modelos do WhatsApp.')
  if (!guard.ok) return { error: guard.error, reason: 'forbidden' }
  const { workspaceId } = guard.ctx

  // Só admin lê channel_connections; a chave de serviço é usada depois de conferir o papel.
  const { data: connection } = await createServiceClient()
    .from('channel_connections')
    .select('access_token, external_config')
    .eq('workspace_id', workspaceId)
    .eq('provider', 'whatsapp_cloud')
    .eq('status', 'connected')
    .order('connected_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  const config = connection?.external_config
  const wabaId =
    config && typeof config === 'object' && !Array.isArray(config) && typeof config.wabaId === 'string'
      ? config.wabaId
      : null

  if (!connection?.access_token || !wabaId) {
    return { error: 'Conecte o WhatsApp oficial antes de criar modelos.', reason: 'not_connected' }
  }

  return { accessToken: connection.access_token, wabaId, workspaceId }
}

function getTemplateBody(template: WhatsappCloudTemplateRaw) {
  return template.components?.find((component) => component.type === 'BODY')?.text ?? ''
}

function getTemplateHeader(template: WhatsappCloudTemplateRaw) {
  const header = template.components?.find((component) => component.type === 'HEADER')
  return header?.format === 'TEXT' ? header.text ?? null : null
}

function getTemplateFooter(template: WhatsappCloudTemplateRaw) {
  return template.components?.find((component) => component.type === 'FOOTER')?.text ?? null
}

function normalizeTemplateName(value: string) {
  return value
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 512)
}

function getPlaceholderIndexes(text: string) {
  const matches = Array.from(text.matchAll(/\{\{\s*(\d+)\s*\}\}/g))
  return Array.from(new Set(matches.map((match) => Number(match[1])))).sort((a, b) => a - b)
}

function hasSequentialPlaceholders(text: string) {
  const indexes = getPlaceholderIndexes(text)
  return indexes.every((value, index) => value === index + 1)
}

function validateInput(input: WhatsappTemplateCreateInput) {
  const name = normalizeTemplateName(input.name)
  const language = input.language.trim()
  const bodyText = input.bodyText.trim()
  const headerText = input.headerText?.trim() ?? ''
  const footerText = input.footerText?.trim() ?? ''
  const buttonText = input.buttonText?.trim() ?? ''

  if (!name) return { error: 'Informe um nome para o modelo.' }
  if (!TEMPLATE_NAME_PATTERN.test(name)) {
    return { error: 'Use apenas letras minúsculas, números e _ no nome do modelo.' }
  }
  if (!SUPPORTED_CATEGORIES.has(input.category)) return { error: 'Escolha uma categoria válida.' }
  if (!SUPPORTED_LANGUAGES.has(language)) return { error: 'Idioma não disponível nesta versão.' }
  if (!bodyText) return { error: 'Escreva a mensagem do modelo.' }
  if (bodyText.length > 1024) return { error: 'A mensagem pode ter no máximo 1.024 caracteres.' }
  if (headerText.length > 60) return { error: 'O cabeçalho pode ter no máximo 60 caracteres.' }
  if (footerText.length > 60) return { error: 'O rodapé pode ter no máximo 60 caracteres.' }
  if (buttonText.length > 25) return { error: 'O botão pode ter no máximo 25 caracteres.' }
  if (!hasSequentialPlaceholders(bodyText) || !hasSequentialPlaceholders(headerText)) {
    return { error: 'Use as variáveis em ordem, como {{1}}, {{2}}, {{3}}.' }
  }

  const bodyParamCount = countTemplateBodyParams(bodyText)
  const bodySamples = input.bodySamples.map((sample) => sample.trim()).filter(Boolean)
  if (bodyParamCount > 0 && bodySamples.length < bodyParamCount) {
    return { error: 'Preencha um exemplo para cada variável da mensagem.' }
  }

  const headerParamCount = countTemplateBodyParams(headerText)
  const headerSamples = input.headerSamples.map((sample) => sample.trim()).filter(Boolean)
  if (headerParamCount > 0 && headerSamples.length < headerParamCount) {
    return { error: 'Preencha um exemplo para a variável do cabeçalho.' }
  }

  return {
    data: {
      bodyParamCount,
      bodySamples,
      bodyText,
      buttonText,
      footerText,
      headerParamCount,
      headerSamples,
      headerText,
      language,
      name,
    },
  }
}

export async function listWhatsappTemplateManagerItems(): Promise<{
  data?: WhatsappTemplateManagerItem[]
  error?: string
  /** Campo novo: motivo do erro, para a tela mostrar o título certo. */
  reason?: WhatsappTemplateErrorReason
}> {
  const context = await requireTemplateManagerContext()
  if ('error' in context) return { error: context.error, reason: context.reason }

  try {
    const templates = await fetchWhatsappCloudTemplates(context.accessToken, context.wabaId)
    return {
      data: templates
        .map((template) => ({
          bodyText: getTemplateBody(template),
          category: template.category ?? null,
          footerText: getTemplateFooter(template),
          headerText: getTemplateHeader(template),
          language: template.language ?? 'pt_BR',
          name: template.name ?? '',
          status: template.status ?? null,
        }))
        .filter((template) => template.name.length > 0),
    }
  } catch (error) {
    console.error('[WhatsApp Templates] Falha ao listar modelos')
    return {
      error: describeSendFailure(error, 'Não foi possível carregar os modelos do WhatsApp. Tente de novo.'),
      reason: 'load_failed',
    }
  }
}

export async function createWhatsappTemplate(input: WhatsappTemplateCreateInput): Promise<{
  error?: string
  id?: string
  status?: string
}> {
  const context = await requireTemplateManagerContext()
  if ('error' in context) return { error: context.error }

  const validated = validateInput(input)
  if ('error' in validated) return { error: validated.error }

  const {
    bodyParamCount,
    bodySamples,
    bodyText,
    buttonText,
    footerText,
    headerParamCount,
    headerSamples,
    headerText,
    language,
    name,
  } = validated.data

  const components: Array<Record<string, unknown>> = []

  if (headerText) {
    components.push({
      format: 'TEXT',
      text: headerText,
      type: 'HEADER',
      ...(headerParamCount > 0 ? { example: { header_text: headerSamples.slice(0, headerParamCount) } } : {}),
    })
  }

  components.push({
    text: bodyText,
    type: 'BODY',
    ...(bodyParamCount > 0 ? { example: { body_text: [bodySamples.slice(0, bodyParamCount)] } } : {}),
  })

  if (footerText) {
    components.push({
      text: footerText,
      type: 'FOOTER',
    })
  }

  if (buttonText) {
    components.push({
      buttons: [{ text: buttonText, type: 'QUICK_REPLY' }],
      type: 'BUTTONS',
    })
  }

  try {
    const result = await createWhatsappCloudTemplate(context.accessToken, context.wabaId, {
      category: input.category,
      components,
      language,
      name,
    })

    revalidatePath('/settings/channels/templates')
    return { id: result.id, status: result.status }
  } catch (error) {
    console.error('[WhatsApp Templates] A Meta recusou o modelo')
    return { error: describeSendFailure(error, 'A Meta não aceitou o modelo. Confira o nome (não pode repetir), o texto e as variáveis.') }
  }
}

export async function normalizeWhatsappTemplateName(name: string) {
  return normalizeTemplateName(name)
}
