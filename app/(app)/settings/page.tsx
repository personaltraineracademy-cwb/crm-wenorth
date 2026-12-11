import { redirect } from 'next/navigation'

/** /settings não tem conteúdo próprio: abre o perfil. */
export default function SettingsIndexPage() {
  redirect('/settings/account')
}
