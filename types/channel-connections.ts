import type { ChannelConnection } from './supabase'

export type ChannelConnectionSummary = Pick<
  ChannelConnection,
  | 'id'
  | 'provider'
  | 'status'
  | 'account_handle'
  | 'account_name'
  | 'account_avatar'
  | 'connected_at'
  | 'updated_at'
  | 'error_message'
>
