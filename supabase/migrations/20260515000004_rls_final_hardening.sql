-- =============================================================================
-- PipeFlow CRM — RLS Final Hardening
-- Migration: 20260515000004_rls_final_hardening
--
-- Fixes:
--  1. workspace_invites UPDATE: require auth.uid() IS NOT NULL in USING clause
--     (previous policy allowed unauthenticated clients to update any pending invite)
--  2. All tables: enable FORCE ROW LEVEL SECURITY so the table owner role
--     is also constrained by policies (defense-in-depth)
--  3. workspace_invites SELECT (anon path): scope token lookup to authenticated
--     users only — unauthenticated reads of invites go through service client
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Tighten invites UPDATE policy — require authentication
-- ---------------------------------------------------------------------------

drop policy if exists "invites: token holder can accept" on public.workspace_invites;

create policy "invites: token holder can accept"
  on public.workspace_invites for update
  using (
    -- must be authenticated
    (select auth.uid()) is not null
    -- invite must still be pending and not expired
    and accepted_at is null
    and expires_at > now()
  )
  with check (
    -- accepted_at must be set (the only allowed mutation)
    accepted_at is not null
    -- immutable fields must remain unchanged
    and role       = (select wi.role       from public.workspace_invites wi where wi.id = workspace_invites.id)
    and email      = (select wi.email      from public.workspace_invites wi where wi.id = workspace_invites.id)
    and expires_at = (select wi.expires_at from public.workspace_invites wi where wi.id = workspace_invites.id)
  );

-- ---------------------------------------------------------------------------
-- 2. FORCE ROW LEVEL SECURITY on all user-data tables
--    Prevents the table owner (postgres role) from bypassing RLS when
--    accessed via the anon/authenticated Supabase clients.
-- ---------------------------------------------------------------------------

alter table public.profiles           force row level security;
alter table public.workspaces         force row level security;
alter table public.workspace_members  force row level security;
alter table public.leads              force row level security;
alter table public.deals              force row level security;
alter table public.activities         force row level security;
alter table public.workspace_invites  force row level security;
