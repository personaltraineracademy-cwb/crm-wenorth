/**
 * Regras e mensagens de autenticação usadas pela tela e pelo servidor.
 * Arquivo puro (sem nada de servidor): pode ser importado por componentes cliente.
 */
import { z } from 'zod'

/** Cookie gravado pelo /auth/callback quando o link é de recuperação de senha. */
export const RECOVERY_COOKIE = 'pf_recovery'
export const RECOVERY_MAX_AGE = 60 * 15

export const PASSWORD_MIN = 8
// O Supabase (bcrypt) só considera os primeiros 72 bytes.
export const PASSWORD_MAX = 72
export const NAME_MAX = 80
export const WORKSPACE_NAME_MAX = 60

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, 'Informe o e-mail.')
  .max(254, 'E-mail longo demais.')
  .email('E-mail inválido.')

export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN, `A senha precisa ter pelo menos ${PASSWORD_MIN} caracteres.`)
  .max(PASSWORD_MAX, `A senha pode ter no máximo ${PASSWORD_MAX} caracteres.`)

export const fullNameSchema = z
  .string()
  .trim()
  .min(2, 'O nome precisa ter pelo menos 2 caracteres.')
  .max(NAME_MAX, `O nome pode ter no máximo ${NAME_MAX} caracteres.`)

export const workspaceNameSchema = z
  .string()
  .trim()
  .min(2, 'O nome precisa ter pelo menos 2 caracteres.')
  .max(WORKSPACE_NAME_MAX, `O nome pode ter no máximo ${WORKSPACE_NAME_MAX} caracteres.`)

export const RATE_LIMIT_MESSAGE = 'Muitas tentativas seguidas. Aguarde alguns minutos e tente de novo.'
export const GENERIC_AUTH_ERROR = 'Não foi possível concluir agora. Tente de novo em instantes.'
export const INVALID_LINK_MESSAGE =
  'Este link é inválido, já foi usado ou venceu. Peça um novo link (e abra-o no mesmo navegador em que fez o pedido).'

type AuthErrorLike = { code?: string | null; status?: number | null; message?: string | null } | null | undefined

/** Traduz o erro do Supabase Auth. Nunca revela se o e-mail existe. */
export function authErrorMessage(error: AuthErrorLike, fallback: string = GENERIC_AUTH_ERROR): string {
  if (!error) return fallback
  const code = error.code ?? ''
  const message = error.message ?? ''

  if (
    error.status === 429 ||
    code === 'over_request_rate_limit' ||
    code === 'over_email_send_rate_limit' ||
    /rate limit/i.test(message)
  ) {
    return RATE_LIMIT_MESSAGE
  }
  switch (code) {
    case 'invalid_credentials':
      return 'E-mail ou senha incorretos.'
    case 'email_not_confirmed':
      return 'Confirme seu e-mail antes de entrar: abra o link que enviamos para a sua caixa de entrada.'
    case 'weak_password':
      return 'Senha fraca. Use pelo menos 8 caracteres, misturando letras e números.'
    case 'same_password':
      return 'A nova senha precisa ser diferente da senha atual.'
    case 'reauthentication_needed':
    case 'reauthentication_not_valid':
      return 'Por segurança, entre de novo na sua conta e repita a troca.'
    case 'session_not_found':
    case 'session_expired':
    case 'refresh_token_not_found':
    case 'bad_jwt':
      return 'Sua sessão expirou. Entre novamente.'
    case 'flow_state_expired':
    case 'flow_state_not_found':
    case 'otp_expired':
    case 'bad_code_verifier':
      return INVALID_LINK_MESSAGE
    case 'email_address_invalid':
    case 'validation_failed':
      return 'E-mail inválido. Confira se digitou o endereço certo.'
    // O servidor de e-mail recusou o endereço (ex.: envio padrão do Supabase,
    // que só manda para a equipe): o endereço pode estar certo.
    case 'email_address_not_authorized':
      return 'Não conseguimos enviar o e-mail para este endereço agora. Tente de novo mais tarde ou fale com o suporte.'
    case 'signup_disabled':
    case 'email_provider_disabled':
      return 'O cadastro está desativado no momento.'
    default:
      return fallback
  }
}
