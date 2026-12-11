export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextRequest, NextResponse } from 'next/server'
import { NOT_AUTHENTICATED, requireMember } from '@/lib/auth/guards'

const NO_STORE = { 'Cache-Control': 'no-store' }

/** Notificações do sino. ?limit= opcional (1 a 100; padrão 30). Sem sessão: 401 em JSON. */
export async function GET(request: NextRequest) {
  const guard = await requireMember()
  if (!guard.ok) {
    return NextResponse.json(
      { data: [], unreadCount: 0, error: guard.error },
      { status: guard.error === NOT_AUTHENTICATED ? 401 : 403, headers: NO_STORE }
    )
  }
  const { supabase, workspaceId, userId } = guard.ctx

  const requested = Number(request.nextUrl.searchParams.get('limit'))
  const limit = Number.isInteger(requested) && requested > 0 ? Math.min(requested, 100) : 30

  const [listRes, countRes] = await Promise.all([
    supabase
      .from('notifications')
      .select('id, event_type, title, body, related_deal_id, related_lead_id, related_activity_id, read_at, created_at')
      .eq('workspace_id', workspaceId)
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(limit),
    supabase
      .from('notifications')
      .select('id', { count: 'exact', head: true })
      .eq('workspace_id', workspaceId)
      .eq('user_id', userId)
      .is('read_at', null),
  ])

  if (listRes.error || countRes.error) {
    return NextResponse.json({ error: 'Não foi possível carregar as notificações.' }, { status: 500, headers: NO_STORE })
  }

  return NextResponse.json({ data: listRes.data ?? [], unreadCount: countRes.count ?? 0 }, { headers: NO_STORE })
}
