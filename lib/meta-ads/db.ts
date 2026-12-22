import { createClient, type SupabaseClient } from '@supabase/supabase-js'

/**
 * Tabelas do Meta Ads (migração 20261209000020_meta_ads.sql).
 *
 * Quem entra pelo app só LÊ estas tabelas (o token nem isso). Toda escrita, e a
 * leitura do painel, passa por este cliente de serviço no servidor, sempre com
 * o workspace vindo da sessão validada (requireMember/requireAdmin).
 */

type Table<Row, Insert> = {
  Row: Row
  Insert: Insert
  Update: Partial<Insert>
  Relationships: []
}

export type MetaConnectionRow = {
  id: string
  workspace_id: string
  meta_user_id: string
  meta_user_name: string | null
  token_hint: string | null
  status: 'connected' | 'error'
  last_error: string | null
  last_sync_at: string | null
  last_sync_started_at: string | null
  connected_by: string | null
  created_at: string
  updated_at: string
}

export type MetaAccountRow = {
  workspace_id: string
  account_id: string
  name: string
  currency: string | null
  timezone_name: string | null
  account_status: number | null
  selected: boolean
  updated_at: string
}

export type MetaInsightDailyRow = {
  workspace_id: string
  account_id: string
  campaign_id: string
  campaign_name: string
  objective: string | null
  day: string
  spend: number
  impressions: number
  reach: number
  clicks: number
  link_clicks: number
  leads: number
  conversations: number
  purchases: number
  purchase_value: number
  updated_at: string
}

export type MetaCampaignRow = {
  workspace_id: string
  account_id: string
  campaign_id: string
  name: string
  objective: string | null
  effective_status: string | null
  daily_budget: number | null
  lifetime_budget: number | null
  updated_at: string
}

type Optional<T, K extends keyof T> = Omit<T, K> & Partial<Pick<T, K>>

export type MetaDatabase = {
  __InternalSupabase: { PostgrestVersion: '14.5' }
  public: {
    Tables: {
      meta_ads_connections: Table<
        MetaConnectionRow,
        Optional<MetaConnectionRow, 'id' | 'meta_user_name' | 'token_hint' | 'status' | 'last_error' | 'last_sync_at' | 'last_sync_started_at' | 'connected_by' | 'created_at' | 'updated_at'>
      >
      meta_ads_secrets: Table<
        { connection_id: string; token_ciphertext: string; updated_at: string },
        { connection_id: string; token_ciphertext: string; updated_at?: string }
      >
      meta_ads_accounts: Table<MetaAccountRow, Optional<MetaAccountRow, 'currency' | 'timezone_name' | 'account_status' | 'selected' | 'updated_at'>>
      meta_ads_insights_daily: Table<
        MetaInsightDailyRow,
        Optional<MetaInsightDailyRow, 'objective' | 'spend' | 'impressions' | 'reach' | 'clicks' | 'link_clicks' | 'leads' | 'conversations' | 'purchases' | 'purchase_value' | 'updated_at'>
      >
      meta_ads_campaigns: Table<MetaCampaignRow, Optional<MetaCampaignRow, 'objective' | 'effective_status' | 'daily_budget' | 'lifetime_budget' | 'updated_at'>>
    }
    Views: Record<never, never>
    Functions: Record<never, never>
    Enums: Record<never, never>
    CompositeTypes: Record<never, never>
  }
}

export type MetaDb = SupabaseClient<MetaDatabase>

export function createMetaServiceClient(): MetaDb {
  return createClient<MetaDatabase>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    // Mesma razão do createServiceClient: o relógio de renovação prenderia o cliente na memória.
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      // Mesma razão do createServiceClient: o Next 14 guardaria as leituras em cache.
      fetch: (input: RequestInfo | URL, init?: RequestInit) => fetch(input, { ...init, cache: 'no-store' }),
    },
  })
}
