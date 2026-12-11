import { cache } from 'react'
import { createServiceClient } from '@/lib/supabase/service'
import { getActiveWorkspaceId } from '@/lib/supabase/workspace'
import { createFormatters, DEFAULT_LOCALE, normalizeLocale, type Formatters, type WorkspaceLocale } from '@/lib/utils/locale'

/**
 * Fuso e moeda de um workspace pelo id. Serve em qualquer contexto de servidor
 * (inclusive cron, webhooks e API por token, onde não há usuário logado).
 * Quem chama já deve ter validado que pode agir neste workspace.
 */
export const getWorkspaceLocaleById = cache(async (workspaceId: string): Promise<WorkspaceLocale> => {
  if (!workspaceId) return DEFAULT_LOCALE

  const service = createServiceClient()
  const { data } = await service
    .from('workspaces')
    .select('timezone, currency')
    .eq('id', workspaceId)
    .maybeSingle()

  return normalizeLocale(data)
})

/** Fuso e moeda do workspace ativo do usuário logado. */
export async function getWorkspaceLocale(): Promise<WorkspaceLocale> {
  try {
    return await getWorkspaceLocaleById(await getActiveWorkspaceId())
  } catch {
    return DEFAULT_LOCALE
  }
}

/** Formatadores no fuso e na moeda do workspace ativo (para Server Components). */
export async function getServerFormatters(): Promise<Formatters> {
  return createFormatters(await getWorkspaceLocale())
}
