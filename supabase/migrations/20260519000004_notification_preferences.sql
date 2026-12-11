-- Notification preferences per user per workspace
create table if not exists public.notification_preferences (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users(id) on delete cascade,
  workspace_id  uuid not null references public.workspaces(id) on delete cascade,
  event_type    text not null,
  email_enabled boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique(user_id, workspace_id, event_type),
  constraint chk_event_type check (
    event_type in (
      'lead_assigned', 'deal_stage_changed', 'deal_due_soon',
      'activity_reminder', 'member_invited', 'member_joined'
    )
  )
);

-- updated_at trigger (consistent with the rest of the project)
create trigger set_notification_preferences_updated_at
  before update on public.notification_preferences
  for each row execute function public.set_updated_at();

-- RLS
alter table public.notification_preferences enable row level security;

alter table public.notification_preferences force row level security;

drop policy if exists "Users manage own notification prefs" on public.notification_preferences;
create policy "Users manage own notification prefs"
  on public.notification_preferences
  for all
  using (
    user_id = auth.uid()
    and workspace_id in (
      select workspace_id from public.workspace_members where user_id = auth.uid()
    )
  )
  with check (
    user_id = auth.uid()
    and workspace_id in (
      select workspace_id from public.workspace_members where user_id = auth.uid()
    )
  );
