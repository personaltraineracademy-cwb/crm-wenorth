import Link from 'next/link'
import { MethodBadge } from '@/components/docs/MethodBadge'
import { API_ENDPOINTS, API_GROUPS, scopeLabel, type ApiEndpoint, type ApiField } from '@/lib/docs/api-spec'

export const metadata = { title: 'Referência da API' }

const STATUS_TEXT: Record<number, string> = {
  200: '200 OK',
  201: '201 Criado',
  204: '204 Sem conteúdo',
  402: '402 limite do plano',
  409: '409 conflito',
  413: '413 corpo grande demais',
  422: '422 referência ou regra recusada',
}

function FieldList({ title, fields }: { title: string; fields: ApiField[] }) {
  return (
    <div className="mt-3">
      <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground/80">{title}</p>
      <ul className="divide-y divide-border/20 rounded-lg border border-border/20">
        {fields.map((f) => (
          <li key={f.name} className="flex flex-col gap-0.5 px-3 py-2 sm:flex-row sm:gap-3">
            <div className="flex shrink-0 items-center gap-1.5 sm:w-48">
              <code className="break-all font-mono text-xs text-foreground">{f.name}</code>
              {f.required && <span className="text-[10px] font-medium text-destructive">obrigatório</span>}
            </div>
            <div className="min-w-0 text-xs text-muted-foreground">
              <span className="font-mono text-[11px] text-muted-foreground/80">{f.type}</span>
              {f.enum && <span className="break-words">{' · '}{f.enum.join(' | ')}</span>}
              {f.description && <span>{' · '}{f.description}</span>}
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}

function EndpointRow({ e }: { e: ApiEndpoint }) {
  const hasDetails = Boolean(e.query?.length || e.body?.length || e.notes || e.errors?.length || e.paginated)
  const statuses = [e.status, ...(e.errors ?? [])].map((s) => STATUS_TEXT[s] ?? String(s)).join(' · ')

  const head = (
    <div className="grid grid-cols-[4.25rem_minmax(0,1fr)] items-start gap-x-3 gap-y-1 px-4 py-3 sm:grid-cols-[4.25rem_minmax(0,18rem)_minmax(0,1fr)_auto]">
      <div className="pt-0.5"><MethodBadge method={e.method} /></div>
      <code className="break-all font-mono text-xs text-foreground sm:pt-0.5">{e.path}</code>
      <p className="col-start-2 text-xs text-muted-foreground sm:col-start-auto sm:pt-0.5">{e.summary}</p>
      <code className="col-start-2 w-fit rounded bg-brand-light/10 px-1.5 py-0.5 font-mono text-[10px] text-brand-light sm:col-start-auto">
        {scopeLabel(e)}
      </code>
    </div>
  )

  if (!hasDetails) return <li>{head}</li>

  return (
    <li>
      <details className="group">
        <summary className="cursor-pointer list-none hover:bg-muted/5 [&::-webkit-details-marker]:hidden">{head}</summary>
        <div className="border-t border-border/20 bg-muted/5 px-4 pb-4 pt-2">
          <p className="text-xs text-muted-foreground">
            <span className="font-medium text-foreground">Respostas:</span> {statuses}
            {e.paginated && ' · lista paginada (page, limit, total, has_more)'}
          </p>
          {e.notes && <p className="mt-2 text-xs text-muted-foreground">{e.notes}</p>}
          {e.query && e.query.length > 0 && <FieldList title="Parâmetros de consulta" fields={e.query} />}
          {e.body && e.body.length > 0 && <FieldList title="Corpo (JSON)" fields={e.body} />}
        </div>
      </details>
    </li>
  )
}

export default function ReferencePage() {
  return (
    <div className="max-w-4xl">
      <h1 className="mb-2 text-2xl font-bold text-foreground">Referência da API</h1>
      <p className="mb-2 text-sm text-muted-foreground">
        Todos os endpoints da API v1. Base: <code className="font-mono text-xs text-foreground">/api/v1</code>. Clique em um
        endpoint para ver parâmetros, corpo e respostas.
      </p>
      <p className="mb-8 text-sm text-muted-foreground">
        Erros seguem o formato da página{' '}
        <Link href="/developers/docs/errors" className="text-brand-light hover:underline">Erros</Link>. A especificação
        completa está em{' '}
        <a href="/api/openapi.json" className="text-brand-light hover:underline">/api/openapi.json</a> (OpenAPI 3.1).
      </p>

      <nav aria-label="Grupos" className="mb-8 flex flex-wrap gap-1.5">
        {API_GROUPS.map((g) => (
          <a key={g} href={`#${encodeURIComponent(g)}`} className="rounded-md border border-border/30 px-2 py-1 text-xs text-muted-foreground hover:text-foreground">
            {g}
          </a>
        ))}
      </nav>

      <div className="space-y-8">
        {API_GROUPS.map((group) => {
          const endpoints = API_ENDPOINTS.filter((e) => e.group === group)
          return (
            <section key={group} id={encodeURIComponent(group)} className="scroll-mt-20">
              <h2 className="mb-3 text-base font-semibold text-foreground">{group}</h2>
              <ul className="divide-y divide-border/20 overflow-hidden rounded-xl border border-border/30">
                {endpoints.map((e) => <EndpointRow key={`${e.method} ${e.path}`} e={e} />)}
              </ul>
            </section>
          )
        })}
      </div>
    </div>
  )
}
