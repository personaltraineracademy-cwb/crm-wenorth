-- Migration: 20260518000004_dashboard_builder
-- Stores configurable dashboards, widgets, goals and per-pipeline analytical stage mappings.

create table if not exists public.dashboards (
  id                 uuid primary key default gen_random_uuid(),
  workspace_id       uuid not null references public.workspaces(id) on delete cascade,
  name               text not null,
  description        text,
  template_key       text,
  pipeline_ids       uuid[] not null default '{}',
  default_filters    jsonb not null default '{}',
  is_default         boolean not null default false,
  sort_order         integer not null default 0,
  created_by         uuid references auth.users(id) on delete set null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique(workspace_id, template_key)
);

create index if not exists idx_dashboards_workspace_id on public.dashboards(workspace_id);
create index if not exists idx_dashboards_default on public.dashboards(workspace_id, is_default);

alter table public.dashboards enable row level security;
alter table public.dashboards force row level security;

create policy "dashboards: workspace members can read"
  on public.dashboards for select
  using (workspace_id in (select public.my_workspace_ids()));

create policy "dashboards: workspace members can insert"
  on public.dashboards for insert
  with check (workspace_id in (select public.my_workspace_ids()));

create policy "dashboards: workspace members can update"
  on public.dashboards for update
  using (workspace_id in (select public.my_workspace_ids()));

create policy "dashboards: workspace members can delete"
  on public.dashboards for delete
  using (workspace_id in (select public.my_workspace_ids()));

create table if not exists public.dashboard_widgets (
  id                 uuid primary key default gen_random_uuid(),
  workspace_id       uuid not null references public.workspaces(id) on delete cascade,
  dashboard_id       uuid not null references public.dashboards(id) on delete cascade,
  title              text not null,
  description        text,
  metric             text not null,
  dimension          text,
  time_basis         text not null default 'deal_created_at',
  aggregation        text not null default 'count',
  visualization      text not null default 'kpi',
  filters            jsonb not null default '{}',
  visual_options     jsonb not null default '{}',
  goal               numeric,
  layout             jsonb not null default '{}',
  sort_order         integer not null default 0,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

create index if not exists idx_dashboard_widgets_dashboard_id on public.dashboard_widgets(dashboard_id, sort_order);
create index if not exists idx_dashboard_widgets_workspace_id on public.dashboard_widgets(workspace_id);

alter table public.dashboard_widgets enable row level security;
alter table public.dashboard_widgets force row level security;

create policy "dashboard_widgets: workspace members can read"
  on public.dashboard_widgets for select
  using (workspace_id in (select public.my_workspace_ids()));

create policy "dashboard_widgets: workspace members can insert"
  on public.dashboard_widgets for insert
  with check (workspace_id in (select public.my_workspace_ids()));

create policy "dashboard_widgets: workspace members can update"
  on public.dashboard_widgets for update
  using (workspace_id in (select public.my_workspace_ids()));

create policy "dashboard_widgets: workspace members can delete"
  on public.dashboard_widgets for delete
  using (workspace_id in (select public.my_workspace_ids()));

create table if not exists public.dashboard_stage_mappings (
  id                 uuid primary key default gen_random_uuid(),
  workspace_id       uuid not null references public.workspaces(id) on delete cascade,
  pipeline_id        uuid not null references public.pipelines(id) on delete cascade,
  stage_id           uuid not null references public.pipeline_stages(id) on delete cascade,
  analytical_category text not null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique(stage_id)
);

create index if not exists idx_dashboard_stage_mappings_pipeline on public.dashboard_stage_mappings(pipeline_id);
create index if not exists idx_dashboard_stage_mappings_workspace_id on public.dashboard_stage_mappings(workspace_id);

alter table public.dashboard_stage_mappings enable row level security;
alter table public.dashboard_stage_mappings force row level security;

create policy "dashboard_stage_mappings: workspace members can read"
  on public.dashboard_stage_mappings for select
  using (workspace_id in (select public.my_workspace_ids()));

create policy "dashboard_stage_mappings: workspace members can insert"
  on public.dashboard_stage_mappings for insert
  with check (workspace_id in (select public.my_workspace_ids()));

create policy "dashboard_stage_mappings: workspace members can update"
  on public.dashboard_stage_mappings for update
  using (workspace_id in (select public.my_workspace_ids()));

create policy "dashboard_stage_mappings: workspace members can delete"
  on public.dashboard_stage_mappings for delete
  using (workspace_id in (select public.my_workspace_ids()));

create trigger set_dashboards_updated_at
  before update on public.dashboards
  for each row execute procedure public.set_updated_at();

create trigger set_dashboard_widgets_updated_at
  before update on public.dashboard_widgets
  for each row execute procedure public.set_updated_at();

create trigger set_dashboard_stage_mappings_updated_at
  before update on public.dashboard_stage_mappings
  for each row execute procedure public.set_updated_at();
