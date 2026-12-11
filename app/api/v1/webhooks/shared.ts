import { z } from 'zod'
import { ALL_WEBHOOK_EVENTS } from '@/lib/webhooks/events'
import { requiredName } from '@/lib/api/schemas'

export const WEBHOOK_COLUMNS = 'id, workspace_id, name, url, events, is_active, last_triggered_at, last_status_code, created_at'

const EVENTS = ALL_WEBHOOK_EVENTS as [string, ...string[]]

export const CreateWebhookSchema = z
  .object({
    name: requiredName(100),
    url: z.string().trim().min(1).max(2000),
    events: z.array(z.enum(EVENTS)).min(1).transform((list) => Array.from(new Set(list))),
  })
  .strict()

export const UpdateWebhookSchema = z
  .object({
    name: requiredName(100).optional(),
    url: z.string().trim().min(1).max(2000).optional(),
    events: z.array(z.enum(EVENTS)).min(1).transform((list) => Array.from(new Set(list))).optional(),
    is_active: z.boolean().optional(),
  })
  .strict()
