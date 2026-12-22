import { redirect } from 'next/navigation'
import { getSessionContext, NOT_AUTHENTICATED } from '@/lib/auth/guards'
import { settingsGetCustomFields } from '@/lib/actions/custom-fields'
import { CustomFieldsManager } from '@/components/settings/CustomFieldsManager'
import type { CustomFieldEntity } from '@/types/supabase'

export const metadata = { title: 'Campos Personalizados' }

const ENTITY_TYPES: CustomFieldEntity[] = ['contact', 'company', 'deal']

export default async function CustomFieldsSettingsPage() {
  const session = await getSessionContext()
  if ('error' in session) redirect(session.error === NOT_AUTHENTICATED ? '/login' : '/onboarding')

  const [contactFields, companyFields, dealFields] = await Promise.all(
    ENTITY_TYPES.map((e) => settingsGetCustomFields(e))
  )

  const isAdmin = session.isAdmin

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-[20px] font-semibold tracking-[-0.02em] text-[rgb(var(--pf-heading))]">
          Campos Personalizados
        </h1>
        <p className="mt-1 text-sm text-slate">
          Adicione campos extras a Contatos, Empresas e Negócios para capturar informações específicas do seu processo comercial.
        </p>
      </div>

      <CustomFieldsManager
        fieldsByEntity={{ contact: contactFields, company: companyFields, deal: dealFields }}
        isAdmin={isAdmin}
      />
    </div>
  )
}
