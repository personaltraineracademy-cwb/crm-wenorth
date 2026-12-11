-- Migration: 20260519000001_dashboard_goals
-- Stores monthly sales goals per pipeline and workspace.

create table if not exists public.dashboard_goals (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  pipeline_id  uuid references public.pipelines(id) on delete cascade,
  month        smallint not null check (month between 1 and 12),
  year         smallint not null check (year between 2000 and 2100),
  leads        integer not null default 0 check (leads >= 0),
  sales        integer not null default 0 check (sales >= 0),
  revenue      numeric not null default 0 check (revenue >= 0),
  annual_revenue numeric not null default 0 check (annual_revenue >= 0),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique(workspace_id, pipeline_id, month, year)
);

-- Partial unique index for rows where pipeline_id IS NULL (global goals).
-- The table-level unique constraint does not match NULL = NULL, so we need this.
create unique index if not exists idx_dashboard_goals_global
  on public.dashboard_goals(workspace_id, month, year)
  where pipeline_id is null;

create index if not exists idx_dashboard_goals_workspace on public.dashboard_goals(workspace_id);
create index if not exists idx_dashboard_goals_pipeline on public.dashboard_goals(pipeline_id);

alter table public.dashboard_goals enable row level security;
alter table public.dashboard_goals force row level security;

create policy "dashboard_goals: workspace members can read"
  on public.dashboard_goals for select
  using (workspace_id in (select public.my_workspace_ids()));

create policy "dashboard_goals: workspace members can insert"
  on public.dashboard_goals for insert
  with check (workspace_id in (select public.my_workspace_ids()));

create policy "dashboard_goals: workspace members can update"
  on public.dashboard_goals for update
  using (workspace_id in (select public.my_workspace_ids()));

create policy "dashboard_goals: workspace members can delete"
  on public.dashboard_goals for delete
  using (workspace_id in (select public.my_workspace_ids()));

create trigger set_dashboard_goals_updated_at
  before update on public.dashboard_goals
  for each row execute procedure public.set_updated_at();
