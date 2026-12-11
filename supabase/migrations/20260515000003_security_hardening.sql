-- =============================================================================
-- PipeFlow CRM — Security Hardening
-- Migration: 20260515000003_security_hardening
--
-- Fixes:
--  1. workspace_invites: remove open SELECT policy (exposed all tokens/emails)
--  2. workspace_invites: replace open UPDATE policy with column-restricted accept
--  3. profiles: restrict read to workspace peers only (no cross-tenant PII leak)
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1 & 2. workspace_invites — tighten SELECT and UPDATE policies
-- ---------------------------------------------------------------------------

-- Remove the permissive public SELECT that exposed every token to any authed user
drop policy if exists "invites: public read by token" on public.workspace_invites;

-- Remove the open UPDATE that allowed anyone to change role/email/expires_at
drop policy if exists "invites: anyone can update (accept)" on public.workspace_invites;

-- New SELECT: only the service-role path (server actions) reads invites.
-- Unauthenticated/anon lookups must go through server actions using the service client.
-- Admins retain their existing read policy ("invites: admins can read").

-- New UPDATE: only allow setting accepted_at (the single column the accept flow needs),
-- and only on rows that are still pending and not expired.
-- All other columns are frozen by the WITH CHECK clause.
create policy "invites: token holder can accept"
  on public.workspace_invites for update
  using (
    accepted_at is null
    and expires_at > now()
  )
  with check (
    -- accepted_at must be set (non-null) — the only allowed mutation
    accepted_at is not null
    -- role, email, expires_at must remain unchanged
    and role       = (select wi.role       from public.workspace_invites wi where wi.id = workspace_invites.id)
    and email      = (select wi.email      from public.workspace_invites wi where wi.id = workspace_invites.id)
    and expires_at = (select wi.expires_at from public.workspace_invites wi where wi.id = workspace_invites.id)
  );

-- ---------------------------------------------------------------------------
-- 3. profiles — restrict read to own profile OR workspace peers
--    (prevents cross-tenant enumeration of full_name / avatar_url)
-- ---------------------------------------------------------------------------

drop policy if exists "profiles: anyone can read" on public.profiles;

create policy "profiles: readable by self or workspace peers"
  on public.profiles for select
  using (
    -- Always allow reading your own profile
    id = (select auth.uid())
    or
    -- Allow reading profiles of users who share at least one workspace
    exists (
      select 1
      from public.workspace_members wm_other
      join public.workspace_members wm_self
        on wm_other.workspace_id = wm_self.workspace_id
      where wm_other.user_id = profiles.id
        and wm_self.user_id  = (select auth.uid())
    )
  );
