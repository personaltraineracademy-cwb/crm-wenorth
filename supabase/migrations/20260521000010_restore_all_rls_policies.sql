-- =============================================================================
-- PipeFlow CRM — Restauração completa de todas as políticas RLS
-- Migration: 20260521000010_restore_all_rls_policies
--
-- A migração 20260520000002_idempotency_repair.sql removeu todas as políticas
-- RLS sem recriar. Isso faz com que workspace_members, leads, deals, pipelines,
-- pipeline_stages, etc. não retornem nenhum dado para usuários autenticados.
-- Esta migração corrige isso de forma idempotente.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- PROFILES
-- ---------------------------------------------------------------------------

drop policy if exists "profiles: readable by self or workspace peers" on public.profiles;
drop policy if exists "profiles: owner can update"                    on public.profiles;

create policy "profiles: readable by self or workspace peers"
  on public.profiles for select
  using (
    id = (select auth.uid())
    or exists (
      select 1
      from public.workspace_members wm_other
      join public.workspace_members wm_self
        on wm_other.workspace_id = wm_self.workspace_id
      where wm_other.user_id = profiles.id
        and wm_self.user_id  = (select auth.uid())
    )
  );

create policy "profiles: owner can update"
  on public.profiles for update
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- WORKSPACES
-- ---------------------------------------------------------------------------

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

-- ---------------------------------------------------------------------------
-- WORKSPACE MEMBERS
-- ---------------------------------------------------------------------------

drop policy if exists "workspace_members: members can read"                    on public.workspace_members;
drop policy if exists "workspace_members: owner bootstrap or admin invite"     on public.workspace_members;
drop policy if exists "workspace_members: admins can update"                   on public.workspace_members;
drop policy if exists "workspace_members: admins can remove or self-leave"     on public.workspace_members;

create policy "workspace_members: members can read"
  on public.workspace_members for select
  using (workspace_id = any(array(select public.my_workspace_ids())));

create policy "workspace_members: owner bootstrap or admin invite"
  on public.workspace_members for insert
  with check (
    (
      user_id = (select auth.uid())
      and exists (
        select 1 from public.workspaces
        where id = workspace_members.workspace_id
          and owner_id = (select auth.uid())
      )
    )
    or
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

-- ---------------------------------------------------------------------------
-- LEADS
-- ---------------------------------------------------------------------------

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

-- ---------------------------------------------------------------------------
-- DEALS
-- ---------------------------------------------------------------------------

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

-- ---------------------------------------------------------------------------
-- ACTIVITIES (table `activities` — lead-level)
-- ---------------------------------------------------------------------------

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

-- ---------------------------------------------------------------------------
-- PIPELINES
-- ---------------------------------------------------------------------------

drop policy if exists "pipelines: workspace members can read"   on public.pipelines;
drop policy if exists "pipelines: workspace members can insert" on public.pipelines;
drop policy if exists "pipelines: workspace members can update" on public.pipelines;
drop policy if exists "pipelines: workspace members can delete" on public.pipelines;

create policy "pipelines: workspace members can read"
  on public.pipelines for select
  using (workspace_id = any(array(select public.my_workspace_ids())));

create policy "pipelines: workspace members can insert"
  on public.pipelines for insert
  with check (workspace_id = any(array(select public.my_workspace_ids())));

create policy "pipelines: workspace members can update"
  on public.pipelines for update
  using (workspace_id = any(array(select public.my_workspace_ids())));

create policy "pipelines: workspace members can delete"
  on public.pipelines for delete
  using (workspace_id = any(array(select public.my_workspace_ids())));

-- ---------------------------------------------------------------------------
-- PIPELINE STAGES
-- ---------------------------------------------------------------------------

drop policy if exists "pipeline_stages: workspace members can read"   on public.pipeline_stages;
drop policy if exists "pipeline_stages: workspace members can insert" on public.pipeline_stages;
drop policy if exists "pipeline_stages: workspace members can update" on public.pipeline_stages;
drop policy if exists "pipeline_stages: workspace members can delete" on public.pipeline_stages;

create policy "pipeline_stages: workspace members can read"
  on public.pipeline_stages for select
  using (
    pipeline_id in (
      select id from public.pipelines
      where workspace_id = any(array(select public.my_workspace_ids()))
    )
  );

create policy "pipeline_stages: workspace members can insert"
  on public.pipeline_stages for insert
  with check (
    pipeline_id in (
      select id from public.pipelines
      where workspace_id = any(array(select public.my_workspace_ids()))
    )
  );

create policy "pipeline_stages: workspace members can update"
  on public.pipeline_stages for update
  using (
    pipeline_id in (
      select id from public.pipelines
      where workspace_id = any(array(select public.my_workspace_ids()))
    )
  );

create policy "pipeline_stages: workspace members can delete"
  on public.pipeline_stages for delete
  using (
    pipeline_id in (
      select id from public.pipelines
      where workspace_id = any(array(select public.my_workspace_ids()))
    )
  );

-- ---------------------------------------------------------------------------
-- WORKSPACE INVITES
-- ---------------------------------------------------------------------------

drop policy if exists "invites: admins can insert"            on public.workspace_invites;
drop policy if exists "invites: admins can read"              on public.workspace_invites;
drop policy if exists "invites: admins can delete"            on public.workspace_invites;
drop policy if exists "invites: token holder can accept"      on public.workspace_invites;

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

create policy "invites: token holder can accept"
  on public.workspace_invites for update
  using (
    (select auth.uid()) is not null
    and accepted_at is null
    and expires_at > now()
  )
  with check (
    accepted_at is not null
    and role       = (select wi.role       from public.workspace_invites wi where wi.id = workspace_invites.id)
    and email      = (select wi.email      from public.workspace_invites wi where wi.id = workspace_invites.id)
    and expires_at = (select wi.expires_at from public.workspace_invites wi where wi.id = workspace_invites.id)
  );

-- ---------------------------------------------------------------------------
-- TAGS
-- ---------------------------------------------------------------------------

drop policy if exists "tags: workspace members can read"   on public.tags;
drop policy if exists "tags: workspace members can insert" on public.tags;
drop policy if exists "tags: workspace members can update" on public.tags;
drop policy if exists "tags: workspace members can delete" on public.tags;

create policy "tags: workspace members can read"
  on public.tags for select
  using (workspace_id = any(array(select public.my_workspace_ids())));

create policy "tags: workspace members can insert"
  on public.tags for insert
  with check (workspace_id = any(array(select public.my_workspace_ids())));

create policy "tags: workspace members can update"
  on public.tags for update
  using (workspace_id = any(array(select public.my_workspace_ids())));

create policy "tags: workspace members can delete"
  on public.tags for delete
  using (workspace_id = any(array(select public.my_workspace_ids())));

-- ---------------------------------------------------------------------------
-- DEAL TAGS
-- ---------------------------------------------------------------------------

drop policy if exists "deal_tags: workspace members can read"   on public.deal_tags;
drop policy if exists "deal_tags: workspace members can insert" on public.deal_tags;
drop policy if exists "deal_tags: workspace members can update" on public.deal_tags;
drop policy if exists "deal_tags: workspace members can delete" on public.deal_tags;

create policy "deal_tags: workspace members can read"
  on public.deal_tags for select
  using (
    deal_id in (
      select id from public.deals
      where workspace_id = any(array(select public.my_workspace_ids()))
    )
  );

create policy "deal_tags: workspace members can insert"
  on public.deal_tags for insert
  with check (
    deal_id in (
      select id from public.deals
      where workspace_id = any(array(select public.my_workspace_ids()))
    )
  );

create policy "deal_tags: workspace members can update"
  on public.deal_tags for update
  using (
    deal_id in (
      select id from public.deals
      where workspace_id = any(array(select public.my_workspace_ids()))
    )
  );

create policy "deal_tags: workspace members can delete"
  on public.deal_tags for delete
  using (
    deal_id in (
      select id from public.deals
      where workspace_id = any(array(select public.my_workspace_ids()))
    )
  );

-- ---------------------------------------------------------------------------
-- PIPELINE STAGE ACTIVITIES (playbook)
-- ---------------------------------------------------------------------------

drop policy if exists "psa: workspace members can read"   on public.pipeline_stage_activities;
drop policy if exists "psa: workspace members can insert" on public.pipeline_stage_activities;
drop policy if exists "psa: workspace members can update" on public.pipeline_stage_activities;
drop policy if exists "psa: workspace members can delete" on public.pipeline_stage_activities;

create policy "psa: workspace members can read"
  on public.pipeline_stage_activities for select
  using (workspace_id = any(array(select public.my_workspace_ids())));

create policy "psa: workspace members can insert"
  on public.pipeline_stage_activities for insert
  with check (workspace_id = any(array(select public.my_workspace_ids())));

create policy "psa: workspace members can update"
  on public.pipeline_stage_activities for update
  using (workspace_id = any(array(select public.my_workspace_ids())));

create policy "psa: workspace members can delete"
  on public.pipeline_stage_activities for delete
  using (workspace_id = any(array(select public.my_workspace_ids())));

-- ---------------------------------------------------------------------------
-- DEAL HISTORY
-- ---------------------------------------------------------------------------

drop policy if exists "dh: workspace members can read"   on public.deal_history;
drop policy if exists "dh: workspace members can insert" on public.deal_history;
drop policy if exists "dh: workspace members can update" on public.deal_history;
drop policy if exists "dh: workspace members can delete" on public.deal_history;

create policy "dh: workspace members can read"
  on public.deal_history for select
  using (workspace_id = any(array(select public.my_workspace_ids())));

create policy "dh: workspace members can insert"
  on public.deal_history for insert
  with check (workspace_id = any(array(select public.my_workspace_ids())));

create policy "dh: workspace members can update"
  on public.deal_history for update
  using (workspace_id = any(array(select public.my_workspace_ids())));

create policy "dh: workspace members can delete"
  on public.deal_history for delete
  using (workspace_id = any(array(select public.my_workspace_ids())));

-- ---------------------------------------------------------------------------
-- API TOKENS
-- ---------------------------------------------------------------------------

drop policy if exists "api_tokens: workspace members can select" on public.api_tokens;
drop policy if exists "api_tokens: workspace members can insert" on public.api_tokens;
drop policy if exists "api_tokens: workspace members can update" on public.api_tokens;
drop policy if exists "api_tokens: workspace members can delete" on public.api_tokens;

create policy "api_tokens: workspace members can select"
  on public.api_tokens for select
  using (workspace_id = any(array(select public.my_workspace_ids())));

create policy "api_tokens: workspace members can insert"
  on public.api_tokens for insert
  with check (workspace_id = any(array(select public.my_workspace_ids())));

create policy "api_tokens: workspace members can update"
  on public.api_tokens for update
  using (workspace_id = any(array(select public.my_workspace_ids())));

create policy "api_tokens: workspace members can delete"
  on public.api_tokens for delete
  using (workspace_id = any(array(select public.my_workspace_ids())));

-- ---------------------------------------------------------------------------
-- WEBHOOK SUBSCRIPTIONS
-- ---------------------------------------------------------------------------

drop policy if exists "webhook_subscriptions: workspace members can select" on public.webhook_subscriptions;
drop policy if exists "webhook_subscriptions: workspace members can insert" on public.webhook_subscriptions;
drop policy if exists "webhook_subscriptions: workspace members can update" on public.webhook_subscriptions;
drop policy if exists "webhook_subscriptions: workspace members can delete" on public.webhook_subscriptions;

create policy "webhook_subscriptions: workspace members can select"
  on public.webhook_subscriptions for select
  using (workspace_id = any(array(select public.my_workspace_ids())));

create policy "webhook_subscriptions: workspace members can insert"
  on public.webhook_subscriptions for insert
  with check (workspace_id = any(array(select public.my_workspace_ids())));

create policy "webhook_subscriptions: workspace members can update"
  on public.webhook_subscriptions for update
  using (workspace_id = any(array(select public.my_workspace_ids())));

create policy "webhook_subscriptions: workspace members can delete"
  on public.webhook_subscriptions for delete
  using (workspace_id = any(array(select public.my_workspace_ids())));

-- ---------------------------------------------------------------------------
-- INBOUND WEBHOOKS
-- ---------------------------------------------------------------------------

drop policy if exists "inbound_webhooks: workspace members can select" on public.inbound_webhooks;
drop policy if exists "inbound_webhooks: workspace members can insert" on public.inbound_webhooks;
drop policy if exists "inbound_webhooks: workspace members can update" on public.inbound_webhooks;
drop policy if exists "inbound_webhooks: workspace members can delete" on public.inbound_webhooks;

create policy "inbound_webhooks: workspace members can select"
  on public.inbound_webhooks for select
  using (workspace_id = any(array(select public.my_workspace_ids())));

create policy "inbound_webhooks: workspace members can insert"
  on public.inbound_webhooks for insert
  with check (workspace_id = any(array(select public.my_workspace_ids())));

create policy "inbound_webhooks: workspace members can update"
  on public.inbound_webhooks for update
  using (workspace_id = any(array(select public.my_workspace_ids())));

create policy "inbound_webhooks: workspace members can delete"
  on public.inbound_webhooks for delete
  using (workspace_id = any(array(select public.my_workspace_ids())));
