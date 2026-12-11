-- =============================================================================
-- PipeFlow CRM — RLS Fixes & Performance Improvements
-- Migration: 20260511000002_rls_fixes_and_perf
--
-- Changes:
--  1. my_workspace_ids(): add (select auth.uid()) for function-call caching
--  2. All RLS policies: replace `in (select ...)` with `= any(...)` — faster
--  3. All RLS policies: wrap auth.uid() in SELECT to prevent per-row calls
--  4. workspace_members INSERT: allow owner to self-insert on workspace creation
--  5. Add missing FK indexes (lead_id on deals, author_id on activities)
--  6. Add partial index for active (non-expired) invites
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Improved helper function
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
  where user_id = (select auth.uid());
$$;

-- ---------------------------------------------------------------------------
-- 2. Drop and recreate all RLS policies with optimized patterns
--    (= any(array(...)) is faster than IN (subquery) for small sets)
-- ---------------------------------------------------------------------------

-- WORKSPACES -----------------------------------------------------------------

drop policy if exists "workspaces: members can read"         on public.workspaces;
drop policy if exists "workspaces: authenticated can create" on public.workspaces;
drop policy if exists "workspaces: admins can update"        on public.workspaces;
drop policy if exists "workspaces: owner can delete"         on public.workspaces;

create policy "workspaces: members can read"
  on public.workspaces for select
  using (id = any(array(select public.my_workspace_ids())));

create policy "workspaces: authenticated can create"
  on public.workspaces for insert
  with check ((select auth.uid()) is not null and owner_id = (select auth.uid()));

create policy "workspaces: admins can update"
  on public.workspaces for update
  using (
    exists (
      select 1 from public.workspace_members
      where workspace_id = id
        and user_id = (select auth.uid())
        and role = 'admin'
    )
  );

create policy "workspaces: owner can delete"
  on public.workspaces for delete
  using (owner_id = (select auth.uid()));

-- WORKSPACE MEMBERS ----------------------------------------------------------

drop policy if exists "workspace_members: members can read"              on public.workspace_members;
drop policy if exists "workspace_members: admins can insert"             on public.workspace_members;
drop policy if exists "workspace_members: admins can update"             on public.workspace_members;
drop policy if exists "workspace_members: admins can remove or self-leave" on public.workspace_members;

create policy "workspace_members: members can read"
  on public.workspace_members for select
  using (workspace_id = any(array(select public.my_workspace_ids())));

-- Bootstrap: workspace owner can insert themselves as admin on creation.
-- Regular admin invites go through workspace_invites flow.
create policy "workspace_members: owner bootstrap or admin invite"
  on public.workspace_members for insert
  with check (
    -- owner inserting themselves (onboarding)
    (
      user_id = (select auth.uid())
      and exists (
        select 1 from public.workspaces
        where id = workspace_members.workspace_id
          and owner_id = (select auth.uid())
      )
    )
    or
    -- admin adding another member
    exists (
      select 1 from public.workspace_members wm
      where wm.workspace_id = workspace_members.workspace_id
        and wm.user_id = (select auth.uid())
        and wm.role = 'admin'
    )
  );

create policy "workspace_members: admins can update"
  on public.workspace_members for update
  using (
    exists (
      select 1 from public.workspace_members wm
      where wm.workspace_id = workspace_members.workspace_id
        and wm.user_id = (select auth.uid())
        and wm.role = 'admin'
    )
  );

create policy "workspace_members: admins can remove or self-leave"
  on public.workspace_members for delete
  using (
    user_id = (select auth.uid())
    or exists (
      select 1 from public.workspace_members wm
      where wm.workspace_id = workspace_members.workspace_id
        and wm.user_id = (select auth.uid())
        and wm.role = 'admin'
    )
  );

-- LEADS ----------------------------------------------------------------------

drop policy if exists "leads: workspace members can read"   on public.leads;
drop policy if exists "leads: workspace members can insert" on public.leads;
drop policy if exists "leads: workspace members can update" on public.leads;
drop policy if exists "leads: workspace members can delete" on public.leads;

create policy "leads: workspace members can read"
  on public.leads for select
  using (workspace_id = any(array(select public.my_workspace_ids())));

create policy "leads: workspace members can insert"
  on public.leads for insert
  with check (
    workspace_id = any(array(select public.my_workspace_ids()))
    and owner_id = (select auth.uid())
  );

create policy "leads: workspace members can update"
  on public.leads for update
  using (workspace_id = any(array(select public.my_workspace_ids())));

create policy "leads: workspace members can delete"
  on public.leads for delete
  using (workspace_id = any(array(select public.my_workspace_ids())));

-- DEALS ----------------------------------------------------------------------

drop policy if exists "deals: workspace members can read"   on public.deals;
drop policy if exists "deals: workspace members can insert" on public.deals;
drop policy if exists "deals: workspace members can update" on public.deals;
drop policy if exists "deals: workspace members can delete" on public.deals;

create policy "deals: workspace members can read"
  on public.deals for select
  using (workspace_id = any(array(select public.my_workspace_ids())));

create policy "deals: workspace members can insert"
  on public.deals for insert
  with check (
    workspace_id = any(array(select public.my_workspace_ids()))
    and owner_id = (select auth.uid())
  );

create policy "deals: workspace members can update"
  on public.deals for update
  using (workspace_id = any(array(select public.my_workspace_ids())));

create policy "deals: workspace members can delete"
  on public.deals for delete
  using (workspace_id = any(array(select public.my_workspace_ids())));

-- ACTIVITIES -----------------------------------------------------------------

drop policy if exists "activities: workspace members can read"   on public.activities;
drop policy if exists "activities: workspace members can insert" on public.activities;
drop policy if exists "activities: workspace members can update" on public.activities;
drop policy if exists "activities: workspace members can delete" on public.activities;

create policy "activities: workspace members can read"
  on public.activities for select
  using (workspace_id = any(array(select public.my_workspace_ids())));

create policy "activities: workspace members can insert"
  on public.activities for insert
  with check (
    workspace_id = any(array(select public.my_workspace_ids()))
    and author_id = (select auth.uid())
  );

create policy "activities: workspace members can update"
  on public.activities for update
  using (workspace_id = any(array(select public.my_workspace_ids())));

create policy "activities: workspace members can delete"
  on public.activities for delete
  using (workspace_id = any(array(select public.my_workspace_ids())));

-- WORKSPACE INVITES ----------------------------------------------------------

drop policy if exists "invites: admins can insert"          on public.workspace_invites;
drop policy if exists "invites: admins can read"            on public.workspace_invites;
drop policy if exists "invites: public read by token"       on public.workspace_invites;
drop policy if exists "invites: admins can delete"          on public.workspace_invites;
drop policy if exists "invites: anyone can update (accept)" on public.workspace_invites;

create policy "invites: admins can insert"
  on public.workspace_invites for insert
  with check (
    exists (
      select 1 from public.workspace_members
      where workspace_id = workspace_invites.workspace_id
        and user_id = (select auth.uid())
        and role = 'admin'
    )
  );

-- Admins see all invites for their workspaces; anyone can read by token (unauthenticated)
create policy "invites: admins can read"
  on public.workspace_invites for select
  using (
    exists (
      select 1 from public.workspace_members
      where workspace_id = workspace_invites.workspace_id
        and user_id = (select auth.uid())
        and role = 'admin'
    )
  );

create policy "invites: public read by token"
  on public.workspace_invites for select
  using (true);

create policy "invites: admins can delete"
  on public.workspace_invites for delete
  using (
    exists (
      select 1 from public.workspace_members
      where workspace_id = workspace_invites.workspace_id
        and user_id = (select auth.uid())
        and role = 'admin'
    )
  );

create policy "invites: anyone can update (accept)"
  on public.workspace_invites for update
  using (true)
  with check (true);

-- ---------------------------------------------------------------------------
-- 3. Missing FK indexes
--    (Postgres does NOT auto-index FK columns — schema-foreign-key-indexes rule)
-- ---------------------------------------------------------------------------

-- deals.lead_id — JOINs from deals → leads
create index if not exists idx_deals_lead_id on public.deals (lead_id);

-- activities.author_id — filter "activities by this user"
create index if not exists idx_activities_author_id on public.activities (author_id);

-- activities: chronological timeline per lead (most common query)
create index if not exists idx_activities_lead_occurred
  on public.activities (lead_id, occurred_at desc);

-- workspace_invites: pending invites per email (used in accept flow)
create index if not exists idx_invites_email on public.workspace_invites (email);

-- Partial index: only non-accepted invites (expires_at check done at query time)
create index if not exists idx_invites_active
  on public.workspace_invites (token)
  where accepted_at is null;

-- workspaces.owner_id — for "workspaces I own" queries
create index if not exists idx_workspaces_owner_id on public.workspaces (owner_id);
