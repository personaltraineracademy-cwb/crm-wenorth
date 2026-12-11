-- In-app notifications table.
-- Stores notifications for each user in a workspace.
-- Triggered by: lead_assigned, deal_stage_changed, activity_reminder, etc.

create table if not exists public.notifications (
  id                  uuid primary key default gen_random_uuid(),
  workspace_id        uuid not null references public.workspaces(id) on delete cascade,
  user_id             uuid not null references auth.users(id) on delete cascade,
  event_type          text not null,
  title               text not null,
  body                text,
  related_deal_id     uuid references public.deals(id) on delete set null,
  related_lead_id     uuid references public.leads(id) on delete set null,
  related_activity_id uuid references public.deal_activities(id) on delete set null,
  read_at             timestamptz,
  created_at          timestamptz not null default now()
);

create index if not exists idx_notifications_user_unread
  on public.notifications (user_id, workspace_id, created_at desc)
  where read_at is null;

create index if not exists idx_notifications_user_all
  on public.notifications (user_id, workspace_id, created_at desc);

-- RLS
alter table public.notifications enable row level security;
alter table public.notifications force row level security;

create policy "notifications: users read own"
  on public.notifications for select
  using (user_id = auth.uid());

create policy "notifications: users update own (mark read)"
  on public.notifications for update
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Service role can insert (used by cron/webhooks)
create policy "notifications: service role insert"
  on public.notifications for insert
  with check (true);
