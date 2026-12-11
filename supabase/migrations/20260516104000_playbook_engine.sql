-- Migration: 20260516104000_playbook_engine

-- Enum for playook activity types
create type public.playbook_activity_type as enum (
  'call',
  'email',
  'whatsapp',
  'instagram',
  'meeting',
  'task'
);

-- 1. Tags
create table public.tags (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references public.workspaces(id) on delete cascade,
  name          text not null,
  color         text not null default 'slate',
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index idx_tags_workspace_id on public.tags (workspace_id);
create trigger set_tags_updated_at before update on public.tags for each row execute procedure public.set_updated_at();

alter table public.tags force row level security;

create policy "tags: workspace members can read" on public.tags for select using (workspace_id in (select public.my_workspace_ids()));
create policy "tags: workspace members can insert" on public.tags for insert with check (workspace_id in (select public.my_workspace_ids()));
create policy "tags: workspace members can update" on public.tags for update using (workspace_id in (select public.my_workspace_ids()));
create policy "tags: workspace members can delete" on public.tags for delete using (workspace_id in (select public.my_workspace_ids()));

-- 2. Deal Tags
create table public.deal_tags (
  deal_id uuid not null references public.deals(id) on delete cascade,
  tag_id  uuid not null references public.tags(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (deal_id, tag_id)
);

create index idx_deal_tags_workspace_id on public.deal_tags (workspace_id);
alter table public.deal_tags force row level security;

create policy "deal_tags: workspace members can read" on public.deal_tags for select using (workspace_id in (select public.my_workspace_ids()));
create policy "deal_tags: workspace members can insert" on public.deal_tags for insert with check (workspace_id in (select public.my_workspace_ids()));
create policy "deal_tags: workspace members can update" on public.deal_tags for update using (workspace_id in (select public.my_workspace_ids()));
create policy "deal_tags: workspace members can delete" on public.deal_tags for delete using (workspace_id in (select public.my_workspace_ids()));

-- 3. Pipeline Stage Activities (Playbook Templates)
create table public.pipeline_stage_activities (
  id                uuid primary key default gen_random_uuid(),
  stage_id          uuid not null references public.pipeline_stages(id) on delete cascade,
  workspace_id      uuid not null references public.workspaces(id) on delete cascade,
  title             text not null,
  activity_type     public.playbook_activity_type not null default 'task',
  day_offset        integer not null default 0,
  script            text,
  order_index       integer not null default 0,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create index idx_psa_workspace_id on public.pipeline_stage_activities (workspace_id);
create index idx_psa_stage_id on public.pipeline_stage_activities (stage_id);
create trigger set_psa_updated_at before update on public.pipeline_stage_activities for each row execute procedure public.set_updated_at();

alter table public.pipeline_stage_activities force row level security;

create policy "psa: workspace members can read" on public.pipeline_stage_activities for select using (workspace_id in (select public.my_workspace_ids()));
create policy "psa: workspace members can insert" on public.pipeline_stage_activities for insert with check (workspace_id in (select public.my_workspace_ids()));
create policy "psa: workspace members can update" on public.pipeline_stage_activities for update using (workspace_id in (select public.my_workspace_ids()));
create policy "psa: workspace members can delete" on public.pipeline_stage_activities for delete using (workspace_id in (select public.my_workspace_ids()));

-- 4. Deal Activities (Execution instances)
create table public.deal_activities (
  id                  uuid primary key default gen_random_uuid(),
  deal_id             uuid not null references public.deals(id) on delete cascade,
  workspace_id        uuid not null references public.workspaces(id) on delete cascade,
  title               text not null,
  activity_type       public.playbook_activity_type not null default 'task',
  script              text,
  due_date            timestamptz,
  completed_at        timestamptz,
  completed_by        uuid references public.profiles(id) on delete set null,
  is_custom           boolean not null default false,
  source_template_id  uuid references public.pipeline_stage_activities(id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

create index idx_da_workspace_id on public.deal_activities (workspace_id);
create index idx_da_deal_id on public.deal_activities (deal_id);
create trigger set_da_updated_at before update on public.deal_activities for each row execute procedure public.set_updated_at();

alter table public.deal_activities force row level security;

create policy "da: workspace members can read" on public.deal_activities for select using (workspace_id in (select public.my_workspace_ids()));
create policy "da: workspace members can insert" on public.deal_activities for insert with check (workspace_id in (select public.my_workspace_ids()));
create policy "da: workspace members can update" on public.deal_activities for update using (workspace_id in (select public.my_workspace_ids()));
create policy "da: workspace members can delete" on public.deal_activities for delete using (workspace_id in (select public.my_workspace_ids()));

-- 5. Deal History
create type public.deal_history_event as enum (
  'stage_change',
  'activity_completed',
  'status_change',
  'owner_change',
  'note_added'
);

create table public.deal_history (
  id            uuid primary key default gen_random_uuid(),
  deal_id       uuid not null references public.deals(id) on delete cascade,
  workspace_id  uuid not null references public.workspaces(id) on delete cascade,
  user_id       uuid references public.profiles(id) on delete set null,
  event_type    public.deal_history_event not null,
  old_value     text,
  new_value     text,
  details       text,
  created_at    timestamptz not null default now()
);

create index idx_dh_workspace_id on public.deal_history (workspace_id);
create index idx_dh_deal_id on public.deal_history (deal_id);

alter table public.deal_history force row level security;

create policy "dh: workspace members can read" on public.deal_history for select using (workspace_id in (select public.my_workspace_ids()));
create policy "dh: workspace members can insert" on public.deal_history for insert with check (workspace_id in (select public.my_workspace_ids()));
create policy "dh: workspace members can update" on public.deal_history for update using (workspace_id in (select public.my_workspace_ids()));
create policy "dh: workspace members can delete" on public.deal_history for delete using (workspace_id in (select public.my_workspace_ids()));
