import { randomBytes } from 'crypto'
import { NextResponse } from 'next/server'
import { requireAdmin } from '@/lib/auth/guards'
import { createServiceClient } from '@/lib/supabase/service'
import { CHANNEL_LIMIT_MESSAGE, canConnectChannel } from '@/lib/channels/limits'
import { createZApiInstance, getZApiQRCode, setupZApiWebhooks } from '@/lib/zapi/client'

export const dynamic = 'force-dynamic'

export async function POST() {
  const guard = await requireAdmin('Apenas administradores podem conectar canais.')
  if (!guard.ok) return NextResponse.json({ error: guard.error }, { status: 403 })
  const { workspaceId, defaultOwnerId } = guard.ctx
  // Canal só é gravado pelo servidor (o banco não aceita escrita do usuário).
  const supabase = createServiceClient()

  if (!(await canConnectChannel(workspaceId, { ignoreProvider: 'whatsapp_zapi' }))) {
    return NextResponse.json({ error: CHANNEL_LIMIT_MESSAGE }, { status: 403 })
  }

  // Primeiro a instância: se não existir integração, nada é gravado.
  const { data: instanceData, error: instanceError } = await createZApiInstance(workspaceId)
  if (instanceError || !instanceData) {
    return NextResponse.json({ error: instanceError ?? 'Não foi possível criar a conexão.' }, { status: 503 })
  }

  let { data: connection } = await supabase
    .from('channel_connections')
    .select('id')
    .eq('workspace_id', workspaceId)
    .eq('provider', 'whatsapp_zapi')
    .eq('status', 'disconnected')
    .limit(1)
    .maybeSingle()

  if (!connection) {
    const { data: created } = await supabase
      .from('channel_connections')
      .insert({ workspace_id: workspaceId, provider: 'whatsapp_zapi', status: 'disconnected', connected_by: defaultOwnerId })
      .select('id')
      .single()
    if (!created) return NextResponse.json({ error: 'Não foi possível criar a conexão.' }, { status: 500 })
    connection = created
  }

  // Segredo próprio desta conexão: o webhook só aceita chamadas que o tragam.
  const webhookSecret = randomBytes(32).toString('base64url')
  const { error: updateError } = await supabase
    .from('channel_connections')
    .update({
      external_config: { instanceId: instanceData.instanceId, token: instanceData.token, webhookSecret },
    })
    .eq('id', connection.id)
    .eq('workspace_id', workspaceId)
  if (updateError) return NextResponse.json({ error: 'Não foi possível salvar a conexão.' }, { status: 500 })

  const webhook = await setupZApiWebhooks(instanceData.instanceId, instanceData.token, connection.id, webhookSecret)
  if (!webhook.success) {
    return NextResponse.json({ error: webhook.error ?? 'Não foi possível configurar o recebimento.' }, { status: 502 })
  }

  const { qrCodeUrl, error: qrError } = await getZApiQRCode(instanceData.instanceId, instanceData.token)
  if (qrError || !qrCodeUrl) {
    return NextResponse.json({ error: qrError ?? 'Não foi possível obter o QR Code.' }, { status: 502 })
  }

  return NextResponse.json({ connectionId: connection.id, qrCodeUrl })
}
