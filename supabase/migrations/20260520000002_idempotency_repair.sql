-- Idempotency repair: allows `supabase db reset` to run cleanly.
-- Drops all policies from migrations that were created without DROP IF EXISTS,
-- and wraps enum creation in DO blocks so duplicates are silently skipped.
-- This migration is safe to run multiple times.

-- ── Enums (initial_schema + playbook_engine + clint_crm_structure) ───────────
do $$ begin
  create type public.workspace_plan as enum ('free', 'pro');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.member_role as enum ('admin', 'member');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.lead_status as enum ('new', 'contacted', 'proposal', 'negotiation', 'won', 'lost');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.activity_type as enum ('call', 'email', 'meeting', 'note');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.playbook_activity_type as enum (
    'call', 'email', 'whatsapp', 'instagram', 'meeting', 'task', 'social', 'proposal', 'closure'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.deal_history_event as enum (
    'stage_change', 'activity_completed', 'status_change', 'owner_change',
    'note_added', 'contact_updated', 'company_updated', 'field_updated',
    'deal_created', 'playbook_applied', 'activity_created', 'activity_updated'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.custom_field_type as enum (
    'text', 'number', 'monetary', 'date', 'datetime', 'phone',
    'email', 'url', 'select', 'multi_select', 'textarea', 'checkbox'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.custom_field_entity as enum ('contact', 'company', 'deal');
exception when duplicate_object then null; end $$;

-- ── Policies: initial_schema ─────────────────────────────────────────────────
drop policy if exists "profiles: anyone can read"              on public.profiles;
drop policy if exists "profiles: owner can update"             on public.profiles;
drop policy if exists "workspaces: members can read"           on public.workspaces;
drop policy if exists "workspaces: authenticated can create"   on public.workspaces;
drop policy if exists "workspaces: admins can update"          on public.workspaces;
drop policy if exists "workspaces: owner can delete"           on public.workspaces;
drop policy if exists "workspace_members: members can read"              on public.workspace_members;
drop policy if exists "workspace_members: admins can insert"             on public.workspace_members;
drop policy if exists "workspace_members: admins can update"             on public.workspace_members;
drop policy if exists "workspace_members: admins can remove or self-leave" on public.workspace_members;
drop policy if exists "leads: workspace members can read"    on public.leads;
drop policy if exists "leads: workspace members can insert"  on public.leads;
drop policy if exists "leads: workspace members can update"  on public.leads;
drop policy if exists "leads: workspace members can delete"  on public.leads;
drop policy if exists "deals: workspace members can read"    on public.deals;
drop policy if exists "deals: workspace members can insert"  on public.deals;
drop policy if exists "deals: workspace members can update"  on public.deals;
drop policy if exists "deals: workspace members can delete"  on public.deals;
drop policy if exists "activities: workspace members can read"    on public.activities;
drop policy if exists "activities: workspace members can insert"  on public.activities;
drop policy if exists "activities: workspace members can update"  on public.activities;
drop policy if exists "activities: workspace members can delete"  on public.activities;
drop policy if exists "invites: admins can read"           on public.workspace_invites;
drop policy if exists "invites: admins can insert"         on public.workspace_invites;
drop policy if exists "invites: admins can delete"         on public.workspace_invites;
drop policy if exists "invites: anyone can update (accept)" on public.workspace_invites;
drop policy if exists "invites: public read by token"      on public.workspace_invites;

-- ── Policies: custom_pipelines ───────────────────────────────────────────────
drop policy if exists "pipelines: workspace members can read"    on public.pipelines;
drop policy if exists "pipelines: workspace members can insert"  on public.pipelines;
drop policy if exists "pipelines: workspace members can update"  on public.pipelines;
drop policy if exists "pipelines: workspace members can delete"  on public.pipelines;
drop policy if exists "pipeline_stages: workspace members can read"    on public.pipeline_stages;
drop policy if exists "pipeline_stages: workspace members can insert"  on public.pipeline_stages;
drop policy if exists "pipeline_stages: workspace members can update"  on public.pipeline_stages;
drop policy if exists "pipeline_stages: workspace members can delete"  on public.pipeline_stages;

-- ── Policies: playbook_engine ────────────────────────────────────────────────
drop policy if exists "tags: workspace members can read"    on public.tags;
drop policy if exists "tags: workspace members can insert"  on public.tags;
drop policy if exists "tags: workspace members can update"  on public.tags;
drop policy if exists "tags: workspace members can delete"  on public.tags;
drop policy if exists "deal_tags: workspace members can read"    on public.deal_tags;
drop policy if exists "deal_tags: workspace members can insert"  on public.deal_tags;
drop policy if exists "deal_tags: workspace members can update"  on public.deal_tags;
drop policy if exists "deal_tags: workspace members can delete"  on public.deal_tags;
drop policy if exists "psa: workspace members can read"    on public.pipeline_stage_activities;
drop policy if exists "psa: workspace members can insert"  on public.pipeline_stage_activities;
drop policy if exists "psa: workspace members can update"  on public.pipeline_stage_activities;
drop policy if exists "psa: workspace members can delete"  on public.pipeline_stage_activities;
drop policy if exists "da: workspace members can read"    on public.deal_activities;
drop policy if exists "da: workspace members can insert"  on public.deal_activities;
drop policy if exists "da: workspace members can update"  on public.deal_activities;
drop policy if exists "da: workspace members can delete"  on public.deal_activities;
drop policy if exists "dh: workspace members can read"    on public.deal_history;
drop policy if exists "dh: workspace members can insert"  on public.deal_history;
drop policy if exists "dh: workspace members can update"  on public.deal_history;
drop policy if exists "dh: workspace members can delete"  on public.deal_history;

-- ── Policies: api_and_webhooks ───────────────────────────────────────────────
drop policy if exists "api_tokens: workspace members can select"  on public.api_tokens;
drop policy if exists "api_tokens: workspace members can insert"  on public.api_tokens;
drop policy if exists "api_tokens: workspace members can update"  on public.api_tokens;
drop policy if exists "api_tokens: workspace members can delete"  on public.api_tokens;
drop policy if exists "webhook_subscriptions: workspace members can select"  on public.webhook_subscriptions;
drop policy if exists "webhook_subscriptions: workspace members can insert"  on public.webhook_subscriptions;
drop policy if exists "webhook_subscriptions: workspace members can update"  on public.webhook_subscriptions;
drop policy if exists "webhook_subscriptions: workspace members can delete"  on public.webhook_subscriptions;
drop policy if exists "webhook_delivery_logs: workspace members can select via webhook" on public.webhook_delivery_logs;
drop policy if exists "inbound_webhooks: workspace members can select"  on public.inbound_webhooks;
drop policy if exists "inbound_webhooks: workspace members can insert"  on public.inbound_webhooks;
drop policy if exists "inbound_webhooks: workspace members can update"  on public.inbound_webhooks;
drop policy if exists "inbound_webhooks: workspace members can delete"  on public.inbound_webhooks;
