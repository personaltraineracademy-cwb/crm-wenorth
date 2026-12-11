import { Resend } from 'resend'

let resendClient: Resend | null = null

function getResend(): Resend | null {
  const key = process.env.RESEND_API_KEY
  if (!key) return null
  if (!resendClient) resendClient = new Resend(key)
  return resendClient
}

interface SendInviteEmailParams {
  to: string
  workspaceName: string
  inviteUrl: string
  inviterName: string
}

export async function sendInviteEmail({
  to,
  workspaceName,
  inviteUrl,
  inviterName,
}: SendInviteEmailParams): Promise<{ error: string | null }> {
  const resend = getResend()
  if (!resend) return { error: 'RESEND_API_KEY não configurada' }

  // In dev (no verified domain), Resend only allows sending to the account owner's
  // email using onboarding@resend.dev as the sender. In production, set
  // RESEND_FROM_EMAIL to an address on your verified domain (e.g. noreply@yourdomain.com).
  const from = process.env.RESEND_FROM_EMAIL || 'onboarding@resend.dev'

  // O erro volta só para o log do servidor; a tela mostra uma mensagem própria.
  try {
    const { error } = await resend.emails.send({
      from,
      to,
      subject: `Você foi convidado para o workspace "${workspaceName}" no WeNorth CRM`,
      html: inviteEmailHtml({ workspaceName, inviteUrl, inviterName }),
    })
    return { error: error?.message ?? null }
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'falha desconhecida no envio' }
  }
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;')
}

function inviteEmailHtml({
  workspaceName,
  inviteUrl,
  inviterName,
}: {
  workspaceName: string
  inviteUrl: string
  inviterName: string
}): string {
  const safeName      = escapeHtml(inviterName)
  const safeWorkspace = escapeHtml(workspaceName)
  const safeUrl       = encodeURI(inviteUrl).startsWith('http') ? encodeURI(inviteUrl) : '#'
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Convite WeNorth CRM</title>
</head>
<body style="margin:0;padding:0;background-color:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background-color:#f4f4f5;padding:40px 0;">
    <tr>
      <td align="center">
        <table width="560" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,0.1);">

          <!-- Header -->
          <tr>
            <td style="background:#0e5a3c;padding:32px 40px;text-align:center;">
              <h1 style="margin:0;font-size:22px;font-weight:700;color:#ffffff;letter-spacing:-0.3px;">
                WeNorth CRM
              </h1>
              <p style="margin:6px 0 0;font-size:13px;color:rgba(255,255,255,0.75);">
                Gestão de clientes e vendas
              </p>
            </td>
          </tr>

          <!-- Body -->
          <tr>
            <td style="padding:40px;">
              <h2 style="margin:0 0 16px;font-size:20px;font-weight:600;color:#111827;">
                Você foi convidado!
              </h2>
              <p style="margin:0 0 24px;font-size:15px;line-height:1.6;color:#4b5563;">
                <strong style="color:#111827;">${safeName}</strong> convidou você para colaborar no
                workspace <strong style="color:#111827;">${safeWorkspace}</strong> no WeNorth CRM.
              </p>

              <!-- CTA Button -->
              <table cellpadding="0" cellspacing="0" style="margin:0 0 32px;">
                <tr>
                  <td style="border-radius:8px;background:#0e5a3c;">
                    <a href="${safeUrl}"
                       style="display:inline-block;padding:14px 28px;font-size:15px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:8px;">
                      Aceitar convite
                    </a>
                  </td>
                </tr>
              </table>

              <p style="margin:0 0 8px;font-size:13px;color:#6b7280;">
                Se o botão não funcionar, copie e cole o link abaixo no seu navegador:
              </p>
              <p style="margin:0;font-size:13px;color:#0e5a3c;word-break:break-all;">
                <a href="${safeUrl}" style="color:#0e5a3c;">${safeUrl}</a>
              </p>
            </td>
          </tr>

          <!-- Divider -->
          <tr>
            <td style="padding:0 40px;">
              <hr style="border:none;border-top:1px solid #e5e7eb;margin:0;" />
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="padding:24px 40px;text-align:center;">
              <p style="margin:0;font-size:12px;color:#9ca3af;line-height:1.6;">
                Este convite expira em 7 dias. Se você não esperava receber este e-mail, ignore-o.<br />
                © ${new Date().getFullYear()} WeNorth CRM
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
