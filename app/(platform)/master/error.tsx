'use client'

import { useEffect } from 'react'
import { LoadError } from '@/components/platform/LoadError'

export default function MasterError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    // Detalhes técnicos só no console (para suporte), nunca na tela.
    console.error(error)
  }, [error])

  return <LoadError message="Não foi possível abrir o painel mestre." onRetry={reset} />
}
