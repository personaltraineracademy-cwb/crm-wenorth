'use client'

import { createContext, useContext, useMemo } from 'react'
import { createFormatters, DEFAULT_LOCALE, normalizeLocale, type Formatters, type WorkspaceLocale } from '@/lib/utils/locale'

const WorkspaceLocaleContext = createContext<WorkspaceLocale>(DEFAULT_LOCALE)

interface WorkspaceLocaleProviderProps {
  locale: { timezone?: string | null; currency?: string | null } | null | undefined
  children: React.ReactNode
}

/** Entrega o fuso e a moeda do workspace ativo para toda a área logada. */
export function WorkspaceLocaleProvider({ locale, children }: WorkspaceLocaleProviderProps) {
  const timezone = locale?.timezone
  const currency = locale?.currency
  const value = useMemo(() => normalizeLocale({ timezone, currency }), [timezone, currency])

  return <WorkspaceLocaleContext.Provider value={value}>{children}</WorkspaceLocaleContext.Provider>
}

/** Fuso e moeda do workspace ativo. Fora da área logada devolve o padrão do Brasil. */
export function useWorkspaceLocale(): WorkspaceLocale {
  return useContext(WorkspaceLocaleContext)
}

/**
 * Formatadores de data, hora e dinheiro no fuso e na moeda do workspace.
 * Uso: const fmt = useFormatters(); fmt.currencyValue(deal.value); fmt.date(deal.due_date)
 */
export function useFormatters(): Formatters {
  const { timezone, currency } = useContext(WorkspaceLocaleContext)
  return useMemo(() => createFormatters({ timezone, currency }), [timezone, currency])
}
