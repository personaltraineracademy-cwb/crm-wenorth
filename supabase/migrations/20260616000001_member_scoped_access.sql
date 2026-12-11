-- =============================================================================
-- PipeFlow CRM — Acesso escopado por papel: admin/dono veem tudo, membro só vê
-- leads/deals/pipelines atribuídos a ele.
-- Migration: 20260616000001_member_scoped_access
--
-- Introduz a tabela pipeline_members (quais membros têm acesso a qual pipeline)
-- e reescreve as policies de leads/deals/pipelines/pipeline_stages e tabelas
-- dependentes para que:
--   - admin: acesso total a todos os leads, deals e pipelines do workspace
--   - member: só leads/deals onde owner_id = ele mesmo, e só pipelines/estágios
--     em que foi explicitamente incluído via pipeline_members
-- Reatribuição de owner_id (leads/deals) continua restrita a admins.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- TABELA: pipeline_members
-- ---------------------------------------------------------------------------

create table if not exists public.pipeline_members (
  pipeline_id  uuid not null references public.pipelines(id) on delete cascade,
  user_id      uuid not null references auth.users(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  created_at   timestamptz not null default now(),
  primary key (pipeline_id, user_id)
);

create index if not exists pipeline_members_user_id_idx      on public.pipeline_members(user_id);
create index if not exists pipeline_members_workspace_id_idx on public.pipeline_members(workspace_id);

-- Backfill: todo membro atual mantém acesso a todo pipeline atual do seu
-- workspace, para não quebrar nada em produção. Admin ajusta a partir daqui.
insert into public.pipeline_members (pipeline_id, user_id, workspace_id)
select p.id, wm.user_id, p.workspace_id
from public.pipelines p
join public.workspace_members wm on wm.workspace_id = p.workspace_id
on conflict (pipeline_id, user_id) do nothing;

alter table public.pipeline_members enable row level security;

drop policy if exists "pipeline_members: workspace members can read" on public.pipeline_members;
drop policy if exists "pipeline_members: admins can insert"          on public.pipeline_members;
drop policy if exists "pipeline_members: admins can delete"          on public.pipeline_members;

-- ---------------------------------------------------------------------------
-- FUNÇÕES HELPER
-- ---------------------------------------------------------------------------

create or replace function public.is_workspace_admin(p_workspace_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.workspace_members
    where workspace_id = p_workspace_id
      and user_id = (select auth.uid())
      and role = 'admin'
  );
$$;

create or replace function public.my_pipeline_ids()
returns setof uuid
language sql
stable
security definer
set search_path = public
as $$
  select pipeline_id
  from public.pipeline_members
  where user_id = (select auth.uid());
$$;

create or replace function public.can_access_lead(p_workspace_id uuid, p_owner_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    p_workspace_id = any(array(select public.my_workspace_ids()))
    and (
      public.is_workspace_admin(p_workspace_id)
      or p_owner_id = (select auth.uid())
    );
$$;

create or replace function public.can_access_pipeline(p_workspace_id uuid, p_pipeline_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    p_workspace_id = any(array(select public.my_workspace_ids()))
    and (
      public.is_workspace_admin(p_workspace_id)
      or p_pipeline_id = any(array(select public.my_pipeline_ids()))
    );
$$;

create or replace function public.can_access_deal(p_workspace_id uuid, p_owner_id uuid, p_pipeline_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    p_workspace_id = any(array(select public.my_workspace_ids()))
    and (
      public.is_workspace_admin(p_workspace_id)
      or (
        p_owner_id = (select auth.uid())
        and p_pipeline_id = any(array(select public.my_pipeline_ids()))
      )
    );
$$;

-- ---------------------------------------------------------------------------
-- PIPELINE_MEMBERS — policies (depende das funções acima)
-- ---------------------------------------------------------------------------

create policy "pipeline_members: workspace members can read"
  on public.pipeline_members for select
  using (workspace_id = any(array(select public.my_workspace_ids())));

create policy "pipeline_members: admins can insert"
  on public.pipeline_members for insert
  with check (public.is_workspace_admin(workspace_id));

create policy "pipeline_members: admins can delete"
  on public.pipeline_members for delete
  using (public.is_workspace_admin(workspace_id));

-- ---------------------------------------------------------------------------
-- LEADS
-- ---------------------------------------------------------------------------

drop policy if exists "leads: workspace members can read"   on public.leads;
drop policy if exists "leads: workspace members can insert" on public.leads;
drop policy if exists "leads: workspace members can update" on public.leads;
drop policy if exists "leads: workspace members can delete" on public.leads;

create policy "leads: read own or admin all"
  on public.leads for select
  using (public.can_access_lead(workspace_id, owner_id));

create policy "leads: insert own or admin any"
  on public.leads for insert
  with check (
    workspace_id = any(array(select public.my_workspace_ids()))
    and (
      public.is_workspace_admin(workspace_id)
      or owner_id = (select auth.uid())
    )
  );

create policy "leads: update own or admin any"
  on public.leads for update
  using (public.can_access_lead(workspace_id, owner_id))
  with check (
    workspace_id = any(array(select public.my_workspace_ids()))
    and (
      public.is_workspace_admin(workspace_id)
      or owner_id = (select auth.uid())
    )
  );

create policy "leads: delete own or admin any"
  on public.leads for delete
  using (public.can_access_lead(workspace_id, owner_id));

-- ---------------------------------------------------------------------------
-- DEALS
-- ---------------------------------------------------------------------------

drop policy if exists "deals: workspace members can read"   on public.deals;
drop policy if exists "deals: workspace members can insert" on public.deals;
drop policy if exists "deals: workspace members can update" on public.deals;
drop policy if exists "deals: workspace members can delete" on public.deals;

create policy "deals: read own+pipeline or admin all"
  on public.deals for select
  using (public.can_access_deal(workspace_id, owner_id, pipeline_id));

create policy "deals: insert own+pipeline or admin any"
  on public.deals for insert
  with check (
    workspace_id = any(array(select public.my_workspace_ids()))
    and (
      public.is_workspace_admin(workspace_id)
      or (
        owner_id = (select auth.uid())
        and pipeline_id = any(array(select public.my_pipeline_ids()))
      )
    )
  );

create policy "deals: update own+pipeline or admin any"
  on public.deals for update
  using (public.can_access_deal(workspace_id, owner_id, pipeline_id))
  with check (
    workspace_id = any(array(select public.my_workspace_ids()))
    and (
      public.is_workspace_admin(workspace_id)
      or (
        owner_id = (select auth.uid())
        and pipeline_id = any(array(select public.my_pipeline_ids()))
      )
    )
  );

create policy "deals: delete own+pipeline or admin all"
  on public.deals for delete
  using (public.can_access_deal(workspace_id, owner_id, pipeline_id));

-- ---------------------------------------------------------------------------
-- ACTIVITIES (timeline do lead)
-- ---------------------------------------------------------------------------

drop policy if exists "activities: workspace members can read"   on public.activities;
drop policy if exists "activities: workspace members can insert" on public.activities;
drop policy if exists "activities: workspace members can update" on public.activities;
drop policy if exists "activities: workspace members can delete" on public.activities;

create policy "activities: read if lead accessible"
  on public.activities for select
  using (
    exists (
      select 1 from public.leads l
      where l.id = activities.lead_id
        and public.can_access_lead(l.workspace_id, l.owner_id)
    )
  );

create policy "activities: insert if lead accessible"
  on public.activities for insert
  with check (
    workspace_id = any(array(select public.my_workspace_ids()))
    and author_id = (select auth.uid())
    and exists (
      select 1 from public.leads l
      where l.id = activities.lead_id
        and public.can_access_lead(l.workspace_id, l.owner_id)
    )
  );

create policy "activities: update if lead accessible"
  on public.activities for update
  using (
    exists (
      select 1 from public.leads l
      where l.id = activities.lead_id
        and public.can_access_lead(l.workspace_id, l.owner_id)
    )
  );

create policy "activities: delete if lead accessible"
  on public.activities for delete
  using (
    exists (
      select 1 from public.leads l
      where l.id = activities.lead_id
        and public.can_access_lead(l.workspace_id, l.owner_id)
    )
  );

-- ---------------------------------------------------------------------------
-- PIPELINES
-- ---------------------------------------------------------------------------

drop policy if exists "pipelines: workspace members can read"   on public.pipelines;
drop policy if exists "pipelines: workspace members can insert" on public.pipelines;
drop policy if exists "pipelines: workspace members can update" on public.pipelines;
drop policy if exists "pipelines: workspace members can delete" on public.pipelines;

create policy "pipelines: read assigned or admin all"
  on public.pipelines for select
  using (public.can_access_pipeline(workspace_id, id));

create policy "pipelines: admins can insert"
  on public.pipelines for insert
  with check (public.is_workspace_admin(workspace_id));

create policy "pipelines: admins can update"
  on public.pipelines for update
  using (public.is_workspace_admin(workspace_id));

create policy "pipelines: admins can delete"
  on public.pipelines for delete
  using (public.is_workspace_admin(workspace_id));

-- ---------------------------------------------------------------------------
-- PIPELINE STAGES
-- ---------------------------------------------------------------------------

drop policy if exists "pipeline_stages: workspace members can read"   on public.pipeline_stages;
drop policy if exists "pipeline_stages: workspace members can insert" on public.pipeline_stages;
drop policy if exists "pipeline_stages: workspace members can update" on public.pipeline_stages;
drop policy if exists "pipeline_stages: workspace members can delete" on public.pipeline_stages;

create policy "pipeline_stages: read if pipeline accessible"
  on public.pipeline_stages for select
  using (
    exists (
      select 1 from public.pipelines p
      where p.id = pipeline_stages.pipeline_id
        and public.can_access_pipeline(p.workspace_id, p.id)
    )
  );

create policy "pipeline_stages: admins can insert"
  on public.pipeline_stages for insert
  with check (
    exists (
      select 1 from public.pipelines p
      where p.id = pipeline_stages.pipeline_id
        and public.is_workspace_admin(p.workspace_id)
    )
  );

create policy "pipeline_stages: admins can update"
  on public.pipeline_stages for update
  using (
    exists (
      select 1 from public.pipelines p
      where p.id = pipeline_stages.pipeline_id
        and public.is_workspace_admin(p.workspace_id)
    )
  );

create policy "pipeline_stages: admins can delete"
  on public.pipeline_stages for delete
  using (
    exists (
      select 1 from public.pipelines p
      where p.id = pipeline_stages.pipeline_id
        and public.is_workspace_admin(p.workspace_id)
    )
  );

-- ---------------------------------------------------------------------------
-- DEAL TAGS
-- ---------------------------------------------------------------------------

drop policy if exists "deal_tags: workspace members can read"   on public.deal_tags;
drop policy if exists "deal_tags: workspace members can insert" on public.deal_tags;
drop policy if exists "deal_tags: workspace members can update" on public.deal_tags;
drop policy if exists "deal_tags: workspace members can delete" on public.deal_tags;

create policy "deal_tags: read if deal accessible"
  on public.deal_tags for select
  using (
    exists (
      select 1 from public.deals d
      where d.id = deal_tags.deal_id
        and public.can_access_deal(d.workspace_id, d.owner_id, d.pipeline_id)
    )
  );

create policy "deal_tags: insert if deal accessible"
  on public.deal_tags for insert
  with check (
    exists (
      select 1 from public.deals d
      where d.id = deal_tags.deal_id
        and public.can_access_deal(d.workspace_id, d.owner_id, d.pipeline_id)
    )
  );

create policy "deal_tags: update if deal accessible"
  on public.deal_tags for update
  using (
    exists (
      select 1 from public.deals d
      where d.id = deal_tags.deal_id
        and public.can_access_deal(d.workspace_id, d.owner_id, d.pipeline_id)
    )
  );

create policy "deal_tags: delete if deal accessible"
  on public.deal_tags for delete
  using (
    exists (
      select 1 from public.deals d
      where d.id = deal_tags.deal_id
        and public.can_access_deal(d.workspace_id, d.owner_id, d.pipeline_id)
    )
  );

-- ---------------------------------------------------------------------------
-- DEAL HISTORY (auditoria)
-- ---------------------------------------------------------------------------

drop policy if exists "dh: workspace members can read"   on public.deal_history;
drop policy if exists "dh: workspace members can insert" on public.deal_history;
drop policy if exists "dh: workspace members can update" on public.deal_history;
drop policy if exists "dh: workspace members can delete" on public.deal_history;

create policy "dh: read if deal accessible"
  on public.deal_history for select
  using (
    exists (
      select 1 from public.deals d
      where d.id = deal_history.deal_id
        and public.can_access_deal(d.workspace_id, d.owner_id, d.pipeline_id)
    )
  );

create policy "dh: insert if deal accessible"
  on public.deal_history for insert
  with check (
    exists (
      select 1 from public.deals d
      where d.id = deal_history.deal_id
        and public.can_access_deal(d.workspace_id, d.owner_id, d.pipeline_id)
    )
  );

create policy "dh: update if deal accessible"
  on public.deal_history for update
  using (
    exists (
      select 1 from public.deals d
      where d.id = deal_history.deal_id
        and public.can_access_deal(d.workspace_id, d.owner_id, d.pipeline_id)
    )
  );

create policy "dh: delete if deal accessible"
  on public.deal_history for delete
  using (
    exists (
      select 1 from public.deals d
      where d.id = deal_history.deal_id
        and public.can_access_deal(d.workspace_id, d.owner_id, d.pipeline_id)
    )
  );

-- ---------------------------------------------------------------------------
-- DEAL ACTIVITIES (tarefas/playbook do negócio)
-- ---------------------------------------------------------------------------

drop policy if exists "da: workspace members can read"   on public.deal_activities;
drop policy if exists "da: workspace members can insert" on public.deal_activities;
drop policy if exists "da: workspace members can update" on public.deal_activities;
drop policy if exists "da: workspace members can delete" on public.deal_activities;

create policy "da: read if deal accessible"
  on public.deal_activities for select
  using (
    exists (
      select 1 from public.deals d
      where d.id = deal_activities.deal_id
        and public.can_access_deal(d.workspace_id, d.owner_id, d.pipeline_id)
    )
  );

create policy "da: insert if deal accessible"
  on public.deal_activities for insert
  with check (
    exists (
      select 1 from public.deals d
      where d.id = deal_activities.deal_id
        and public.can_access_deal(d.workspace_id, d.owner_id, d.pipeline_id)
    )
  );

create policy "da: update if deal accessible"
  on public.deal_activities for update
  using (
    exists (
      select 1 from public.deals d
      where d.id = deal_activities.deal_id
        and public.can_access_deal(d.workspace_id, d.owner_id, d.pipeline_id)
    )
  );

create policy "da: delete if deal accessible"
  on public.deal_activities for delete
  using (
    exists (
      select 1 from public.deals d
      where d.id = deal_activities.deal_id
        and public.can_access_deal(d.workspace_id, d.owner_id, d.pipeline_id)
    )
  );

-- ---------------------------------------------------------------------------
-- PIPELINE STAGE ACTIVITIES (templates de playbook por estágio)
-- Leitura segue visibilidade do pipeline; escrita é admin-only (config global).
-- ---------------------------------------------------------------------------

drop policy if exists "psa: workspace members can read"   on public.pipeline_stage_activities;
drop policy if exists "psa: workspace members can insert" on public.pipeline_stage_activities;
drop policy if exists "psa: workspace members can update" on public.pipeline_stage_activities;
drop policy if exists "psa: workspace members can delete" on public.pipeline_stage_activities;

create policy "psa: read if stage pipeline accessible"
  on public.pipeline_stage_activities for select
  using (
    exists (
      select 1 from public.pipeline_stages ps
      join public.pipelines p on p.id = ps.pipeline_id
      where ps.id = pipeline_stage_activities.stage_id
        and public.can_access_pipeline(p.workspace_id, p.id)
    )
  );

create policy "psa: admins can insert"
  on public.pipeline_stage_activities for insert
  with check (public.is_workspace_admin(workspace_id));

create policy "psa: admins can update"
  on public.pipeline_stage_activities for update
  using (public.is_workspace_admin(workspace_id));

create policy "psa: admins can delete"
  on public.pipeline_stage_activities for delete
  using (public.is_workspace_admin(workspace_id));
