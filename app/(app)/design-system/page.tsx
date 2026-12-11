import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { ComponentLab } from '@/components/design-system/ComponentLab'
import { NexoDesignSystemShowcase } from '@/components/design-system/NexoDesignSystemShowcase'

export const metadata: Metadata = {
  title: 'Design system (interno)',
  robots: { index: false, follow: false },
}

/**
 * Vitrine interna de componentes, com marca e números de exemplo.
 * Só existe em desenvolvimento: em produção a rota responde "não encontrada".
 */
export default function DesignSystemPage() {
  if (process.env.NODE_ENV === 'production') notFound()

  return (
    <main className="mx-auto w-full max-w-[1440px]">
      <NexoDesignSystemShowcase />
      <ComponentLab />
    </main>
  )
}
