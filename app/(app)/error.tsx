'use client'

import { useEffect, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { AlertTriangle, Home, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  const router = useRouter()
  const [retrying, startRetry] = useTransition()

  // Erro vindo do servidor: reset() sozinho só redesenha o que já veio com erro.
  // Pede a tela de novo ao servidor e então reconstrói.
  function retry() {
    startRetry(() => {
      router.refresh()
      reset()
    })
  }

  useEffect(() => {
    // Detalhes técnicos só no console (para suporte), nunca na tela.
    console.error(error)
  }, [error])

  return (
    <div
      role="alert"
      className="flex h-full min-h-[400px] flex-col items-center justify-center gap-5 px-4 text-center"
    >
      <div className="flex h-14 w-14 items-center justify-center rounded-full bg-destructive/10">
        <AlertTriangle className="h-7 w-7 text-destructive" aria-hidden />
      </div>
      <div className="max-w-sm space-y-1.5">
        <h2 className="text-lg font-semibold text-foreground">Não foi possível abrir esta tela</h2>
        <p className="text-sm text-muted-foreground">
          Algo deu errado do nosso lado. Tente de novo; se continuar, volte ao início e abra a tela outra vez.
          Se a sua sessão tiver expirado, entre novamente.
        </p>
        {error.digest && (
          <p className="pt-1 text-xs text-muted-foreground">Código para o suporte: {error.digest}</p>
        )}
      </div>
      <div className="flex w-full max-w-xs flex-col gap-2 sm:w-auto sm:max-w-none sm:flex-row">
        <Button onClick={retry} disabled={retrying} className="gap-2">
          <RefreshCw className={retrying ? 'h-4 w-4 animate-spin' : 'h-4 w-4'} />
          Tentar de novo
        </Button>
        <Button variant="outline" className="gap-2" nativeButton={false} render={<Link href="/dashboard" />}>
          <Home className="h-4 w-4" />
          Ir para o início
        </Button>
      </div>
    </div>
  )
}
