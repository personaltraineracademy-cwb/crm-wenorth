import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { DataExport } from '@/components/settings/DataExport'
import { DataImport } from '@/components/settings/DataImport'
import { getLeadQuota, type Quota } from '@/lib/limits'

export const metadata = { title: 'Importar / Exportar' }

export default async function DataSettingsPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const quota = await getLeadQuota().catch((): Quota | null => null)

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-[20px] font-semibold tracking-[-0.02em] text-[rgb(var(--pf-heading))]">
          Importar / Exportar
        </h1>
        <p className="mt-1 text-sm text-slate">
          Exporte seus leads para CSV ou importe leads a partir de uma planilha.
        </p>
      </div>

      <div className="flex flex-col gap-4">
        <DataExport />
        <DataImport quota={quota} />
      </div>
    </div>
  )
}
