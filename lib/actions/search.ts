'use server'

import { requireMember } from '@/lib/auth/guards'
import { normalizeSearchTerm } from '@/components/leads/lead-rules'
import { SEARCH_COLUMN, literalSearchPattern, searchPattern } from '@/lib/utils/search'

export interface SearchResultLead {
  id: string
  name: string
  email: string | null
  company: string | null
}

export interface SearchResultDeal {
  id: string
  title: string
  value: number | null
  pipeline_id: string
  status: string
}

export interface SearchResultCompany {
  id: string
  name: string
}

export interface GlobalSearchResult {
  leads: SearchResultLead[]
  deals: SearchResultDeal[]
  companies: SearchResultCompany[]
  /** Mensagem para a tela quando alguma parte da busca falhou. */
  error?: string
}

const EMPTY: GlobalSearchResult = { leads: [], deals: [], companies: [] }

/**
 * Busca global do header (Ctrl+K): leads, negócios e empresas.
 * Usa a sessão do usuário: o RLS mostra ao Membro só os próprios leads e
 * negócios. O texto é buscado literalmente (% _ e vírgula não são curinga).
 */
export async function globalSearch(query: string): Promise<GlobalSearchResult> {
  const safe = normalizeSearchTerm(query)
  if (safe.length < 2) return EMPTY

  const guard = await requireMember()
  if (!guard.ok) return { ...EMPTY, error: guard.error }
  const { supabase, workspaceId } = guard.ctx
  // Compara com search_text (campo calculado no banco, sem acento).
  // Leads guardam o telefone também só com dígitos; negócios e empresas, não.
  const pattern = searchPattern(safe)
  const literal = literalSearchPattern(safe)

  const [leadsRes, dealsRes, companiesRes] = await Promise.all([
    supabase
      .from('leads')
      .select('id, name, email, company')
      .eq('workspace_id', workspaceId)
      .ilike(SEARCH_COLUMN, pattern)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(5),
    supabase
      .from('deals')
      .select('id, title, value, pipeline_id, status')
      .eq('workspace_id', workspaceId)
      .ilike(SEARCH_COLUMN, literal)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(5),
    supabase
      .from('companies')
      .select('id, name')
      .eq('workspace_id', workspaceId)
      .ilike(SEARCH_COLUMN, literal)
      .order('name', { ascending: true })
      .order('id')
      .limit(5),
  ])

  const failed = [leadsRes.error, dealsRes.error, companiesRes.error].some(Boolean)
  return {
    leads: leadsRes.data ?? [],
    deals: dealsRes.data ?? [],
    companies: companiesRes.data ?? [],
    ...(failed ? { error: 'Parte da busca falhou. Tente de novo.' } : {}),
  }
}
