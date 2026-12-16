import { NextRequest, NextResponse } from 'next/server'
import { requireAdmin } from '@/lib/auth/guards'
import { createServiceClient } from '@/lib/supabase/service'
import { CHANNEL_LIMIT_MESSAGE, canConnectChannel } from '@/lib/channels/limits'
import { getZApiStatus } from '@/lib/zapi/client'

export const dynamic = 'force-dynamic'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function GET(_req: NextRequest, { params }: { params: { connectionId: string } }) {
  const guard = await requireAdmin('Apenas administradores podem consultar canais.')
  if (!guard.ok) return NextResponse.json({ error: guard.error }, { status: 403 })
  const { workspaceId } = guard.ctx
  // Canal só é gravado pelo servidor (o banco não aceita escrita do usuário).
  const supabase = createServiceClient()

  if (!UUID.test(params.connectionId)) return NextResponse.json({ error: 'Conexão não encontrada.' }, { status: 404 })

  const { data: connection } = await supabase
    .from('channel_connections')
    .select('id, status, external_config')
    .eq('id', params.connectionId)
    .eq('workspace_id', workspaceId)
    .eq('provider', 'whatsapp_zapi')
    .maybeSingle()
  if (!connection) return NextResponse.json({ error: 'Conexão não encontrada.' }, { status: 404 })

  const config = connection.external_config
  const record = config && typeof config === 'object' && !Array.isArray(config) ? config : {}
  const instanceId = typeof record.instanceId === 'string' ? record.instanceId : null
  const token = typeof record.token === 'string' ? record.token : null
  if (!instanceId || !token) return NextResponse.json({ error: 'A conexão está incompleta. Comece de novo.' }, { status: 400 })

  const { connected, phone, error } = await getZApiStatus(instanceId, token)
  if (error) return NextResponse.json({ error }, { status: 502 })

  if (connected && connection.status !== 'connected') {
    // Plano Free: outro canal pode ter sido conectado enquanto o QR Code esperava.
    if (!(await canConnectChannel(workspaceId, { ignoreConnectionId: connection.id }))) {
      return NextResponse.json({ error: CHANNEL_LIMIT_MESSAGE }, { status: 403 })
    }
    const { error: saveError } = await supabase
      .from('channel_connections')
      .update({
        status: 'connected',
        account_handle: phone ?? null,
        account_name: 'WhatsApp',
        error_message: null,
      })
      .eq('id', connection.id)
      .eq('workspace_id', workspaceId)
    if (saveError?.code === '23505') {
      return NextResponse.json({ error: 'Este WhatsApp já está conectado em outro workspace. Desconecte-o lá antes de conectar aqui.' }, { status: 409 })
    }
    if (saveError) return NextResponse.json({ error: 'Não foi possível salvar a conexão. Tente de novo.' }, { status: 500 })
  }

  return NextResponse.json({ connected })
}
