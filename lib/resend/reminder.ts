import { Resend } from 'resend'
import { createFormatters, DEFAULT_TIMEZONE, isValidTimezone, UI_LANGUAGE } from '@/lib/utils/locale'

// Criado na primeira chamada: sem a chave, o cron responde com erro em vez de
// quebrar ao carregar o módulo.
let resendClient: Resend | null = null
function getResend(): Resend | null {
  if (resendClient) return resendClient
  const key = process.env.RESEND_API_KEY
  if (!key) return null
  resendClient = new Resend(key)
  return resendClient
}

interface SendReminderEmailParams {
  to: string
  activityTitle: string
  activityType: string
  dealTitle: string
  leadName: string | null
  scheduledAt: string
  appUrl: string
  dealId: string
  /** Funil do negócio: o link abre o quadro certo. */
  pipelineId?: string | null
  /** Fuso do workspace (padrão: America/Sao_Paulo). */
  timezone?: string | null
  /** Moeda do workspace, para mostrar o valor do negócio. */
  currency?: string | null
  dealValue?: number | null
}

const ACTIVITY_TYPE_LABELS: Record<string, string> = {
  call: 'Ligação',
  email: 'E-mail',
  whatsapp: 'WhatsApp',
  instagram: 'Instagram',
  meeting: 'Reunião',
  task: 'Tarefa',
  social: 'Social',
  proposal: 'Proposta',
  closure: 'Encerramento',
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;')
}

export async function sendReminderEmail(params: SendReminderEmailParams): Promise<{ error: string | null }> {
  const from = process.env.RESEND_FROM_EMAIL || 'onboarding@resend.dev'
  const devRecipient = process.env.RESEND_DEV_RECIPIENT

  // In non-production environments, redirect all emails to the dev recipient so real
  // user addresses are never hit. Falls back to the params.to only in production.
  const isDev = process.env.NODE_ENV !== 'production'
  const to = isDev && devRecipient ? devRecipient : params.to

  const resend = getResend()
  if (!resend) return { error: 'RESEND_API_KEY não configurada' }

  const { error } = await resend.emails.send({
    from,
    to,
    subject: `Lembrete: ${params.activityTitle} — ${params.dealTitle}`,
    html: reminderEmailHtml(params),
  })

  return { error: error?.message ?? null }
}

function formatScheduledAt(iso: string, timezone?: string | null): string {
  const timeZone = timezone && isValidTimezone(timezone) ? timezone : DEFAULT_TIMEZONE
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  return new Intl.DateTimeFormat(UI_LANGUAGE, {
    weekday: 'long',
    day: '2-digit',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit',
    timeZone,
  }).format(date)
}

function reminderEmailHtml(params: SendReminderEmailParams): string {
  const title = escapeHtml(params.activityTitle)
  const deal = escapeHtml(params.dealTitle)
  const lead = params.leadName ? escapeHtml(params.leadName) : null
  const typeLabel = ACTIVITY_TYPE_LABELS[params.activityType] ?? params.activityType
  const scheduled = escapeHtml(formatScheduledAt(params.scheduledAt, params.timezone))
  const value =
    params.dealValue !== null && params.dealValue !== undefined
      ? escapeHtml(createFormatters({ timezone: params.timezone, currency: params.currency }).currencyValue(params.dealValue))
      : null
  const query = new URLSearchParams()
  if (params.pipelineId) query.set('id', params.pipelineId)
  query.set('deal', params.dealId)
  const pipelineUrl = escapeHtml(`${params.appUrl}/pipeline?${query.toString()}`)

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Lembrete WeNorth CRM</title>
</head>
<body style="margin:0;padding:0;background-color:#050606;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background-color:#050606;padding:40px 16px;">
    <tr>
      <td align="center">
        <table width="560" cellpadding="0" cellspacing="0" style="background:#090a0a;border-radius:16px;overflow:hidden;border:1px solid rgba(214,219,217,0.10);">

          <!-- Header -->
          <tr>
            <td style="padding:28px 36px 24px;border-bottom:1px solid rgba(214,219,217,0.08);">
              <p style="margin:0 0 4px;font-size:11px;font-weight:600;letter-spacing:0.12em;text-transform:uppercase;color:rgba(214,219,217,0.40);">
                WeNorth CRM
              </p>
              <h1 style="margin:0;font-size:18px;font-weight:700;color:#f4f6f5;letter-spacing:-0.02em;">
                Lembrete de atividade
              </h1>
            </td>
          </tr>

          <!-- Activity card -->
          <tr>
            <td style="padding:28px 36px;">
              <table width="100%" cellpadding="0" cellspacing="0" style="background:#0f1110;border-radius:12px;border:1px solid rgba(214,219,217,0.08);overflow:hidden;">
                <tr>
                  <td style="padding:20px 24px;">
                    <p style="margin:0 0 6px;font-size:11px;font-weight:600;letter-spacing:0.10em;text-transform:uppercase;color:#4cc397;">
                      ${escapeHtml(typeLabel)}
                    </p>
                    <h2 style="margin:0 0 16px;font-size:17px;font-weight:700;color:#f4f6f5;">
                      ${title}
                    </h2>
                    <table cellpadding="0" cellspacing="0">
                      <tr>
                        <td style="padding:4px 0;">
                          <span style="font-size:12px;color:rgba(214,219,217,0.50);">Negócio:&nbsp;</span>
                          <span style="font-size:12px;font-weight:600;color:#d6dbd9;">${deal}</span>
                        </td>
                      </tr>
                      ${value ? `<tr>
                        <td style="padding:4px 0;">
                          <span style="font-size:12px;color:rgba(214,219,217,0.50);">Valor:&nbsp;</span>
                          <span style="font-size:12px;font-weight:600;color:#d6dbd9;">${value}</span>
                        </td>
                      </tr>` : ''}
                      ${lead ? `<tr>
                        <td style="padding:4px 0;">
                          <span style="font-size:12px;color:rgba(214,219,217,0.50);">Lead:&nbsp;</span>
                          <span style="font-size:12px;font-weight:600;color:#d6dbd9;">${lead}</span>
                        </td>
                      </tr>` : ''}
                      <tr>
                        <td style="padding:4px 0;">
                          <span style="font-size:12px;color:rgba(214,219,217,0.50);">Agendado para:&nbsp;</span>
                          <span style="font-size:12px;font-weight:600;color:#4cc397;">${scheduled}</span>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>

              <!-- CTA -->
              <table cellpadding="0" cellspacing="0" style="margin:24px 0 0;">
                <tr>
                  <td style="border-radius:10px;background:#0e5a3c;">
                    <a href="${pipelineUrl}"
                       style="display:inline-block;padding:12px 28px;font-size:14px;font-weight:700;color:#050606;text-decoration:none;border-radius:10px;">
                      Abrir no WeNorth CRM
                    </a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="padding:20px 36px;border-top:1px solid rgba(214,219,217,0.08);text-align:center;">
              <p style="margin:0;font-size:11px;color:rgba(214,219,217,0.30);line-height:1.6;">
                Você está recebendo este lembrete porque tem uma atividade agendada no WeNorth CRM.<br />
                Para desativar, acesse <a href="${escapeHtml(params.appUrl)}/settings/notifications" style="color:rgba(214,219,217,0.50);">Preferências de notificação</a>.
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`
}
