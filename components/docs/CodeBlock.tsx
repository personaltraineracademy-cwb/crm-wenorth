'use client'

import { useState } from 'react'
import { Copy, Check } from 'lucide-react'

interface Props {
  code: string
  language?: string
}

export function CodeBlock({ code, language = 'bash' }: Props) {
  const [copied, setCopied] = useState(false)

  function handleCopy() {
    navigator.clipboard.writeText(code).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    })
  }

  return (
    <div className="dark-hues group relative">
      <div className="flex items-center justify-between rounded-t-lg border border-border/20 bg-zinc-900 px-4 py-2">
        <span className="text-[11px] font-medium text-zinc-500">{language}</span>
        <button
          onClick={handleCopy}
          className="flex items-center gap-1 text-[11px] text-zinc-500 hover:text-zinc-300 transition-colors"
        >
          {copied ? (
            <><Check className="h-3.5 w-3.5 text-green-400" /><span className="text-green-400">Copiado</span></>
          ) : (
            <><Copy className="h-3.5 w-3.5" /><span>Copiar</span></>
          )}
        </button>
      </div>
      <pre className="overflow-x-auto rounded-b-lg border border-t-0 border-border/20 bg-zinc-950 p-4 text-sm text-zinc-200 font-mono leading-relaxed">
        <code>{code}</code>
      </pre>
    </div>
  )
}
