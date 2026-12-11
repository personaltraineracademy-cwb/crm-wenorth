const METHOD_STYLES: Record<string, string> = {
  GET: 'bg-blue-500/15 text-blue-400 border-blue-500/30',
  POST: 'bg-green-500/15 text-green-400 border-green-500/30',
  PATCH: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
  PUT: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
  DELETE: 'bg-red-500/15 text-red-400 border-red-500/30',
}

interface Props {
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'
}

export function MethodBadge({ method }: Props) {
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-bold tracking-wide ${
        METHOD_STYLES[method] ?? 'bg-zinc-500/15 text-zinc-400 border-zinc-500/30'
      }`}
    >
      {method}
    </span>
  )
}
