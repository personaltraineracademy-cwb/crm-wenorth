import { NextResponse } from 'next/server'
import { isAuthorizedCronRequest } from '@/lib/cron/auth'
import { createMetaServiceClient } from '@/lib/meta-ads/db'
import { syncMetaWorkspace } from '@/lib/meta-ads/sync'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 60

/**
 * Rodada de hora em hora (pg_cron). Relê os últimos 3 dias; na rodada das 6h
 * (UTC) relê 28 dias, que é até onde a Meta ainda ajusta os números.
 */
export async function GET(request: Request) {
  if (!isAuthorizedCronRequest(request)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }
  const db = createMetaServiceClient()
  const days = new Date().getUTCHours() === 6 ? 28 : 3
  const deadline = Date.now() + 50_000

  const { data: connections, error } = await db
    .from('meta_ads_connections')
    .select('workspace_id')
    .order('last_sync_at', { ascending: true, nullsFirst: true })
  if (error) return NextResponse.json({ error: 'read_failed' }, { status: 500 })

  const summary = { workspaces: 0, ok: 0, failed: 0, skipped: 0 }
  for (const conn of connections ?? []) {
    if (Date.now() > deadline) {
      summary.skipped++
      continue
    }
    summary.workspaces++
    const result = await syncMetaWorkspace(db, conn.workspace_id, days)
    if (result.ok) summary.ok++
    else summary.failed++
  }
  return NextResponse.json(summary)
}
