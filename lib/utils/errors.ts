/**
 * Transforma um erro do banco (Supabase/Postgres) numa mensagem que o usuário
 * entende. Nunca mostre error.message cru: ele vem em inglês e com nomes de
 * tabela ("new row violates row-level security policy for table ...").
 *
 * Uso em Server Actions:
 *   if (error) return { error: toUserMessage(error, 'Não foi possível salvar o negócio.') }
 */

type DbErrorLike = {
  code?: string | null
  message?: string | null
  details?: string | null
} | null | undefined

export const GENERIC_ERROR = 'Não foi possível concluir a ação. Tente de novo.'
export const PERMISSION_ERROR = 'Você não tem permissão para fazer isso.'
export const NOT_FOUND_ERROR = 'Registro não encontrado, ou você não tem acesso a ele.'

/** Mensagens escritas por nós nos gatilhos do banco já vêm prontas em português. */
function isOurMessage(message: string): boolean {
  // As mensagens do Postgres são em inglês e sempre começam com minúscula ou
  // com um termo técnico; as nossas começam com maiúscula e terminam com ponto.
  return /^[A-ZÀ-Ú]/.test(message) && !/^(ERROR|JSON|JWT|Could not|Failed|The |No |Invalid |Results )/.test(message)
}

export function toUserMessage(error: DbErrorLike | Error | string, fallback: string = GENERIC_ERROR): string {
  if (!error) return fallback
  if (typeof error === 'string') return isOurMessage(error) ? error : fallback

  const code = 'code' in error && typeof error.code === 'string' ? error.code : ''
  const message = typeof error.message === 'string' ? error.message : ''

  // Regras de negócio levantadas pelos nossos gatilhos (PF001 limite de leads,
  // PF002 limite de pessoas, PF003 proteção do dono do workspace).
  if (code.startsWith('PF')) return message || fallback

  switch (code) {
    case '42501': // sem permissão (RLS ou GRANT)
      return PERMISSION_ERROR
    case 'PGRST116': // .single() sem linha: não existe ou o RLS escondeu
      return NOT_FOUND_ERROR
    case '23505': // único
      return 'Já existe um registro com esses dados.'
    case '23503': // chave estrangeira
      return /is still referenced|still referenced/.test(message)
        ? 'Este item está em uso e não pode ser removido.'
        : 'Um dos itens escolhidos não existe mais ou pertence a outro workspace.'
    case '23502': // obrigatório
      return 'Preencha os campos obrigatórios.'
    case '23514': // check, ou regra nossa de gatilho com mensagem pronta
    case 'P0001':
      return isOurMessage(message) ? message : 'Um dos valores informados não é aceito.'
    case '22P02': // texto que não é uuid/número/enum
    case '22007':
    case '22008':
      return 'Um dos valores informados está em formato inválido.'
    case '22001':
      return 'Um dos textos informados é longo demais.'
    case '40001':
    case '40P01':
      return 'Outra alteração aconteceu ao mesmo tempo. Tente de novo.'
    default:
      break
  }

  if (/row-level security/i.test(message) || /permission denied/i.test(message)) return PERMISSION_ERROR
  if (/fetch failed|network|ECONNREFUSED|timeout/i.test(message)) {
    return 'Não foi possível falar com o servidor. Confira a conexão e tente de novo.'
  }

  return fallback
}
