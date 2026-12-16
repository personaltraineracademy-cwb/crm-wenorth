'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { AlertCircle, CheckCircle2, ExternalLink, KeyRound, Loader2, Megaphone, RefreshCw, Unplug } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  connectMetaAds,
  disconnectMetaAds,
  refreshMetaAds,
  updateMetaAdsAccounts,
  verifyMetaAdsToken,
  type MetaAdsSettings,
} from '@/lib/actions/meta-ads'

type VerifiedAccount = { accountId: string; name: string; currency: string | null; accountStatus: number | null }

const panel = { background: 'rgb(var(--pf-line)/0.04)', border: '1px solid rgb(var(--pf-line)/0.10)' }

const ACCOUNT_STATUS: Record<number, string> = {
  1: 'Ativa',
  2: 'Desativada',
  3: 'Pagamento pendente',
  7: 'Em análise',
  8: 'Pagamento pendente',
  9: 'Em carência',
  100: 'Fechando',
  101: 'Fechada',
}

function formatDateTime(value: string | null) {
  if (!value) return 'ainda não'
  return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(value))
}

export function MetaAdsSettingsClient({ settings, isAdmin }: { settings: MetaAdsSettings; isAdmin: boolean }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [replacing, setReplacing] = useState(false)
  const [token, setToken] = useState('')
  const [verified, setVerified] = useState<{ userName: string | null; accounts: VerifiedAccount[] } | null>(null)
  const [chosen, setChosen] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)
  const [accountsDraft, setAccountsDraft] = useState<string[]>(settings.accounts.filter((a) => a.selected).map((a) => a.accountId))
  const [confirmDisconnect, setConfirmDisconnect] = useState(false)

  const conn = settings.connection
  const showConnectForm = isAdmin && (!conn || replacing)

  const header = (
    <div>
      <h2 className="text-[20px] font-semibold tracking-[-0.02em] text-[rgb(var(--pf-heading))]">Meta Ads</h2>
      <p className="mt-0.5 text-sm text-slate">
        Conecte as contas de anúncios do Facebook e do Instagram para ver investimento, leads e retorno no painel.
      </p>
    </div>
  )

  function verify() {
    setError(null)
    startTransition(async () => {
      const result = await verifyMetaAdsToken(token)
      if (!result.ok) {
        setError(result.error)
        setVerified(null)
        return
      }
      setVerified({ userName: result.userName, accounts: result.accounts })
      setChosen(result.accounts.filter((a) => a.accountStatus === 1).map((a) => a.accountId).slice(0, 5))
    })
  }

  function connect() {
    setError(null)
    startTransition(async () => {
      const result = await connectMetaAds({ token, accountIds: chosen })
      if (!result.ok) {
        setError(result.error)
        return
      }
      setToken('')
      setVerified(null)
      setReplacing(false)
      if (result.syncError) toast.warning(`Conectado, mas a primeira leitura falhou: ${result.syncError}`)
      else toast.success(`Meta Ads conectado. ${result.rows} linhas de números importadas.`)
      router.refresh()
    })
  }

  function saveAccounts() {
    startTransition(async () => {
      const result = await updateMetaAdsAccounts(accountsDraft)
      if (!result.ok) toast.error(result.error)
      else {
        toast.success('Contas atualizadas.')
        router.refresh()
      }
    })
  }

  function refresh() {
    startTransition(async () => {
      const result = await refreshMetaAds()
      if (!result.ok) toast.error(result.error)
      else toast.success('Números atualizados.')
      router.refresh()
    })
  }

  function disconnect() {
    startTransition(async () => {
      const result = await disconnectMetaAds()
      setConfirmDisconnect(false)
      if (!result.ok) toast.error(result.error)
      else {
        toast.success('Meta Ads desconectado. O token e os números foram apagados.')
        router.refresh()
      }
    })
  }

  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id])

  return (
    <div className="space-y-6">
      {header}

      {!settings.configured && (
        <Notice tone="warn" title="Falta uma configuração no servidor">
          A chave que protege o token (META_ADS_TOKEN_KEY) não está configurada. Sem ela a conexão fica desligada.
        </Notice>
      )}

      {!isAdmin && !conn && (
        <Notice tone="info" title="Acesso restrito">
          Apenas administradores do workspace podem conectar o Meta Ads. Peça a um administrador.
        </Notice>
      )}

      {conn && (
        <section className="space-y-4 rounded-2xl p-5" style={panel} aria-label="Conexão atual">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <span className="mt-0.5 flex h-9 w-9 items-center justify-center rounded-xl bg-[#0e5a3c]/30">
                <Megaphone className="h-4 w-4 text-brand-light" />
              </span>
              <div className="space-y-1">
                <p className="flex items-center gap-2 text-sm font-semibold text-geyser">
                  {conn.status === 'connected' ? (
                    <><CheckCircle2 className="h-4 w-4 text-emerald-400" /> Conectado</>
                  ) : (
                    <><AlertCircle className="h-4 w-4 text-amber-400" /> Precisa de atenção</>
                  )}
                </p>
                <p className="text-[13px] text-slate">
                  Token de {conn.metaUserName ?? 'usuário da Meta'} (termina em {conn.tokenHint ?? '…'}). Última atualização:{' '}
                  {formatDateTime(conn.lastSyncAt)}. Atualiza sozinho a cada hora.
                </p>
                {conn.lastError && <p className="text-[13px] text-amber-700 dark:text-amber-300">{conn.lastError}</p>}
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={refresh} disabled={pending} className="gap-1.5">
                <RefreshCw className="h-3.5 w-3.5" /> Atualizar agora
              </Button>
              {isAdmin && (
                <Button variant="outline" size="sm" onClick={() => setReplacing((v) => !v)} disabled={pending} className="gap-1.5">
                  <KeyRound className="h-3.5 w-3.5" /> {replacing ? 'Cancelar troca' : 'Trocar token'}
                </Button>
              )}
            </div>
          </div>

          {settings.accounts.length > 0 && (
            <div className="space-y-2">
              <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-slate">Contas de anúncios no painel</p>
              <div className="grid gap-2 sm:grid-cols-2">
                {settings.accounts.map((a) => (
                  <label key={a.accountId} className="flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5" style={panel}>
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-[#0e5a3c]"
                      checked={accountsDraft.includes(a.accountId)}
                      disabled={!isAdmin || pending}
                      onChange={() => setAccountsDraft((d) => toggle(d, a.accountId))}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm text-geyser">{a.name}</span>
                      <span className="block text-[12px] text-slate">
                        {a.accountId.replace('act_', 'ID ')} · {a.currency ?? 'moeda ?'} · {ACCOUNT_STATUS[a.accountStatus ?? 0] ?? 'situação desconhecida'}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
              {isAdmin && (
                <div className="flex flex-wrap gap-2 pt-1">
                  <Button size="sm" onClick={saveAccounts} disabled={pending || accountsDraft.length === 0}>
                    Salvar contas
                  </Button>
                  {!confirmDisconnect ? (
                    <Button variant="ghost" size="sm" className="gap-1.5 text-red-700 dark:text-red-300 hover:text-red-700 dark:hover:text-red-200" onClick={() => setConfirmDisconnect(true)} disabled={pending}>
                      <Unplug className="h-3.5 w-3.5" /> Desconectar
                    </Button>
                  ) : (
                    <span className="flex flex-wrap items-center gap-2 text-[13px] text-red-700 dark:text-red-200">
                      Apagar o token e todos os números do Meta Ads deste workspace?
                      <Button size="sm" variant="destructive" onClick={disconnect} disabled={pending}>Sim, desconectar</Button>
                      <Button size="sm" variant="ghost" onClick={() => setConfirmDisconnect(false)}>Cancelar</Button>
                    </span>
                  )}
                </div>
              )}
            </div>
          )}

          <p className="text-[13px] text-slate">
            Os números aparecem no <Link href="/dashboard?aba=meta" className="text-brand-light underline-offset-2 hover:underline">painel, na aba Meta Ads</Link>.
          </p>
        </section>
      )}

      {showConnectForm && (
        <section className="space-y-5 rounded-2xl p-5" style={panel} aria-label="Conectar com token">
          <div className="space-y-2">
            <p className="text-sm font-semibold text-geyser">{conn ? 'Trocar o token' : 'Conectar com um token da Meta'}</p>
            <ol className="list-decimal space-y-1.5 pl-5 text-[13px] leading-6 text-slate">
              <li>
                No Gerenciador de Negócios da Meta, abra <b className="text-geyser">Configurações do negócio → Usuários do sistema</b> e crie um
                usuário do sistema (ou use um que já existe).
              </li>
              <li>Em <b className="text-geyser">Atribuir ativos</b>, dê a ele acesso às contas de anúncios que quer ver no painel.</li>
              <li>
                Clique em <b className="text-geyser">Gerar novo token</b>, escolha o seu app, marque a permissão <b className="text-geyser">ads_read</b> e
                escolha a validade (&quot;nunca expira&quot; evita ter que trocar depois).
              </li>
              <li>Copie o token e cole abaixo. Ele fica guardado cifrado e ninguém consegue vê-lo depois, nem os administradores.</li>
            </ol>
            <p className="text-[12px] text-slate">
              Token gerado no Explorador da Graph API também funciona, mas expira em cerca de 1 a 2 horas.{' '}
              <a
                href="https://developers.facebook.com/docs/business-management-apis/system-users/install-apps-and-generate-tokens"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-brand-light hover:underline"
              >
                Guia da Meta <ExternalLink className="h-3 w-3" />
              </a>
            </p>
          </div>

          <div className="space-y-2">
            <label htmlFor="meta-token" className="text-[13px] font-medium text-geyser">Token de acesso</label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                id="meta-token"
                type="password"
                autoComplete="off"
                spellCheck={false}
                placeholder="EAAG…"
                value={token}
                onChange={(e) => {
                  setToken(e.target.value)
                  setVerified(null)
                  setError(null)
                }}
                className="flex-1 font-mono"
              />
              <Button onClick={verify} disabled={pending || !token.trim()} className="gap-1.5">
                {pending && !verified ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                Verificar token
              </Button>
            </div>
            {error && (
              <p role="alert" className="flex items-start gap-2 text-[13px] text-red-700 dark:text-red-300">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> {error}
              </p>
            )}
          </div>

          {verified && (
            <div className="space-y-3">
              <p className="flex items-center gap-2 text-[13px] text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="h-4 w-4" /> Token válido de {verified.userName ?? 'usuário da Meta'}. Escolha as contas que entram no painel:
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                {verified.accounts.map((a) => (
                  <label key={a.accountId} className="flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5" style={panel}>
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-[#0e5a3c]"
                      checked={chosen.includes(a.accountId)}
                      onChange={() => setChosen((c) => toggle(c, a.accountId))}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm text-geyser">{a.name}</span>
                      <span className="block text-[12px] text-slate">
                        {a.accountId.replace('act_', 'ID ')} · {a.currency ?? 'moeda ?'} · {ACCOUNT_STATUS[a.accountStatus ?? 0] ?? 'situação desconhecida'}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
              <Button onClick={connect} disabled={pending || chosen.length === 0} className="gap-1.5">
                {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                Conectar e importar os últimos 90 dias
              </Button>
            </div>
          )}
        </section>
      )}
    </div>
  )
}

function Notice({ tone, title, children }: { tone: 'warn' | 'info'; title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl p-5" style={panel}>
      <div className="flex items-start gap-3">
        <AlertCircle className={`mt-0.5 h-5 w-5 shrink-0 ${tone === 'warn' ? 'text-amber-400' : 'text-slate'}`} />
        <div className="space-y-1">
          <p className="text-sm font-semibold text-geyser">{title}</p>
          <p className="text-sm leading-6 text-slate">{children}</p>
        </div>
      </div>
    </div>
  )
}
