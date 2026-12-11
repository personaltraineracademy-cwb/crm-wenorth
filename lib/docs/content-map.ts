export interface DocPage {
  title: string
  description: string
}

export const DOC_PAGES: Record<string, DocPage> = {
  authentication: {
    title: 'Autenticação',
    description: 'Como autenticar as requisições à API do WeNorth CRM com tokens Bearer.',
  },
  'api-tokens': {
    title: 'Tokens de API',
    description: 'Quem cria, como funciona a validade e como revogar tokens de acesso.',
  },
  scopes: {
    title: 'Escopos',
    description: 'Lista completa dos escopos de permissão.',
  },
  pagination: {
    title: 'Paginação',
    description: 'Como percorrer listas com page e limit.',
  },
  filtering: {
    title: 'Filtros e busca',
    description: 'Parâmetros para filtrar, buscar e ordenar listas.',
  },
  errors: {
    title: 'Erros',
    description: 'Formato das respostas de erro e códigos HTTP.',
  },
  'rate-limits': {
    title: 'Limite de requisições',
    description: 'Quantas requisições cabem por token e como tratar o status 429.',
  },
  webhooks: {
    title: 'Webhooks de saída',
    description: 'Receba os eventos do CRM no seu sistema, com assinatura HMAC.',
  },
  'inbound-leads': {
    title: 'Captura de leads',
    description: 'Receba leads e respostas de qualquer formulário, sem criar duplicados e sem perder nenhuma resposta.',
  },
  examples: {
    title: 'Exemplos de integração',
    description: 'Exemplos práticos em JavaScript, Python e cURL.',
  },
}
