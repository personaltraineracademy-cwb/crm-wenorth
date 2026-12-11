-- Migration: 20260520000004_deal_activities_calendar_fields
-- Evolves deal activities into the single source of truth for seller calendars.

alter table public.deal_activities
  add column if not exists assigned_to uuid references auth.users(id) on delete set null,
  add column if not exists scheduled_start_at timestamptz,
  add column if not exists scheduled_end_at timestamptz,
  add column if not exists reminder_at timestamptz,
  add column if not exists reminder_sent_at timestamptz,
  add column if not exists priority text not null default 'normal',
  add column if not exists notes text;

update public.deal_activities da
set assigned_to = d.owner_id
from public.deals d
where da.deal_id = d.id
  and da.workspace_id = d.workspace_id
  and da.assigned_to is null;

update public.deal_activities
set scheduled_start_at = due_date
where scheduled_start_at is null
  and due_date is not null;

create index if not exists idx_da_workspace_assignee_schedule
  on public.deal_activities (workspace_id, assigned_to, scheduled_start_at);

create index if not exists idx_da_workspace_reminders
  on public.deal_activities (workspace_id, reminder_at, reminder_sent_at)
  where reminder_at is not null and reminder_sent_at is null and completed_at is null;

create index if not exists idx_da_workspace_deal_schedule
  on public.deal_activities (workspace_id, deal_id, scheduled_start_at);
