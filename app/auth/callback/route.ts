import { NextResponse, type NextRequest } from 'next/server'
import type { EmailOtpType } from '@supabase/supabase-js'
import { createClient } from '@/lib/supabase/server'
import { safeNextPath } from '@/lib/supabase/middleware'
import { RECOVERY_COOKIE, RECOVERY_MAX_AGE } from '@/app/auth/rules'

const OTP_TYPES: EmailOtpType[] = ['signup', 'invite', 'magiclink', 'recovery', 'email_change', 'email']

/** Origem pública (atrás do proxy o request.url pode ser o host interno). */
function publicOrigin(request: NextRequest): string {
  const host = request.headers.get('x-forwarded-host')
  const proto = request.headers.get('x-forwarded-proto')
  if (host) return `${proto ?? 'https'}://${host}`
  return request.nextUrl.origin
}

/**
 * Destino pedido dentro de `redirect_to` (o endereço que o app mandou ao
 * Supabase ao pedir o e-mail, ex.: .../auth/callback?next=/onboarding). Só o
 * caminho `next` é aproveitado, e passa por `safeNextPath`: o host de
 * `redirect_to` é ignorado, então não dá para usar o link para mandar alguém a
 * outro site.
 */
function nextFromRedirectTo(raw: string | null): string | null {
  if (!raw) return null
  try {
    return safeNextPath(new URL(raw).searchParams.get('next'))
  } catch {
    return null
  }
}

/**
 * Retorno dos links enviados por e-mail (confirmar cadastro, recuperar senha,
 * trocar e-mail). Valida o link, abre a sessão e segue para `next`.
 *
 * Os modelos de e-mail (supabase/templates) mandam `token_hash` + `type`: esse
 * formato funciona em qualquer navegador ou aparelho. O formato antigo
 * (`code`, PKCE) só funciona no navegador que fez o pedido e continua aceito.
 */
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl
  const origin = publicOrigin(request)
  const code = searchParams.get('code')
  const tokenHash = searchParams.get('token_hash')
  const otpType = searchParams.get('type')
  const next =
    safeNextPath(searchParams.get('next')) ?? nextFromRedirectTo(searchParams.get('redirect_to')) ?? '/dashboard'
  const isRecovery = next === '/reset-password' || otpType === 'recovery'

  const isEmailChange = otpType === 'email_change' || next.startsWith('/settings/account')
  const fail = () =>
    NextResponse.redirect(
      isRecovery
        ? `${origin}/forgot-password?erro=link`
        : isEmailChange
          ? `${origin}/settings/account?email=link-invalido`
          : `${origin}/login?error=auth_callback_failed`
    )

  // O Supabase manda ?error=...&error_code=otp_expired quando o link venceu.
  if (searchParams.get('error') || searchParams.get('error_code')) return fail()

  const supabase = await createClient()
  let userId: string | null = null

  // Troca de e-mail: o Supabase já aplica a troca ao validar o link (antes de
  // voltar para cá). Sem erro na volta, a confirmação deu certo mesmo que não
  // haja código (1º de 2 links, quando a troca pede os dois endereços) ou que
  // a troca do código pela sessão falhe (a pessoa já está logada; o código
  // PKCE da troca de e-mail não fica salvo no navegador). Vai para a conta.
  if (isEmailChange && !tokenHash) {
    if (code) await supabase.auth.exchangeCodeForSession(code).catch(() => null)
    // Renova a sessão para o menu e as telas já mostrarem o e-mail novo.
    await supabase.auth.refreshSession().catch(() => null)
    return NextResponse.redirect(`${origin}/settings/account?email=confirmado`)
  }

  if (code) {
    const { data, error } = await supabase.auth.exchangeCodeForSession(code)
    if (error || !data.user) return fail()
    userId = data.user.id
  } else if (tokenHash && otpType && OTP_TYPES.includes(otpType as EmailOtpType)) {
    const type = OTP_TYPES.find((t) => t === otpType)
    if (!type) return fail()
    const { data, error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type })
    if (error) return fail()
    if (type === 'email_change') {
      // Quando a troca pede confirmação nos dois endereços, o 1º link é aceito
      // sem devolver usuário. A tela da conta diz qual dos dois casos foi.
      await supabase.auth.refreshSession().catch(() => null)
      return NextResponse.redirect(`${origin}/settings/account?email=confirmado`)
    }
    if (!data.user) return fail()
    userId = data.user.id
  } else {
    return fail()
  }

  const response = NextResponse.redirect(`${origin}${isRecovery ? '/reset-password' : next}`)
  if (isRecovery) {
    // Marca que esta sessão veio do link de recuperação: só ela pode definir
    // a senha sem informar a atual, e só por alguns minutos.
    response.cookies.set(RECOVERY_COOKIE, userId, {
      maxAge: RECOVERY_MAX_AGE,
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      secure: origin.startsWith('https://'),
    })
  }
  return response
}
