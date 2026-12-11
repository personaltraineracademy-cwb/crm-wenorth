'use client'

import { useEffect } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { AlertTriangle, RefreshCw } from 'lucide-react'
import { Button, buttonVariants } from '@/components/ui/button'

export default function DashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  const router = useRouter()
  useEffect(() => {
    console.error(error)
  }, [error])

  return (
    <div className="flex min-h-[400px] flex-col items-center justify-center gap-4 px-4 text-center">
      <div className="flex h-14 w-14 items-center justify-center rounded-full bg-destructive/10">
        <AlertTriangle className="h-7 w-7 text-destructive" aria-hidden />
      </div>
      <div className="max-w-md space-y-1">
        <h2 className="text-lg font-semibold text-foreground">Não foi possível carregar o dashboard</h2>
        <p className="text-sm text-muted-foreground">
          Os números não foram calculados agora. Tente de novo em instantes; se continuar, volte para o período padrão.
        </p>
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        <Button
          variant="outline"
          onClick={() => {
            // Erro veio do servidor: busca os dados de novo antes de redesenhar.
            router.refresh()
            reset()
          }}
          className="gap-2"
        >
          <RefreshCw className="h-4 w-4" aria-hidden />
          Tentar novamente
        </Button>
        <Link href="/dashboard" className={buttonVariants({ variant: 'ghost' })}>
          Voltar ao período padrão
        </Link>
      </div>
    </div>
  )
}
