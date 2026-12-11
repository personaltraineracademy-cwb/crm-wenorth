import Link from 'next/link'
import { UserX } from 'lucide-react'
import { buttonVariants } from '@/components/ui/button'

export default function LeadNotFound() {
  return (
    <div className="flex flex-col items-center justify-center gap-4 rounded-2xl border border-dashed border-border px-6 py-16 text-center">
      <UserX className="h-8 w-8 text-muted-foreground" />
      <div>
        <h1 className="text-lg font-semibold text-foreground">Lead não encontrado</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Ele pode ter sido excluído, o endereço está errado ou você não tem acesso a este lead.
        </p>
      </div>
      <Link href="/leads" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
        Voltar para Leads
      </Link>
    </div>
  )
}
