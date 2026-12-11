'use client'

import { useEffect } from 'react'
import './globals.css'

/**
 * Última barreira de erro: aparece quando até o layout principal falha.
 * Substitui o layout inteiro, por isso traz <html> e <body> próprios e não
 * depende de nenhum componente do app.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  useEffect(() => {
    console.error(error)
  }, [error])

  return (
    <html lang="pt-BR" className="dark">
      <body className="bg-background text-foreground antialiased">
        <main className="flex min-h-screen w-full flex-col items-center justify-center gap-6 px-6 py-16 text-center">
          <div className="flex max-w-md flex-col items-center gap-3">
            <h1 className="text-[28px] font-bold leading-9 tracking-tight">Algo deu errado</h1>
            <p className="text-base leading-6 text-muted-foreground">
              Não foi possível carregar esta página. Tente de novo; se o problema continuar, volte ao início.
            </p>
            {error.digest ? (
              <p className="text-xs text-muted-foreground">Código do erro: {error.digest}</p>
            ) : null}
          </div>
          <div className="flex w-full max-w-sm flex-col gap-3 sm:w-auto sm:max-w-none sm:flex-row">
            <button
              type="button"
              onClick={reset}
              className="inline-flex h-10 w-full items-center justify-center rounded-lg bg-primary px-5 text-sm font-semibold text-white sm:w-auto"
            >
              Tentar de novo
            </button>
            <a
              href="/"
              className="inline-flex h-10 w-full items-center justify-center rounded-lg border border-border px-5 text-sm font-semibold text-foreground sm:w-auto"
            >
              Ir para o início
            </a>
          </div>
        </main>
      </body>
    </html>
  )
}
