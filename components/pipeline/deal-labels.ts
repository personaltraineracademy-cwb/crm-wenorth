/**
 * Rótulos únicos da área do funil. Antes cada tela tinha os seus
 * ("Vendido" no cartão, "Ganho" na folha, "Aberto"/"Em andamento"...).
 */

export const DEAL_STATUS_LABELS: Record<string, string> = {
  open: 'Em andamento',
  won: 'Ganho',
  lost: 'Perdido',
}

export const TEMPERATURE_OPTIONS: { value: string; label: string }[] = [
  { value: 'cold', label: 'Frio' },
  { value: 'warm', label: 'Morno' },
  { value: 'hot', label: 'Quente' },
]

export function temperatureLabel(value: string): string {
  return TEMPERATURE_OPTIONS.find((option) => option.value === value)?.label ?? value
}

/**
 * Link de perfil do Instagram a partir do que o usuário digitou
 * ("@perfil", "perfil" ou o link completo).
 */
export function instagramHref(value: string | null | undefined): string | null {
  const text = value?.trim()
  if (!text) return null
  if (/^https?:\/\//i.test(text)) return text
  if (/^(www\.)?instagram\.com\//i.test(text)) return `https://${text}`
  const user = text.replace(/^@/, '').replace(/\/+$/, '')
  if (!/^[A-Za-z0-9._]{1,30}$/.test(user)) return null
  return `https://instagram.com/${user}`
}
