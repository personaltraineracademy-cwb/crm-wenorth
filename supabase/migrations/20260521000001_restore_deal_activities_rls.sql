-- Restores RLS policies for deal_activities that were dropped in
-- 20260520000002_idempotency_repair.sql without being recreated.
-- Also tightens the notifications INSERT policy to service-role only.

-- ── deal_activities: restore policies ────────────────────────────────────────
create policy "da: workspace members can read"
  on public.deal_activities for select
  using (workspace_id in (select public.my_workspace_ids()));

create policy "da: workspace members can insert"
  on public.deal_activities for insert
  with check (workspace_id in (select public.my_workspace_ids()));

create policy "da: workspace members can update"
  on public.deal_activities for update
  using (workspace_id in (select public.my_workspace_ids()));

create policy "da: workspace members can delete"
  on public.deal_activities for delete
  using (workspace_id in (select public.my_workspace_ids()));

-- ── auth_user_emails: service-role view to batch-fetch emails ────────────────
-- Avoids N+1 getUserById calls in the cron by exposing a queryable view that
-- the service role client can hit with a single .in('id', assigneeIds) call.
create or replace view public.auth_user_emails
  with (security_invoker = false)
as
  select id, email from auth.users;

-- Only the service role can read this view (no RLS needed — security_invoker=false
-- means it runs as the view owner which is the migration role, not the caller).
revoke all on public.auth_user_emails from anon, authenticated;
grant select on public.auth_user_emails to service_role;

-- ── notifications: tighten INSERT to service role only ───────────────────────
-- The original policy used WITH CHECK (true), which allowed any authenticated
-- user to insert notifications for arbitrary user_ids. Replace it with a
-- service-role-only guard so only the cron/webhooks backend can create them.
drop policy if exists "notifications: service role insert" on public.notifications;

create policy "notifications: service role insert"
  on public.notifications for insert
  with check (
    current_setting('request.jwt.claims', true)::jsonb->>'role' = 'service_role'
  );
