import { z } from 'zod'

/**
 * Ficha da conta: formato do que `platform_account_detail` devolve. A função do
 * banco responde em JSON; aqui ele vira um tipo conferido. Se um dia os dois
 * lados discordarem, a tela mostra o aviso de erro em vez de números errados.
 */

const when = z.string().nullable()
const plan = z.enum(['free', 'pro'])
const count = z.coerce.number()

export const accountDetailSchema = z.object({
  account: z.object({
    id: z.string(),
    name: z.string(),
    slug: z.string(),
    created_at: z.string(),
    timezone: z.string(),
    currency: z.string(),
    plan,
    billing_plan: plan,
    stripe_customer_id: z.string().nullable(),
    stripe_subscription_id: z.string().nullable(),
  }),
  owner: z
    .object({
      id: z.string(),
      name: z.string().nullable(),
      email: z.string().nullable(),
      avatar_url: z.string().nullable(),
      registered_at: when,
      email_confirmed: z.boolean(),
      is_test: z.boolean(),
      other_accounts: z.array(z.object({ id: z.string(), name: z.string(), plan })),
    })
    .nullable(),
  grant: z
    .object({
      reason: z.string(),
      note: z.string().nullable(),
      expires_on: z.string().nullable(),
      granted_at: z.string(),
      granted_by: z.string().nullable(),
    })
    .nullable(),
  plan_events: z.array(
    z.object({
      id: count,
      kind: z.enum(['liberado', 'alterado', 'retirado', 'venceu', 'assinou', 'assinatura_encerrada']),
      plan_before: plan,
      plan_after: plan,
      expires_before: z.string().nullable(),
      expires_after: z.string().nullable(),
      reason: z.string().nullable(),
      note: z.string().nullable(),
      admin_email: z.string().nullable(),
      created_at: z.string(),
    })
  ),
  members: z.array(
    z.object({
      id: z.string(),
      name: z.string().nullable(),
      email: z.string().nullable(),
      avatar_url: z.string().nullable(),
      role: z.enum(['admin', 'member']),
      is_owner: z.boolean(),
      joined_at: z.string(),
      email_confirmed: z.boolean(),
      last_seen_at: when,
      /** false = participa de outras contas: a última vez dela pode ter sido em outra. */
      only_here: z.boolean(),
      leads: count,
      won_deals: count,
      messages_30d: count,
    })
  ),
  invites: z.array(
    z.object({
      email: z.string(),
      role: z.enum(['admin', 'member']),
      created_at: z.string(),
      expires_at: z.string(),
      expired: z.boolean(),
    })
  ),
  leads: z.object({ total: count, last30: count, prev30: count, first_at: when, last_at: when }),
  lead_origins: z.array(z.object({ origin: z.string().nullable(), total: count })),
  deals: z.object({
    open: count,
    open_value: count,
    won: count,
    won_value: count,
    lost: count,
    won_last30: count,
    won_value_last30: count,
    won_prev30: count,
    won_value_prev30: count,
    lost_last30: count,
    stale: count,
    first_at: when,
    first_won_at: when,
    last_change_at: when,
  }),
  first_move_at: when,
  pipelines: z.array(z.object({ name: z.string(), open: count, open_value: count, won: count })),
  messages: z.object({
    total: count,
    received_last30: count,
    sent_last30: count,
    prev30: count,
    failed_last7: count,
    first_received_at: when,
    first_sent_at: when,
    last_received_at: when,
    last_sent_at: when,
  }),
  conversations: z.object({ total: count, unread: count, last30: count }),
  tasks: z.object({ open: count, overdue: count, done_last30: count }),
  weeks: z.array(z.object({ start: z.string(), leads: count, messages: count, won: count, won_value: count })),
  channels: z.array(
    z.object({
      id: z.string(),
      provider: z.string(),
      status: z.enum(['connected', 'disconnected', 'error']),
      account_name: z.string().nullable(),
      account_handle: z.string().nullable(),
      connected_at: when,
      updated_at: when,
      error: z.string().nullable(),
      last_message_at: when,
    })
  ),
  forms: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      is_active: z.boolean(),
      created_at: z.string(),
      total: count,
      last30: count,
      failed_last7: count,
      blocked_last30: count,
      first_ok_at: when,
      last_at: when,
    })
  ),
  webhooks: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      is_active: z.boolean(),
      last_triggered_at: when,
      last_status_code: z.number().nullable(),
      failed_last7: count,
    })
  ),
  api_tokens: z.array(
    z.object({ id: z.string(), name: z.string(), created_at: z.string(), last_used_at: when, expires_at: when })
  ),
  meta_ads: z
    .object({
      status: z.string(),
      error: z.string().nullable(),
      last_sync_at: when,
      connected_at: when,
      accounts: count,
      spend_last30: z.array(z.object({ currency: z.string(), total: count })),
    })
    .nullable(),
  features: z.object({
    companies: count,
    activities: count,
    tags: count,
    custom_fields: count,
    playbooks: count,
    dashboards: count,
    goals: count,
  }),
  access: z.object({
    total: count,
    rows: z.array(
      z.object({
        id: z.string(),
        admin_email: z.string(),
        workspace_name: z.string(),
        entered_at: z.string(),
        expires_at: z.string(),
        ended_at: when,
        ended_reason: z.string().nullable(),
      })
    ),
  }),
})

export type AccountDetail = z.infer<typeof accountDetailSchema>
