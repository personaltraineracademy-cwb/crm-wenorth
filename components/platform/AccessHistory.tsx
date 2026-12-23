import Link from 'next/link'
import { Badge } from '@/components/ui/badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { EmptyState, PANEL_DIVIDER } from '@/components/dashboard/dashboard-ui'
import { createFormatters } from '@/lib/utils/locale'
import { accessOutcome, durationText, type AccessTimes } from './accounts-view'

export interface AccessRow extends AccessTimes {
  id: string
  admin_email: string
  /** null = a conta foi apagada depois. */
  workspace_id: string | null
  workspace_name: string
}

const format = createFormatters()

export function AccessHistory({ rows, nowMs }: { rows: AccessRow[]; nowMs: number }) {
  if (rows.length === 0) return <EmptyState>Ninguém entrou em uma conta ainda.</EmptyState>

  const entries = rows.map((row) => {
    const outcome = accessOutcome(row, nowMs)
    return {
      ...row,
      enteredText: format.dateTime(row.entered_at),
      leftText: outcome.endedAt ? format.dateTime(outcome.endedAt) : null,
      status: <Badge variant={outcome.status === 'open' ? 'warning' : 'secondary'}>{outcome.label}</Badge>,
      duration: durationText(outcome.durationMs),
    }
  })

  return (
    <>
      <div className="hidden lg:block">
        <Table aria-label="Últimos acessos">
          <TableHeader>
            <TableRow>
              <TableHead>Conta</TableHead>
              <TableHead>Quem entrou</TableHead>
              <TableHead>Entrou em</TableHead>
              <TableHead>Saiu em</TableHead>
              <TableHead className="text-right">Duração</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {entries.map((entry) => (
              <TableRow key={entry.id}>
                <TableCell className="max-w-[260px] truncate font-medium text-heading" title={entry.workspace_name}>
                  <AccountName entry={entry} />
                </TableCell>
                <TableCell className="max-w-[260px] truncate" title={entry.admin_email}>
                  {entry.admin_email}
                </TableCell>
                <TableCell className="whitespace-nowrap tabular-nums">{entry.enteredText}</TableCell>
                <TableCell>
                  <span className="flex flex-wrap items-center gap-2 tabular-nums">
                    {entry.leftText && <span className="whitespace-nowrap">{entry.leftText}</span>}
                    {entry.status}
                  </span>
                </TableCell>
                <TableCell className="whitespace-nowrap text-right tabular-nums">{entry.duration}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <ul className="lg:hidden">
        {entries.map((entry) => (
          <li key={entry.id} className="space-y-1.5 px-5 py-3.5" style={{ borderBottom: PANEL_DIVIDER }}>
            <div className="flex items-start justify-between gap-3">
              <p className="min-w-0 break-words text-sm font-semibold text-heading"><AccountName entry={entry} /></p>
              {entry.status}
            </div>
            <p className="break-all text-xs text-slate">{entry.admin_email}</p>
            <dl className="grid grid-cols-3 gap-2 text-xs tabular-nums">
              <div>
                <dt className="text-slate">Entrou em</dt>
                <dd className="text-geyser">{entry.enteredText}</dd>
              </div>
              <div>
                <dt className="text-slate">Saiu em</dt>
                <dd className="text-geyser">{entry.leftText ?? '—'}</dd>
              </div>
              <div>
                <dt className="text-slate">Duração</dt>
                <dd className="text-geyser">{entry.duration}</dd>
              </div>
            </dl>
          </li>
        ))}
      </ul>
    </>
  )
}

function AccountName({ entry }: { entry: AccessRow }) {
  if (!entry.workspace_id) return <>{entry.workspace_name}</>
  return (
    <Link href={`/master/contas/${entry.workspace_id}`} prefetch={false} className="underline decoration-slate/40 underline-offset-4 hover:text-brand-light">
      {entry.workspace_name}
    </Link>
  )
}
