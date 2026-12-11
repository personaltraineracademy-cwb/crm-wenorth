-- =============================================================================
-- PipeFlow CRM — Custom Pipelines
-- Migration: 20260516000001_custom_pipelines
--
-- Transforma o pipeline de etapas fixas (enum deal_stage) em funis dinâmicos
-- por workspace. Cada workspace recebe um "Funil Principal" com os 6 estágios
-- originais já migrados. O enum deal_stage é removido ao final.
-- =============================================================================

-- 1. Tabela `pipelines` — um funil pertence a um workspace
create table public.pipelines (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references public.workspaces (id) on delete cascade,
  name          text not null check (char_length(name) between 1 and 100),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index idx_pipelines_workspace_id on public.pipelines (workspace_id);

create trigger set_pipelines_updated_at
  before update on public.pipelines
  for each row execute procedure public.set_updated_at();

alter table public.pipelines force row level security;

create policy "pipelines: workspace members can read"
  on public.pipelines for select
  using (workspace_id in (select public.my_workspace_ids()));

create policy "pipelines: workspace members can insert"
  on public.pipelines for insert
  with check (workspace_id in (select public.my_workspace_ids()));

create policy "pipelines: workspace members can update"
  on public.pipelines for update
  using (workspace_id in (select public.my_workspace_ids()));

create policy "pipelines: workspace members can delete"
  on public.pipelines for delete
  using (workspace_id in (select public.my_workspace_ids()));


-- 2. Tabela `pipeline_stages` — estágios de um funil, com ordem e cor
create table public.pipeline_stages (
  id            uuid primary key default gen_random_uuid(),
  pipeline_id   uuid not null references public.pipelines (id) on delete cascade,
  name          text not null check (char_length(name) between 1 and 100),
  color         text not null default 'slate',
  order_index   integer not null default 0,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index idx_pipeline_stages_pipeline_id on public.pipeline_stages (pipeline_id);

create trigger set_pipeline_stages_updated_at
  before update on public.pipeline_stages
  for each row execute procedure public.set_updated_at();

alter table public.pipeline_stages force row level security;

create policy "pipeline_stages: workspace members can read"
  on public.pipeline_stages for select
  using (
    pipeline_id in (
      select id from public.pipelines
      where workspace_id in (select public.my_workspace_ids())
    )
  );

create policy "pipeline_stages: workspace members can insert"
  on public.pipeline_stages for insert
  with check (
    pipeline_id in (
      select id from public.pipelines
      where workspace_id in (select public.my_workspace_ids())
    )
  );

create policy "pipeline_stages: workspace members can update"
  on public.pipeline_stages for update
  using (
    pipeline_id in (
      select id from public.pipelines
      where workspace_id in (select public.my_workspace_ids())
    )
  );

create policy "pipeline_stages: workspace members can delete"
  on public.pipeline_stages for delete
  using (
    pipeline_id in (
      select id from public.pipelines
      where workspace_id in (select public.my_workspace_ids())
    )
  );


-- 3. Adicionar novas colunas em `deals` (nullable inicialmente para migração)
alter table public.deals
  add column pipeline_id uuid references public.pipelines (id) on delete cascade,
  add column stage_id    uuid references public.pipeline_stages (id) on delete restrict;


-- 4. Migrar dados existentes
--    Para cada workspace: cria um "Funil Principal" com os 6 estágios originais
--    e associa cada deal ao estágio equivalente.
--    Deals cujo stage não bate com nenhum valor conhecido vão para o primeiro estágio.
do $$
declare
  r_workspace        record;
  v_pipeline_id      uuid;
  v_stage_new_lead   uuid;
  v_stage_contacted  uuid;
  v_stage_proposal   uuid;
  v_stage_negotiation uuid;
  v_stage_won        uuid;
  v_stage_lost       uuid;
begin
  for r_workspace in select id from public.workspaces loop

    insert into public.pipelines (workspace_id, name)
    values (r_workspace.id, 'Funil Principal')
    returning id into v_pipeline_id;

    insert into public.pipeline_stages (pipeline_id, name, color, order_index)
    values (v_pipeline_id, 'Novo Lead', 'slate', 0)
    returning id into v_stage_new_lead;

    insert into public.pipeline_stages (pipeline_id, name, color, order_index)
    values (v_pipeline_id, 'Contatado', 'blue', 1)
    returning id into v_stage_contacted;

    insert into public.pipeline_stages (pipeline_id, name, color, order_index)
    values (v_pipeline_id, 'Proposta', 'amber', 2)
    returning id into v_stage_proposal;

    insert into public.pipeline_stages (pipeline_id, name, color, order_index)
    values (v_pipeline_id, 'Negociação', 'indigo', 3)
    returning id into v_stage_negotiation;

    insert into public.pipeline_stages (pipeline_id, name, color, order_index)
    values (v_pipeline_id, 'Ganho', 'emerald', 4)
    returning id into v_stage_won;

    insert into public.pipeline_stages (pipeline_id, name, color, order_index)
    values (v_pipeline_id, 'Perdido', 'rose', 5)
    returning id into v_stage_lost;

    -- Mapear cada deal pelo valor do enum antigo
    update public.deals set pipeline_id = v_pipeline_id, stage_id = v_stage_new_lead
      where workspace_id = r_workspace.id and stage = 'new_lead';

    update public.deals set pipeline_id = v_pipeline_id, stage_id = v_stage_contacted
      where workspace_id = r_workspace.id and stage = 'contacted';

    update public.deals set pipeline_id = v_pipeline_id, stage_id = v_stage_proposal
      where workspace_id = r_workspace.id and stage = 'proposal_sent';

    update public.deals set pipeline_id = v_pipeline_id, stage_id = v_stage_negotiation
      where workspace_id = r_workspace.id and stage = 'negotiation';

    update public.deals set pipeline_id = v_pipeline_id, stage_id = v_stage_won
      where workspace_id = r_workspace.id and stage = 'won';

    update public.deals set pipeline_id = v_pipeline_id, stage_id = v_stage_lost
      where workspace_id = r_workspace.id and stage = 'lost';

    -- Fallback: deals com stage nulo ou valor desconhecido vão para o primeiro estágio
    update public.deals
      set pipeline_id = v_pipeline_id, stage_id = v_stage_new_lead
      where workspace_id = r_workspace.id
        and (pipeline_id is null or stage_id is null);

  end loop;
end;
$$;


-- 5. Tornar as colunas obrigatórias agora que todos os deals foram migrados
alter table public.deals
  alter column pipeline_id set not null,
  alter column stage_id    set not null;


-- 6. Remover coluna e enum antigos
alter table public.deals drop column stage;
drop type public.deal_stage;
