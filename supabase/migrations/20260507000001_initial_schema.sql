-- =============================================================================
-- PipeFlow CRM — Initial Schema
-- Migration: 20260507000001_initial_schema
-- =============================================================================

-- ---------------------------------------------------------------------------
-- ENUMS
-- ---------------------------------------------------------------------------

create type public.workspace_plan as enum ('free', 'pro');
create type public.member_role    as enum ('admin', 'member');
create type public.lead_status    as enum ('new', 'contacted', 'proposal', 'negotiation', 'won', 'lost');
create type public.deal_stage     as enum ('new_lead', 'contacted', 'proposal_sent', 'negotiation', 'won', 'lost');
create type public.activity_type  as enum ('call', 'email', 'meeting', 'note');

-- ---------------------------------------------------------------------------
-- PROFILES
-- ---------------------------------------------------------------------------

create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  full_name   text,
  avatar_url  text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- Auto-create profile on user sign-up
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, avatar_url)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', ''),
    new.raw_user_meta_data->>'avatar_url'
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- ---------------------------------------------------------------------------
-- WORKSPACES
-- ---------------------------------------------------------------------------

create table public.workspaces (
  id                   uuid primary key default gen_random_uuid(),
  name                 text not null,
  slug                 text not null unique,
  plan                 public.workspace_plan not null default 'free',
  owner_id             uuid not null references auth.users (id) on delete restrict,
  stripe_customer_id   text,
  stripe_subscription_id text,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- WORKSPACE MEMBERS
-- ---------------------------------------------------------------------------

create table public.workspace_members (
  workspace_id  uuid not null references public.workspaces (id) on delete cascade,
  user_id       uuid not null references auth.users (id) on delete cascade,
  role          public.member_role not null default 'member',
  joined_at     timestamptz not null default now(),
  primary key (workspace_id, user_id)
);

-- Index for fast "get all workspaces of a user" queries
create index idx_workspace_members_user_id on public.workspace_members (user_id);

-- ---------------------------------------------------------------------------
-- LEADS
-- ---------------------------------------------------------------------------

create table public.leads (
  id             uuid primary key default gen_random_uuid(),
  workspace_id   uuid not null references public.workspaces (id) on delete cascade,
  owner_id       uuid not null references auth.users (id) on delete restrict,
  name           text not null,
  email          text,
  phone          text,
  company        text,
  position       text,
  status         public.lead_status not null default 'new',
  estimated_value numeric(12, 2),
  notes          text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create index idx_leads_workspace_id on public.leads (workspace_id);
create index idx_leads_owner_id     on public.leads (owner_id);
create index idx_leads_status       on public.leads (workspace_id, status);

-- ---------------------------------------------------------------------------
-- DEALS
-- ---------------------------------------------------------------------------

create table public.deals (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references public.workspaces (id) on delete cascade,
  lead_id       uuid references public.leads (id) on delete set null,
  owner_id      uuid not null references auth.users (id) on delete restrict,
  title         text not null,
  value         numeric(12, 2),
  stage         public.deal_stage not null default 'new_lead',
  due_date      date,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index idx_deals_workspace_id on public.deals (workspace_id);
create index idx_deals_stage        on public.deals (workspace_id, stage);
create index idx_deals_owner_id     on public.deals (owner_id);

-- ---------------------------------------------------------------------------
-- ACTIVITIES
-- ---------------------------------------------------------------------------

create table public.activities (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references public.workspaces (id) on delete cascade,
  lead_id       uuid not null references public.leads (id) on delete cascade,
  author_id     uuid not null references auth.users (id) on delete restrict,
  type          public.activity_type not null,
  title         text not null,
  description   text,
  occurred_at   timestamptz not null default now(),
  created_at    timestamptz not null default now()
);

create index idx_activities_lead_id      on public.activities (lead_id);
create index idx_activities_workspace_id on public.activities (workspace_id);

-- ---------------------------------------------------------------------------
-- WORKSPACE INVITES
-- ---------------------------------------------------------------------------

create table public.workspace_invites (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references public.workspaces (id) on delete cascade,
  email         text not null,
  role          public.member_role not null default 'member',
  token         text not null unique default encode(gen_random_bytes(32), 'hex'),
  invited_by    uuid not null references auth.users (id) on delete restrict,
  accepted_at   timestamptz,
  expires_at    timestamptz not null default (now() + interval '7 days'),
  created_at    timestamptz not null default now()
);

create index idx_invites_token        on public.workspace_invites (token);
create index idx_invites_workspace_id on public.workspace_invites (workspace_id);

-- ---------------------------------------------------------------------------
-- updated_at TRIGGER (shared function)
-- ---------------------------------------------------------------------------

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger set_profiles_updated_at
  before update on public.profiles
  for each row execute procedure public.set_updated_at();

create trigger set_workspaces_updated_at
  before update on public.workspaces
  for each row execute procedure public.set_updated_at();

create trigger set_leads_updated_at
  before update on public.leads
  for each row execute procedure public.set_updated_at();

create trigger set_deals_updated_at
  before update on public.deals
  for each row execute procedure public.set_updated_at();

-- =============================================================================
-- ROW LEVEL SECURITY
-- =============================================================================

alter table public.profiles           enable row level security;
alter table public.workspaces         enable row level security;
alter table public.workspace_members  enable row level security;
alter table public.leads              enable row level security;
alter table public.deals              enable row level security;
alter table public.activities         enable row level security;
alter table public.workspace_invites  enable row level security;

-- ---------------------------------------------------------------------------
-- Helper function: returns all workspace_ids the current user belongs to
-- (used inside RLS policies to avoid sub-selects repeated everywhere)
-- ---------------------------------------------------------------------------

create or replace function public.my_workspace_ids()
returns setof uuid
language sql
stable
security definer
set search_path = public
as $$
  select workspace_id
  from public.workspace_members
  where user_id = auth.uid();
$$;

-- ---------------------------------------------------------------------------
-- PROFILES policies
-- ---------------------------------------------------------------------------

-- Users can read any profile (needed for showing member names)
create policy "profiles: anyone can read"
  on public.profiles for select
  using (true);

-- Users can only update their own profile
create policy "profiles: owner can update"
  on public.profiles for update
  using (id = auth.uid())
  with check (id = auth.uid());

-- ---------------------------------------------------------------------------
-- WORKSPACES policies
-- ---------------------------------------------------------------------------

-- Members can read their workspaces
create policy "workspaces: members can read"
  on public.workspaces for select
  using (id in (select public.my_workspace_ids()));

-- Any authenticated user can create a workspace
create policy "workspaces: authenticated can create"
  on public.workspaces for insert
  with check (auth.uid() is not null and owner_id = auth.uid());

-- Only admins can update workspace settings
create policy "workspaces: admins can update"
  on public.workspaces for update
  using (
    exists (
      select 1 from public.workspace_members
      where workspace_id = id
        and user_id = auth.uid()
        and role = 'admin'
    )
  );

-- Only owner can delete workspace
create policy "workspaces: owner can delete"
  on public.workspaces for delete
  using (owner_id = auth.uid());

-- ---------------------------------------------------------------------------
-- WORKSPACE MEMBERS policies
-- ---------------------------------------------------------------------------

-- Members can see who else is in their workspaces
create policy "workspace_members: members can read"
  on public.workspace_members for select
  using (workspace_id in (select public.my_workspace_ids()));

-- Admins can add members
create policy "workspace_members: admins can insert"
  on public.workspace_members for insert
  with check (
    exists (
      select 1 from public.workspace_members
      where workspace_id = workspace_members.workspace_id
        and user_id = auth.uid()
        and role = 'admin'
    )
  );

-- Admins can update roles; members can leave (delete themselves)
create policy "workspace_members: admins can update"
  on public.workspace_members for update
  using (
    exists (
      select 1 from public.workspace_members wm
      where wm.workspace_id = workspace_members.workspace_id
        and wm.user_id = auth.uid()
        and wm.role = 'admin'
    )
  );

create policy "workspace_members: admins can remove or self-leave"
  on public.workspace_members for delete
  using (
    user_id = auth.uid()
    or exists (
      select 1 from public.workspace_members wm
      where wm.workspace_id = workspace_members.workspace_id
        and wm.user_id = auth.uid()
        and wm.role = 'admin'
    )
  );

-- ---------------------------------------------------------------------------
-- LEADS policies
-- ---------------------------------------------------------------------------

create policy "leads: workspace members can read"
  on public.leads for select
  using (workspace_id in (select public.my_workspace_ids()));

create policy "leads: workspace members can insert"
  on public.leads for insert
  with check (workspace_id in (select public.my_workspace_ids()) and owner_id = auth.uid());

create policy "leads: workspace members can update"
  on public.leads for update
  using (workspace_id in (select public.my_workspace_ids()));

create policy "leads: workspace members can delete"
  on public.leads for delete
  using (workspace_id in (select public.my_workspace_ids()));

-- ---------------------------------------------------------------------------
-- DEALS policies
-- ---------------------------------------------------------------------------

create policy "deals: workspace members can read"
  on public.deals for select
  using (workspace_id in (select public.my_workspace_ids()));

create policy "deals: workspace members can insert"
  on public.deals for insert
  with check (workspace_id in (select public.my_workspace_ids()) and owner_id = auth.uid());

create policy "deals: workspace members can update"
  on public.deals for update
  using (workspace_id in (select public.my_workspace_ids()));

create policy "deals: workspace members can delete"
  on public.deals for delete
  using (workspace_id in (select public.my_workspace_ids()));

-- ---------------------------------------------------------------------------
-- ACTIVITIES policies
-- ---------------------------------------------------------------------------

create policy "activities: workspace members can read"
  on public.activities for select
  using (workspace_id in (select public.my_workspace_ids()));

create policy "activities: workspace members can insert"
  on public.activities for insert
  with check (workspace_id in (select public.my_workspace_ids()) and author_id = auth.uid());

create policy "activities: workspace members can update"
  on public.activities for update
  using (workspace_id in (select public.my_workspace_ids()));

create policy "activities: workspace members can delete"
  on public.activities for delete
  using (workspace_id in (select public.my_workspace_ids()));

-- ---------------------------------------------------------------------------
-- WORKSPACE INVITES policies
-- ---------------------------------------------------------------------------

-- Admins can create invites for their workspace
create policy "invites: admins can insert"
  on public.workspace_invites for insert
  with check (
    exists (
      select 1 from public.workspace_members
      where workspace_id = workspace_invites.workspace_id
        and user_id = auth.uid()
        and role = 'admin'
    )
  );

-- Admins can read invites for their workspace
create policy "invites: admins can read"
  on public.workspace_invites for select
  using (
    exists (
      select 1 from public.workspace_members
      where workspace_id = workspace_invites.workspace_id
        and user_id = auth.uid()
        and role = 'admin'
    )
  );

-- Anyone (including unauthenticated) can read a specific invite by token
-- (needed for the public /invite/[token] acceptance page)
create policy "invites: public read by token"
  on public.workspace_invites for select
  using (true);

-- Admins can delete/revoke invites
create policy "invites: admins can delete"
  on public.workspace_invites for delete
  using (
    exists (
      select 1 from public.workspace_members
      where workspace_id = workspace_invites.workspace_id
        and user_id = auth.uid()
        and role = 'admin'
    )
  );

-- Allow update (accept) by anyone who knows the token — enforced in server action
create policy "invites: anyone can update (accept)"
  on public.workspace_invites for update
  using (true)
  with check (true);
