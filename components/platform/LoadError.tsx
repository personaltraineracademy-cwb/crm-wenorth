'use client'

import { useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { AlertTriangle, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'

/** Falha ao carregar, com "Tentar de novo" (pede a tela de novo ao servidor). */
export function LoadError({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const router = useRouter()
  const [retrying, startRetry] = useTransition()

  function retry() {
    startRetry(() => {
      router.refresh()
      onRetry?.()
    })
  }

  return (
    <div role="alert" className="flex flex-col items-center gap-3 px-5 py-10 text-center">
      <AlertTriangle className="h-7 w-7 text-danger" aria-hidden />
      <p className="max-w-sm text-sm text-geyser">{message}</p>
      <Button type="button" variant="secondary" size="sm" onClick={retry} loading={retrying}>
        {!retrying && <RefreshCw aria-hidden />}
        Tentar de novo
      </Button>
    </div>
  )
}
