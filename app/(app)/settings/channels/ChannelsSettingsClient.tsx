'use client'

import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useEffect, useState } from 'react'
import { AlertCircle, Crown, FileText, MessageSquare, Shield } from 'lucide-react'
import { toast } from 'sonner'
import { ChannelCard } from '@/components/settings/ChannelCard'
import { InboxRoutingCard } from '@/components/settings/InboxRoutingCard'
import { WahaConnectModal } from '@/components/settings/WahaConnectModal'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { deleteChannelConnection } from '@/lib/actions/channels'
import type { InboxRoutingOptions } from '@/lib/actions/inbox-routing'
import type { ChannelConnectionSummary } from '@/types/channel-connections'

type Workspace = {
  id: string
  name: string
  plan: 'free' | 'pro'
}

type WhatsAppCloudSession = {
  appId: string
  configId: string
  graphVersion: string
  state: string
}

type FacebookLoginResponse = {
  authResponse?: {
    code?: string
    accessToken?: string
  }
  status?: string
}

type WhatsAppEmbeddedSignupMessage = {
  data?: {
    business_id?: string
    businessId?: string
    phone_number_id?: string
    waba_id?: string
  }
  event?: string
  type?: string
}

type WhatsAppEmbeddedSignupData = NonNullable<WhatsAppEmbeddedSignupMessage['data']>

declare global {
  interface Window {
    FB?: {
      init: (options: {
        appId: string
        autoLogAppEvents?: boolean
        cookie?: boolean
        version: string
        xfbml?: boolean
      }) => void
      login: (
        callback: (response: FacebookLoginResponse) => void,
        options: Record<string, unknown>
      ) => void
    }
    fbAsyncInit?: () => void
  }
}

interface Props {
  workspace: Workspace
  connections: ChannelConnectionSummary[]
  canManageChannels: boolean
  loadError?: string | null
  /** Destino das novas conversas (só chega para administradores). */
  routing?: InboxRoutingOptions | null
  /** O servidor do WhatsApp por QR code está configurado neste ambiente. */
  wahaAvailable?: boolean
}

// Só para exibir. O limite vale no servidor (lib/channels/limits.ts), em todas as rotas de conexão.
const FREE_CHANNEL_LIMIT = 1

const ERROR_MESSAGES: Record<string, string> = {
  account_connected_elsewhere: 'Esta conta já está conectada em outro workspace do WeNorth CRM. Desconecte lá antes de conectar aqui.',
  callback_internal_error: 'Não foi possível concluir a conexão do Instagram. Tente de novo.',
  channel_limit_reached: 'O plano Free permite 1 canal conectado. Desconecte o canal atual ou faça o upgrade para o Pro.',
  instagram_denied: 'A conexão com o Instagram foi cancelada. Nada foi alterado.',
  instagram_not_configured: 'A conexão com o Instagram ainda não está disponível neste ambiente.',
  instagram_state_invalid: 'A sessão de conexão do Instagram expirou ou não é desta conta. Comece de novo.',
  invalid_callback_params: 'A Meta devolveu uma resposta incompleta. Tente conectar de novo.',
  long_lived_token_failed: 'A Meta não liberou o acesso prolongado ao Instagram. Tente conectar de novo.',
  no_active_workspace: 'Selecione um workspace antes de conectar canais.',
  oauth_code_exchange_failed: 'A Meta recusou o código de acesso do Instagram. Tente conectar de novo.',
  oauth_no_token: 'A Meta não devolveu o acesso ao Instagram. Tente conectar de novo.',
  session_expired: 'Sua sessão expirou. Entre novamente e conecte o canal.',
  whatsapp_cloud_callback_failed: 'Não foi possível concluir a conexão do WhatsApp oficial. Tente de novo.',
  whatsapp_cloud_denied: 'A conexão com o WhatsApp oficial foi cancelada. Nada foi alterado.',
  whatsapp_cloud_not_configured: 'A conexão com o WhatsApp oficial ainda não está disponível neste ambiente.',
  whatsapp_cloud_onboarding_failed: 'A Meta não concluiu a configuração do WhatsApp oficial. Tente de novo.',
  whatsapp_cloud_state_invalid: 'A sessão de conexão do WhatsApp oficial expirou. Tente de novo.',
  whatsapp_cloud_user_mismatch: 'A conexão do WhatsApp oficial voltou para um usuário diferente do que a iniciou. Comece de novo.',
  workspace_admin_required: 'Apenas administradores podem conectar canais.',
  workspace_unauthorized: 'Você não tem acesso ao workspace desta conexão.',
}

function isFacebookOrigin(origin: string) {
  try {
    const { protocol, hostname } = new URL(origin)
    return protocol === 'https:' && (hostname === 'facebook.com' || hostname.endsWith('.facebook.com'))
  } catch {
    return false
  }
}

export function ChannelsSettingsClient({
  workspace,
  connections,
  canManageChannels,
  loadError,
  routing = null,
  wahaAvailable = false,
}: Props) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const [isWhatsAppCloudConnecting, setIsWhatsAppCloudConnecting] = useState(false)
  const [isWahaModalOpen, setIsWahaModalOpen] = useState(false)

  const isFreePlan = workspace.plan === 'free'
  const connectedCount = connections.filter((connection) => connection.status === 'connected').length
  const atFreeLimit = isFreePlan && connectedCount >= FREE_CHANNEL_LIMIT

  useEffect(() => {
    const error = searchParams.get('error')
    const success = searchParams.get('success')
    if (!error && !success) return

    // Adiado: o Toaster do layout só passa a ouvir depois dos efeitos desta página
    // (sem isso, o resultado da conexão sumia sem aparecer).
    // Sem cancelar na limpeza: a troca de URL logo abaixo não pode apagar o aviso;
    // o id evita aviso repetido.
    window.setTimeout(() => {
      if (success === 'instagram_connected') {
        toast.success('Instagram conectado com sucesso.', { id: 'channels-result' })
      } else if (success === 'whatsapp_cloud_connected') {
        toast.success('WhatsApp oficial conectado com sucesso.', { id: 'channels-result' })
      } else if (error) {
        toast.error(ERROR_MESSAGES[error] ?? 'Não foi possível concluir a conexão do canal. Tente de novo.', {
          id: 'channels-result',
        })
      }
    }, 0)

    router.replace('/settings/channels')
  }, [router, searchParams])

  useEffect(() => {
    if (!loadError) return
    const timer = window.setTimeout(() => toast.error(loadError, { id: 'channels-load-error' }), 0)
    return () => window.clearTimeout(timer)
  }, [loadError])

  const header = (
    <div className="flex items-start justify-between gap-4">
      <div>
        <h2 className="text-[20px] font-semibold tracking-[-0.02em] text-[rgb(var(--pf-heading))]">Canais de mensagens</h2>
        <p className="mt-0.5 text-sm text-slate">
          Conecte o WeNorth CRM ao WhatsApp e ao Instagram para centralizar a sua comunicação.
        </p>
      </div>
      <Badge variant={workspace.plan === 'pro' ? 'default' : 'secondary'} className="gap-1.5 shrink-0 select-none">
        {workspace.plan === 'pro' ? <Crown className="h-3 w-3" /> : <Shield className="h-3 w-3" />}
        Plano {workspace.plan === 'pro' ? 'Pro' : 'Free'}
      </Badge>
    </div>
  )

  if (!canManageChannels) {
    return (
      <div className="space-y-6">
        {header}
        <div
          className="rounded-2xl p-5"
          style={{
            background: 'rgb(var(--pf-line)/0.04)',
            border: '1px solid rgb(var(--pf-line)/0.10)',
          }}
        >
          <div className="flex items-start gap-3">
            <AlertCircle className="h-5 w-5 shrink-0 text-slate mt-0.5" />
            <div className="space-y-1">
              <p className="text-sm font-semibold text-geyser">Acesso restrito</p>
              <p className="text-sm leading-6 text-slate">
                Apenas administradores do workspace podem conectar, trocar ou remover canais de mensagens.
              </p>
            </div>
          </div>
        </div>
      </div>
    )
  }

  function loadFacebookSdk(appId: string, graphVersion: string) {
    return new Promise<void>((resolve, reject) => {
      const initSdk = () => {
        window.FB?.init({
          appId,
          autoLogAppEvents: true,
          cookie: true,
          version: graphVersion,
          xfbml: true,
        })
        resolve()
      }

      if (window.FB) {
        initSdk()
        return
      }

      window.fbAsyncInit = initSdk

      const existingScript = document.getElementById('facebook-jssdk')
      if (existingScript) {
        const startedAt = Date.now()
        const timer = window.setInterval(() => {
          if (window.FB) {
            window.clearInterval(timer)
            initSdk()
          } else if (Date.now() - startedAt > 10000) {
            window.clearInterval(timer)
            reject(new Error('O SDK da Meta demorou demais para carregar.'))
          }
        }, 150)
        return
      }

      const script = document.createElement('script')
      script.id = 'facebook-jssdk'
      script.async = true
      script.defer = true
      script.crossOrigin = 'anonymous'
      script.src = 'https://connect.facebook.net/pt_BR/sdk.js'
      script.onerror = () => reject(new Error('Não foi possível carregar a conexão da Meta. Desative bloqueadores de anúncio e tente de novo.'))
      document.body.appendChild(script)
    })
  }

  async function handleWhatsappCloudConnect() {
    setIsWhatsAppCloudConnecting(true)
    let cleanupSignupListener: (() => void) | null = null

    try {
      const sessionResponse = await fetch('/api/channels/whatsapp-cloud/session', {
        credentials: 'include',
      })
      if (sessionResponse.status === 401) {
        throw new Error('Sua sessão expirou. Entre novamente.')
      }
      const session = (await sessionResponse.json().catch(() => ({}))) as Partial<WhatsAppCloudSession> & { error?: string }

      if (!sessionResponse.ok || !session.appId || !session.configId || !session.graphVersion || !session.state) {
        throw new Error(session.error ?? 'Não foi possível iniciar a conexão do WhatsApp oficial.')
      }

      const sessionState = session.state
      await loadFacebookSdk(session.appId, session.graphVersion)
      if (!window.FB) {
        throw new Error('A conexão da Meta não abriu. Atualize a página e tente de novo.')
      }

      const signupData: WhatsAppEmbeddedSignupData = {}
      let signupCancelled = false
      const handleSignupMessage = (event: MessageEvent) => {
        if (!isFacebookOrigin(event.origin)) return
        try {
          const payload = (
            typeof event.data === 'string' ? JSON.parse(event.data) : event.data
          ) as WhatsAppEmbeddedSignupMessage

          if (payload.type === 'WA_EMBEDDED_SIGNUP' && payload.event) {
            if (payload.event === 'CANCEL') signupCancelled = true
            Object.assign(signupData, payload.data)
          }
        } catch {
          // A Meta também manda mensagens que não são JSON; são esperadas.
        }
      }

      window.addEventListener('message', handleSignupMessage)
      cleanupSignupListener = () => window.removeEventListener('message', handleSignupMessage)

      window.FB.login(
        (response) => {
          const code = response.authResponse?.code
          cleanupSignupListener?.()

          if (!code) {
            setIsWhatsAppCloudConnecting(false)
            // Sem código e sem resposta de login: o usuário fechou a janela ou cancelou.
            if (signupCancelled || !response.authResponse) {
              toast.info('Conexão com o WhatsApp oficial cancelada. Nada foi alterado.')
            } else {
              toast.error('A Meta não devolveu o código de acesso. Tente conectar de novo; se continuar, fale com o suporte.')
            }
            return
          }

          const params = new URLSearchParams({ code, state: sessionState })
          const businessId = signupData.business_id ?? signupData.businessId
          if (businessId) params.set('business_id', businessId)
          if (signupData.phone_number_id) params.set('phone_number_id', signupData.phone_number_id)
          if (signupData.waba_id) params.set('waba_id', signupData.waba_id)

          window.location.href = `/api/channels/whatsapp-cloud/callback?${params.toString()}`
        },
        {
          auth_type: 'rerequest',
          config_id: session.configId,
          extras: {
            featureType: 'whatsapp_business_app_onboarding',
            sessionInfoVersion: '3',
            setup: {},
          },
          override_default_response_type: true,
          response_type: 'code',
        }
      )
    } catch (error) {
      cleanupSignupListener?.()
      setIsWhatsAppCloudConnecting(false)
      toast.error(error instanceof Error ? error.message : 'Não foi possível conectar o WhatsApp oficial.')
    }
  }

  const handleConnect = (provider: 'instagram' | 'whatsapp_cloud' | 'whatsapp_waha') => {
    if (atFreeLimit) {
      toast.warning(
        `Limite de canais atingido. O plano Free permite ${FREE_CHANNEL_LIMIT} canal conectado.`,
        {
          action: {
            label: 'Ver planos',
            onClick: () => router.push('/settings/billing'),
          },
        }
      )
      return
    }

    if (provider === 'instagram') {
      window.location.href = '/api/channels/instagram/connect'
      return
    }

    if (provider === 'whatsapp_waha') {
      setIsWahaModalOpen(true)
      return
    }

    void handleWhatsappCloudConnect()
  }

  const handleDisconnect = async (connectionId: string) => {
    const { error } = await deleteChannelConnection(connectionId)
    if (error) {
      toast.error(error)
      // Mantém o diálogo aberto para tentar de novo.
      throw new Error(error)
    }
    toast.success('Canal desconectado. O histórico de conversas foi mantido.')
    router.refresh()
  }

  const instagramConnection = connections.find((connection) => connection.provider === 'instagram')
  const whatsappCloudConnection = connections.find((connection) => connection.provider === 'whatsapp_cloud')
  const wahaConnection = connections.find((connection) => connection.provider === 'whatsapp_waha')
  // Sem o servidor configurado, o cartão só aparece se já existir um canal (para poder desconectar).
  const showWaha = wahaAvailable || Boolean(wahaConnection)

  return (
    <div className="space-y-6">
      {header}

      {isFreePlan && (
        <div
          className="flex flex-col justify-between gap-4 rounded-2xl p-4 sm:flex-row sm:items-center"
          style={{
            background: 'rgb(var(--pf-brand-light)/0.04)',
            border: '1px solid rgb(var(--pf-brand-light)/0.10)',
          }}
        >
          <div className="flex items-start gap-3">
            <AlertCircle className="h-5 w-5 text-brand-light shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-geyser">Limites do plano Free</p>
              <p className="text-xs text-slate mt-0.5">
                Você tem <strong className="text-geyser">{connectedCount} de {FREE_CHANNEL_LIMIT}</strong> canal conectado.
                Faça o upgrade para o plano Pro para conectar mais canais.
              </p>
            </div>
          </div>
          <Link href="/settings/billing" className="shrink-0">
            <Button size="sm" variant="default" className="text-xs font-semibold">
              Fazer upgrade
            </Button>
          </Link>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        {showWaha && (
          <ChannelCard
            provider="whatsapp_waha"
            connection={wahaConnection}
            onConnect={() => handleConnect('whatsapp_waha')}
            onDisconnect={handleDisconnect}
            isConnecting={isWahaModalOpen}
          />
        )}

        <ChannelCard
          provider="instagram"
          connection={instagramConnection}
          onConnect={() => handleConnect('instagram')}
          onDisconnect={handleDisconnect}
          comingSoon
        />

        <ChannelCard
          provider="whatsapp_cloud"
          connection={whatsappCloudConnection}
          onConnect={() => handleConnect('whatsapp_cloud')}
          onDisconnect={handleDisconnect}
          isConnecting={isWhatsAppCloudConnecting}
          comingSoon
        />
      </div>

      {whatsappCloudConnection?.status === 'connected' && (
        <div
          className="flex flex-col justify-between gap-4 rounded-2xl p-5 sm:flex-row sm:items-center"
          style={{
            background: 'rgb(var(--pf-line)/0.04)',
            border: '1px solid rgb(var(--pf-line)/0.10)',
          }}
        >
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-emerald-500/20 bg-emerald-500/10 text-emerald-400">
              <FileText className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm font-semibold text-geyser">Modelos aprovados do WhatsApp</p>
              <p className="mt-0.5 text-xs leading-5 text-slate">
                Crie e acompanhe modelos para iniciar conversas fora da janela de 24h.
              </p>
            </div>
          </div>
          <Button size="sm" variant="outline" render={<Link href="/settings/channels/templates" />}>
            Gerenciar modelos
          </Button>
        </div>
      )}

      {routing && <InboxRoutingCard options={routing} />}

      <WahaConnectModal
        open={isWahaModalOpen}
        onClose={() => setIsWahaModalOpen(false)}
        onConnected={(phone) => {
          toast.success(phone ? `WhatsApp ${phone} conectado.` : 'WhatsApp conectado com sucesso.', { id: 'channels-result' })
          router.refresh()
        }}
      />

      <div
        className="rounded-2xl p-6"
        style={{
          background: 'rgb(var(--pf-surface))',
          border: '1px solid rgb(var(--pf-line)/0.09)',
        }}
      >
        <h3 className="text-sm font-semibold text-geyser mb-2 flex items-center gap-1.5">
          <MessageSquare className="h-4 w-4 text-slate" /> Como funcionam os canais?
        </h3>
        <ul className="space-y-2 text-xs text-slate list-disc list-inside">
          <li>As mensagens dos seus contatos criam conversas automaticamente na caixa de entrada.</li>
          <li>O CRM liga o telefone ou o @ do Instagram a um lead já cadastrado; se não existir, cria o lead e o negócio no funil de &quot;Novas conversas&quot;.</li>
          <li>Membros veem as conversas dos próprios leads e negócios e as que ainda não têm dono; administradores veem todas.</li>
          <li>Desconectar um canal não apaga as conversas: o histórico continua na caixa de entrada.</li>
        </ul>
      </div>
    </div>
  )
}
