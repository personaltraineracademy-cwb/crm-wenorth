import { redirect } from 'next/navigation'
import Link from 'next/link'
import { AlertTriangle, LogIn, XCircle } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { acceptInvite, type AcceptInviteErrorCode } from '@/lib/actions/collaboration'
import { FREE_MEMBER_LIMIT } from '@/lib/limits'
import { closeMasterEntry, getPlatformAccess } from '@/lib/platform/access'
import { Card, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'

export const metadata = { title: 'Convite' }

interface InvitePageProps {
  params: Promise<{ token: string }>
  searchParams: Promise<{ erro?: string }>
}

const ACCEPT_ERRORS: Record<AcceptInviteErrorCode, string> = {
  'nao-logado': 'Entre na sua conta para aceitar o convite.',
  invalido: 'Convite inválido ou não encontrado.',
  usado: 'Este convite já foi utilizado.',
  vencido: 'Este convite expirou. Peça um novo convite ao administrador do workspace.',
  'outro-email': 'Este convite foi enviado para outro e-mail. Entre com a conta desse e-mail para aceitar.',
  limite:
    'O workspace atingiu o limite de pessoas do plano Free. Peça ao administrador para liberar uma vaga ou fazer upgrade para o Pro.',
  mestre: 'O login mestre não aceita convites. Para ver esta conta, entre pelo painel mestre.',
  falha: 'Não foi possível aceitar o convite agora. Tente de novo em instantes.',
}

function isAcceptErrorCode(value: unknown): value is AcceptInviteErrorCode {
  return typeof value === 'string' && value in ACCEPT_ERRORS
}

/**
 * ?erro= pode trazer o código (preferido) ou o texto devolvido por acceptInvite
 * (o login/cadastro repassa o texto). Texto livre vindo da URL nunca é exibido:
 * só os nossos textos conhecidos; o resto vira a mensagem genérica.
 */
function resolveAcceptError(erro: string | undefined): { code: AcceptInviteErrorCode; message: string } | null {
  if (!erro) return null
  if (isAcceptErrorCode(erro)) return { code: erro, message: ACCEPT_ERRORS[erro] }
  if (erro.startsWith('Este convite foi enviado para ')) return { code: 'outro-email', message: ACCEPT_ERRORS['outro-email'] }
  if (/limite/i.test(erro)) return { code: 'limite', message: ACCEPT_ERRORS.limite }
  if (/expirou/i.test(erro)) return { code: 'vencido', message: ACCEPT_ERRORS.vencido }
  if (/já foi utilizado/i.test(erro)) return { code: 'usado', message: ACCEPT_ERRORS.usado }
  if (/Entre na sua conta/i.test(erro)) return { code: 'nao-logado', message: ACCEPT_ERRORS['nao-logado'] }
  return { code: 'falha', message: ACCEPT_ERRORS.falha }
}

const linkPrimary =
  'inline-flex w-full items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-light/60'
const linkSecondary =
  'inline-flex w-full items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-light/60'

export default async function InvitePage({ params, searchParams }: InvitePageProps) {
  const { token } = await params
  const { erro } = await searchParams
  const invitePath = `/invite/${encodeURIComponent(token)}`

  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  // Leitura com service role: quem ainda não é membro precisa ver o convite.
  const service = createServiceClient()
  const { data: invite } = await service
    .from('workspace_invites')
    .select('email, role, accepted_at, expires_at, workspace_id, workspaces(name, plan)')
    .eq('token', token)
    .maybeSingle()

  if (!invite) return <InviteError message={ACCEPT_ERRORS.invalido} loggedIn={!!user} />

  // Quem já entrou pelo convite e volta ao link vai direto para o app.
  if (invite.accepted_at) {
    if (user) {
      const { count } = await service
        .from('workspace_members')
        .select('*', { count: 'exact', head: true })
        .eq('workspace_id', invite.workspace_id)
        .eq('user_id', user.id)
      if (count) redirect('/dashboard')
    }
    return <InviteError message={ACCEPT_ERRORS.usado} loggedIn={!!user} />
  }

  if (new Date(invite.expires_at).getTime() < Date.now()) {
    return <InviteError message={ACCEPT_ERRORS.vencido} loggedIn={!!user} />
  }

  const workspaceInfo = invite.workspaces as { name: string; plan: string } | null
  const workspaceName = workspaceInfo?.name ?? 'workspace'
  const roleName = invite.role === 'admin' ? 'Administrador' : 'Membro'
  const acceptError = resolveAcceptError(erro)
  // Logado, o aviso "entre na sua conta" não faz sentido: o botão de aceitar resolve.
  const errorMessage = acceptError && !(user && acceptError.code === 'nao-logado') ? acceptError.message : null

  // Sem sessão: entrar ou criar conta e voltar para este convite.
  if (!user) {
    const next = encodeURIComponent(invitePath)
    return (
      <div className="mx-auto max-w-md">
        <Card className="border-border/60 shadow-lg">
          <CardHeader className="pb-4 text-center">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-brand-light/10">
              <LogIn className="h-6 w-6 text-brand-light" />
            </div>
            <CardTitle className="text-xl">Você foi convidado!</CardTitle>
            <CardDescription className="mt-1.5">
              Para entrar no workspace <strong>{workspaceName}</strong> como <strong>{roleName}</strong>, entre ou
              crie sua conta com o e-mail <strong className="break-all">{invite.email}</strong>.
            </CardDescription>
            {errorMessage && <ErrorNotice message={errorMessage} />}
          </CardHeader>
          <CardFooter className="flex flex-col gap-2">
            <Link href={`/login?next=${next}&email=${encodeURIComponent(invite.email)}`} className={linkPrimary}>
              Já tenho conta: entrar
            </Link>
            <Link href={`/register?next=${next}&email=${encodeURIComponent(invite.email)}`} className={linkSecondary}>
              Criar conta
            </Link>
          </CardFooter>
        </Card>
      </div>
    )
  }

  // Logado com outro e-mail: mostrar antes de qualquer clique.
  const sameEmail = (user.email ?? '').trim().toLowerCase() === invite.email.trim().toLowerCase()
  if (!sameEmail) {
    const switchAccount = async () => {
      'use server'
      const client = await createClient()
      await closeMasterEntry(client)
      await client.auth.signOut()
      redirect(`/login?next=${encodeURIComponent(invitePath)}`)
    }

    return (
      <div className="mx-auto max-w-md">
        <Card className="border-border/60 shadow-lg">
          <CardHeader className="pb-4 text-center">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-amber-500/10">
              <AlertTriangle className="h-6 w-6 text-amber-400" />
            </div>
            <CardTitle className="text-xl">Convite para outro e-mail</CardTitle>
            <CardDescription className="mt-1.5">
              Este convite para o workspace <strong>{workspaceName}</strong> foi enviado para{' '}
              <strong className="break-all">{invite.email}</strong>, mas você entrou como{' '}
              <strong className="break-all">{user.email}</strong>. Para aceitar, entre com a conta do e-mail
              convidado.
            </CardDescription>
          </CardHeader>
          <CardFooter className="flex flex-col gap-2">
            <form action={switchAccount} className="w-full">
              <Button type="submit" className="w-full">
                Sair e entrar com outra conta
              </Button>
            </form>
            <Link href="/dashboard" className={linkSecondary}>
              Voltar para o app
            </Link>
          </CardFooter>
        </Card>
      </div>
    )
  }

  // Login mestre: não entra na equipe de ninguém (acceptInvite também recusa).
  if ((await getPlatformAccess(user.id)).isPlatformAdmin) {
    return <InviteError message={ACCEPT_ERRORS.mestre} loggedIn />
  }

  // Aviso antecipado do limite do plano (o banco também barra no aceite).
  let atLimit = false
  if (workspaceInfo?.plan === 'free') {
    const { count } = await service
      .from('workspace_members')
      .select('*', { count: 'exact', head: true })
      .eq('workspace_id', invite.workspace_id)
    atLimit = (count ?? 0) >= FREE_MEMBER_LIMIT
  }

  async function handleAccept() {
    'use server'
    const result = await acceptInvite(token)
    if (result.error) {
      redirect(`${invitePath}?erro=${result.code ?? 'falha'}`)
    }
    redirect('/dashboard')
  }

  return (
    <div className="mx-auto max-w-md">
      <Card className="border-border/60 shadow-lg">
        <CardHeader className="pb-4 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-brand-light/10">
            <LogIn className="h-6 w-6 text-brand-light" />
          </div>
          <CardTitle className="text-xl">Você foi convidado!</CardTitle>
          <CardDescription className="mt-1.5">
            Entre no workspace <strong>{workspaceName}</strong> como <strong>{roleName}</strong>.
          </CardDescription>
          {(errorMessage || atLimit) && <ErrorNotice message={errorMessage ?? ACCEPT_ERRORS.limite} />}
        </CardHeader>
        <CardFooter className="flex flex-col gap-2">
          {!atLimit && (
            <form action={handleAccept} className="w-full">
              <Button type="submit" className="w-full">
                Aceitar convite
              </Button>
            </form>
          )}
          <Link href="/dashboard" className={linkSecondary}>
            {atLimit ? 'Voltar para o app' : 'Agora não'}
          </Link>
        </CardFooter>
      </Card>
    </div>
  )
}

function ErrorNotice({ message }: { message: string }) {
  return (
    <p
      role="alert"
      className="mt-4 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-left text-sm text-foreground"
    >
      {message}
    </p>
  )
}

function InviteError({ message, loggedIn }: { message: string; loggedIn: boolean }) {
  return (
    <div className="mx-auto max-w-md">
      <Card className="border-border/60 shadow-lg">
        <CardHeader className="pb-4 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-destructive/10">
            <XCircle className="h-6 w-6 text-destructive" />
          </div>
          <CardTitle className="text-xl">Convite indisponível</CardTitle>
          <CardDescription className="mt-1.5">{message}</CardDescription>
        </CardHeader>
        <CardFooter>
          <Link href={loggedIn ? '/dashboard' : '/login'} className={linkPrimary}>
            {loggedIn ? 'Ir para o app' : 'Entrar'}
          </Link>
        </CardFooter>
      </Card>
    </div>
  )
}
