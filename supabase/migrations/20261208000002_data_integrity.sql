-- =============================================================================
-- Auditoria 2026-12 (2/3): integridade dos dados
--
-- O que esta migração garante, para qualquer caminho (tela, API, webhook, SQL):
--   1. Status do negócio = papel da etapa (aberto, ganho, perdido), sempre.
--      Mudar a etapa ajusta o status; mudar o status move para a etapa certa.
--   2. deals.closed_at: data real do fechamento (ganho ou perdido).
--   3. Negócio, etapa, funil, lead, empresa, etiqueta e conversa são sempre do
--      MESMO workspace. Responsável é sempre membro do workspace.
--   4. O dono do workspace não pode ser removido nem rebaixado; quando um membro
--      sai, o que era dele passa para o dono do workspace.
--   5. Uma etiqueta por nome e um convite pendente por e-mail em cada workspace.
--   6. Valores negativos e textos inválidos são recusados.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Data de fechamento
-- -----------------------------------------------------------------------------
alter table public.deals add column if not exists closed_at timestamptz;
comment on column public.deals.closed_at is
  'Quando o negócio foi ganho ou perdido. Nulo enquanto aberto. Mantido pelo gatilho deals_sync_stage_status.';

-- -----------------------------------------------------------------------------
-- 2. Conserto dos dados que já existem (antes de ligar as travas)
-- -----------------------------------------------------------------------------
-- 2a. Negócio com etapa de outro funil do mesmo workspace: o funil segue a etapa.
update public.deals d
set pipeline_id = s.pipeline_id
from public.pipeline_stages s
join public.pipelines p on p.id = s.pipeline_id
where s.id = d.stage_id
  and d.pipeline_id is distinct from s.pipeline_id
  and p.workspace_id = d.workspace_id;

-- 2b. Negócio já marcado como ganho/perdido fora da etapa final: preserva o
--     resultado e leva para a etapa final do funil (mesma regra da 20260521000002).
with terminal_stages as (
  select
    pipeline_id,
    (array_agg(id order by order_index asc) filter (where status_kind = 'won'))[1]  as won_stage_id,
    (array_agg(id order by order_index asc) filter (where status_kind = 'lost'))[1] as lost_stage_id
  from public.pipeline_stages
  group by pipeline_id
)
update public.deals d
set stage_id = case
  when d.status = 'won'  then ts.won_stage_id
  when d.status = 'lost' then ts.lost_stage_id
end
from terminal_stages ts
where d.pipeline_id = ts.pipeline_id
  and (
    (d.status = 'won'  and ts.won_stage_id  is not null and d.stage_id is distinct from ts.won_stage_id)
    or (d.status = 'lost' and ts.lost_stage_id is not null and d.stage_id is distinct from ts.lost_stage_id)
  );

-- 2c. Daqui em diante a etapa manda: alinha o status de todos.
update public.deals d
set status = s.status_kind
from public.pipeline_stages s
where s.id = d.stage_id
  and d.status is distinct from s.status_kind;

-- 2d. Data de fechamento dos negócios que já estavam fechados.
update public.deals
set closed_at = coalesce(stage_entered_at, updated_at)
where status in ('won', 'lost') and closed_at is null;

update public.deals
set closed_at = null
where status = 'open' and closed_at is not null;

-- 2e. Acessos a funil que sobraram de quem já saiu do workspace, ou de funil de
--     outro workspace.
delete from public.pipeline_members pm
where not exists (
        select 1 from public.workspace_members wm
        where wm.workspace_id = pm.workspace_id and wm.user_id = pm.user_id)
   or not exists (
        select 1 from public.pipelines p
        where p.id = pm.pipeline_id and p.workspace_id = pm.workspace_id);

-- 2f. Etiquetas repetidas: junta nas mais antigas e apaga as cópias.
update public.tags set name = btrim(name) where name is distinct from btrim(name);

create temporary table _pf_tag_dups as
select id, keep_id
from (
  select
    id,
    first_value(id) over (
      partition by workspace_id, lower(btrim(name))
      order by created_at, id
    ) as keep_id
  from public.tags
) ranked
where id <> keep_id;

insert into public.deal_tags (deal_id, tag_id, workspace_id)
select dt.deal_id, d.keep_id, dt.workspace_id
from public.deal_tags dt
join _pf_tag_dups d on d.id = dt.tag_id
on conflict (deal_id, tag_id) do nothing;

delete from public.tags t using _pf_tag_dups d where t.id = d.id;
drop table _pf_tag_dups;

-- 2g. Convites pendentes repetidos para o mesmo e-mail: fica o mais recente.
update public.workspace_invites
set email = lower(btrim(email))
where email is distinct from lower(btrim(email));

delete from public.workspace_invites wi
using (
  select id,
         row_number() over (
           partition by workspace_id, lower(email)
           order by expires_at desc, created_at desc, id
         ) as rn
  from public.workspace_invites
  where accepted_at is null
) ranked
where wi.id = ranked.id and ranked.rn > 1;

-- -----------------------------------------------------------------------------
-- 3. Chaves compostas: tudo no mesmo workspace
-- -----------------------------------------------------------------------------
alter table public.pipelines       add constraint pipelines_id_workspace_key       unique (id, workspace_id);
alter table public.pipeline_stages add constraint pipeline_stages_id_pipeline_key  unique (id, pipeline_id);
alter table public.deals           add constraint deals_id_workspace_key           unique (id, workspace_id);
alter table public.tags            add constraint tags_id_workspace_key            unique (id, workspace_id);
alter table public.playbooks       add constraint playbooks_id_workspace_key       unique (id, workspace_id);
alter table public.dashboards      add constraint dashboards_id_workspace_key      unique (id, workspace_id);
alter table public.conversations   add constraint conversations_id_workspace_key   unique (id, workspace_id);

alter table public.deals
  add constraint deals_pipeline_workspace_fk
  foreign key (pipeline_id, workspace_id) references public.pipelines (id, workspace_id)
  on delete cascade not valid;
alter table public.deals
  add constraint deals_stage_pipeline_fk
  foreign key (stage_id, pipeline_id) references public.pipeline_stages (id, pipeline_id)
  not valid;

alter table public.deal_tags
  add constraint deal_tags_deal_workspace_fk
  foreign key (deal_id, workspace_id) references public.deals (id, workspace_id)
  on delete cascade not valid;
alter table public.deal_tags
  add constraint deal_tags_tag_workspace_fk
  foreign key (tag_id, workspace_id) references public.tags (id, workspace_id)
  on delete cascade not valid;

alter table public.deal_activities
  add constraint deal_activities_deal_workspace_fk
  foreign key (deal_id, workspace_id) references public.deals (id, workspace_id)
  on delete cascade not valid;
alter table public.deal_history
  add constraint deal_history_deal_workspace_fk
  foreign key (deal_id, workspace_id) references public.deals (id, workspace_id)
  on delete cascade not valid;

alter table public.playbook_activities
  add constraint playbook_activities_playbook_workspace_fk
  foreign key (playbook_id, workspace_id) references public.playbooks (id, workspace_id)
  on delete cascade not valid;

alter table public.dashboard_widgets
  add constraint dashboard_widgets_dashboard_workspace_fk
  foreign key (dashboard_id, workspace_id) references public.dashboards (id, workspace_id)
  on delete cascade not valid;
alter table public.dashboard_goals
  add constraint dashboard_goals_pipeline_workspace_fk
  foreign key (pipeline_id, workspace_id) references public.pipelines (id, workspace_id)
  on delete cascade not valid;

alter table public.messages
  add constraint messages_conversation_workspace_fk
  foreign key (conversation_id, workspace_id) references public.conversations (id, workspace_id)
  on delete cascade not valid;

-- Acesso a funil: o funil é do workspace e a pessoa é membro dele. Quando o
-- membro sai, os acessos dele somem junto.
alter table public.pipeline_members
  add constraint pipeline_members_pipeline_workspace_fk
  foreign key (pipeline_id, workspace_id) references public.pipelines (id, workspace_id)
  on delete cascade;
alter table public.pipeline_members
  add constraint pipeline_members_member_fk
  foreign key (workspace_id, user_id) references public.workspace_members (workspace_id, user_id)
  on delete cascade;

-- -----------------------------------------------------------------------------
-- 4. Valores aceitos
-- -----------------------------------------------------------------------------
alter table public.deals
  add constraint deals_status_check check (status in ('open', 'won', 'lost')) not valid;
alter table public.deals
  add constraint deals_value_check check (value is null or value >= 0) not valid;
alter table public.deals
  add constraint deals_temperature_check
  check (temperature is null or temperature in ('cold', 'warm', 'hot')) not valid;
alter table public.leads
  add constraint leads_estimated_value_check
  check (estimated_value is null or estimated_value >= 0) not valid;
alter table public.deal_activities
  add constraint deal_activities_priority_check
  check (priority in ('low', 'normal', 'high', 'urgent')) not valid;

-- Valida o que já existe. Se alguma linha antiga não passar, a trava continua
-- valendo para linhas novas e a migração avisa em vez de falhar.
do $$
declare
  r record;
begin
  for r in
    select c.conrelid::regclass as tbl, c.conname
    from pg_constraint c
    where c.connamespace = 'public'::regnamespace
      and not c.convalidated
      and c.contype in ('f', 'c')
  loop
    begin
      execute format('alter table %s validate constraint %I', r.tbl, r.conname);
    exception when others then
      raise warning 'Trava % em % não validada: existem linhas antigas fora da regra (%). Corrija-as e rode VALIDATE CONSTRAINT.',
        r.conname, r.tbl, sqlerrm;
    end;
  end loop;
end $$;

-- Uma etiqueta por nome; um convite pendente por e-mail.
create unique index if not exists tags_workspace_name_key
  on public.tags (workspace_id, lower(btrim(name)));
create unique index if not exists workspace_invites_pending_email_key
  on public.workspace_invites (workspace_id, lower(email))
  where accepted_at is null;

-- -----------------------------------------------------------------------------
-- 5. Negócio: etapa, status, funil, datas e vínculos sempre coerentes
-- -----------------------------------------------------------------------------
create or replace function public.deals_sync_stage_status()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare
  v_kind     text;
  v_pipeline uuid;
  v_target   uuid;
  v_changed_stage boolean := false;
begin
  -- Vínculos no mesmo workspace -------------------------------------------------
  if tg_op = 'INSERT' or new.owner_id is distinct from old.owner_id then
    if not exists (
      select 1 from public.workspace_members wm
      where wm.workspace_id = new.workspace_id and wm.user_id = new.owner_id
    ) then
      raise exception 'O responsável pelo negócio precisa ser membro do workspace.'
        using errcode = '23514';
    end if;
  end if;

  if new.lead_id is not null and (tg_op = 'INSERT' or new.lead_id is distinct from old.lead_id) then
    if not exists (
      select 1 from public.leads l
      where l.id = new.lead_id and l.workspace_id = new.workspace_id
    ) then
      raise exception 'O contato do negócio precisa ser do mesmo workspace.'
        using errcode = '23514';
    end if;
  end if;

  if new.company_id is not null and (tg_op = 'INSERT' or new.company_id is distinct from old.company_id) then
    if not exists (
      select 1 from public.companies c
      where c.id = new.company_id and c.workspace_id = new.workspace_id
    ) then
      raise exception 'A empresa do negócio precisa ser do mesmo workspace.'
        using errcode = '23514';
    end if;
  end if;

  -- Etapa e status ----------------------------------------------------------------
  if tg_op = 'INSERT' then
    select s.status_kind, s.pipeline_id into v_kind, v_pipeline
    from public.pipeline_stages s where s.id = new.stage_id;
    if not found then
      raise exception 'Etapa do funil não encontrada.' using errcode = '23503';
    end if;

    new.status := v_kind;
    new.stage_entered_at := coalesce(new.stage_entered_at, now());
    if v_kind = 'open' then
      new.closed_at := null;
    else
      new.closed_at := coalesce(new.closed_at, now());
    end if;
    return new;
  end if;

  if new.stage_id is distinct from old.stage_id then
    -- A etapa manda: o status acompanha.
    select s.status_kind, s.pipeline_id into v_kind, v_pipeline
    from public.pipeline_stages s where s.id = new.stage_id;
    if not found then
      raise exception 'Etapa do funil não encontrada.' using errcode = '23503';
    end if;

    -- Etapa de outro funil sem trocar o funil: o negócio vai junto com a etapa.
    if new.pipeline_id is not distinct from old.pipeline_id
       and v_pipeline is distinct from new.pipeline_id then
      new.pipeline_id := v_pipeline;
    end if;

    new.status := v_kind;
    v_changed_stage := true;

  elsif new.status is distinct from old.status then
    -- Só o status mudou: leva o negócio para a etapa que representa esse status.
    if new.status not in ('open', 'won', 'lost') then
      raise exception 'Status de negócio inválido: %', new.status using errcode = '23514';
    end if;

    select s.status_kind into v_kind
    from public.pipeline_stages s where s.id = new.stage_id;

    if v_kind is distinct from new.status then
      select s.id into v_target
      from public.pipeline_stages s
      where s.pipeline_id = new.pipeline_id and s.status_kind = new.status
      order by s.order_index asc, s.id asc
      limit 1;

      if v_target is null then
        raise exception 'Este funil não tem uma etapa de %.',
          case new.status when 'won' then 'ganho' when 'lost' then 'perda' else 'negócio aberto' end
          using errcode = '23514';
      end if;

      new.stage_id := v_target;
      v_changed_stage := true;
    end if;
  end if;

  if v_changed_stage then
    new.stage_entered_at := now();
  end if;

  -- Data de fechamento --------------------------------------------------------------
  if new.status = 'open' then
    new.closed_at := null;
  elsif new.status is distinct from old.status or new.closed_at is null then
    -- Acabou de fechar (ou mudou de ganho para perdido): data de agora, a não
    -- ser que quem gravou tenha informado outra data nesta mesma alteração.
    if new.closed_at is not distinct from old.closed_at then
      new.closed_at := now();
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists deals_sync_stage_status on public.deals;
create trigger deals_sync_stage_status
  before insert or update on public.deals
  for each row execute function public.deals_sync_stage_status();

-- Mudou o papel de uma etapa (ex.: passou a ser a etapa de ganho): os negócios
-- que estão nela acompanham, com a data em que entraram na etapa.
create or replace function public.pipeline_stages_sync_deal_status()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  if new.status_kind is distinct from old.status_kind then
    update public.deals
    set status = new.status_kind,
        closed_at = case when new.status_kind = 'open' then null else stage_entered_at end
    where stage_id = new.id
      and status is distinct from new.status_kind;
  end if;
  return null;
end;
$$;

drop trigger if exists pipeline_stages_sync_deal_status on public.pipeline_stages;
create trigger pipeline_stages_sync_deal_status
  after update of status_kind on public.pipeline_stages
  for each row execute function public.pipeline_stages_sync_deal_status();

-- -----------------------------------------------------------------------------
-- 6. Lead: responsável é membro; empresa é do mesmo workspace
-- -----------------------------------------------------------------------------
create or replace function public.leads_validate_links()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' or new.owner_id is distinct from old.owner_id then
    if not exists (
      select 1 from public.workspace_members wm
      where wm.workspace_id = new.workspace_id and wm.user_id = new.owner_id
    ) then
      raise exception 'O responsável pelo lead precisa ser membro do workspace.'
        using errcode = '23514';
    end if;
  end if;

  if new.company_id is not null and (tg_op = 'INSERT' or new.company_id is distinct from old.company_id) then
    if not exists (
      select 1 from public.companies c
      where c.id = new.company_id and c.workspace_id = new.workspace_id
    ) then
      raise exception 'A empresa do lead precisa ser do mesmo workspace.'
        using errcode = '23514';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists leads_validate_links on public.leads;
create trigger leads_validate_links
  before insert or update on public.leads
  for each row execute function public.leads_validate_links();

-- -----------------------------------------------------------------------------
-- 7. Conversa: lead, negócio e responsável do mesmo workspace
-- -----------------------------------------------------------------------------
create or replace function public.conversations_validate_links()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  if new.lead_id is not null and (tg_op = 'INSERT' or new.lead_id is distinct from old.lead_id) then
    if not exists (
      select 1 from public.leads l
      where l.id = new.lead_id and l.workspace_id = new.workspace_id
    ) then
      raise exception 'O lead da conversa precisa ser do mesmo workspace.' using errcode = '23514';
    end if;
  end if;

  if new.deal_id is not null and (tg_op = 'INSERT' or new.deal_id is distinct from old.deal_id) then
    if not exists (
      select 1 from public.deals d
      where d.id = new.deal_id and d.workspace_id = new.workspace_id
    ) then
      raise exception 'O negócio da conversa precisa ser do mesmo workspace.' using errcode = '23514';
    end if;
  end if;

  if new.assigned_to is not null and (tg_op = 'INSERT' or new.assigned_to is distinct from old.assigned_to) then
    if not exists (
      select 1 from public.workspace_members wm
      where wm.workspace_id = new.workspace_id and wm.user_id = new.assigned_to
    ) then
      raise exception 'O responsável pela conversa precisa ser membro do workspace.' using errcode = '23514';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists conversations_validate_links on public.conversations;
create trigger conversations_validate_links
  before insert or update on public.conversations
  for each row execute function public.conversations_validate_links();

-- -----------------------------------------------------------------------------
-- 8. Membros: dono protegido; quem sai entrega o que era dele ao dono
-- -----------------------------------------------------------------------------
create or replace function public.workspace_members_protect_owner()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare
  v_owner uuid;
begin
  -- Se o workspace já não existe (exclusão em cascata), não há o que proteger.
  select w.owner_id into v_owner from public.workspaces w where w.id = old.workspace_id;
  if not found then
    return case when tg_op = 'DELETE' then old else new end;
  end if;

  if tg_op = 'DELETE' then
    if old.user_id = v_owner then
      raise exception 'O dono do workspace não pode ser removido.' using errcode = 'PF003';
    end if;
    return old;
  end if;

  if new.workspace_id is distinct from old.workspace_id or new.user_id is distinct from old.user_id then
    raise exception 'Não é possível transferir um vínculo de membro.' using errcode = 'PF003';
  end if;

  if old.user_id = v_owner and new.role is distinct from 'admin' then
    raise exception 'O dono do workspace precisa continuar como administrador.' using errcode = 'PF003';
  end if;

  return new;
end;
$$;

drop trigger if exists workspace_members_protect_owner on public.workspace_members;
create trigger workspace_members_protect_owner
  before update or delete on public.workspace_members
  for each row execute function public.workspace_members_protect_owner();

create or replace function public.workspace_members_handover()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare
  v_owner uuid;
begin
  select w.owner_id into v_owner from public.workspaces w where w.id = old.workspace_id;
  if not found or v_owner = old.user_id then
    return null;
  end if;

  update public.leads
  set owner_id = v_owner
  where workspace_id = old.workspace_id and owner_id = old.user_id;

  update public.deals
  set owner_id = v_owner
  where workspace_id = old.workspace_id and owner_id = old.user_id;

  update public.deal_activities
  set assigned_to = v_owner
  where workspace_id = old.workspace_id and assigned_to = old.user_id and completed_at is null;

  update public.conversations
  set assigned_to = null
  where workspace_id = old.workspace_id and assigned_to = old.user_id;

  update public.inbound_webhooks
  set default_owner_id = null
  where workspace_id = old.workspace_id and default_owner_id = old.user_id;

  -- Os tokens de API criados por quem saiu deixam de valer.
  update public.api_tokens
  set revoked_at = now()
  where workspace_id = old.workspace_id and created_by = old.user_id and revoked_at is null;

  return null;
end;
$$;

drop trigger if exists workspace_members_handover on public.workspace_members;
create trigger workspace_members_handover
  after delete on public.workspace_members
  for each row execute function public.workspace_members_handover();

-- -----------------------------------------------------------------------------
-- 9. Campos personalizados: o valor some junto com a entidade
--    (custom_field_values.entity_id não tem chave estrangeira)
-- -----------------------------------------------------------------------------
create or replace function public.custom_field_values_cleanup()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  delete from public.custom_field_values
  where entity_id = old.id and workspace_id = old.workspace_id;
  return null;
end;
$$;

drop trigger if exists deals_cleanup_custom_field_values on public.deals;
create trigger deals_cleanup_custom_field_values
  after delete on public.deals
  for each row execute function public.custom_field_values_cleanup();

drop trigger if exists leads_cleanup_custom_field_values on public.leads;
create trigger leads_cleanup_custom_field_values
  after delete on public.leads
  for each row execute function public.custom_field_values_cleanup();

drop trigger if exists companies_cleanup_custom_field_values on public.companies;
create trigger companies_cleanup_custom_field_values
  after delete on public.companies
  for each row execute function public.custom_field_values_cleanup();

-- -----------------------------------------------------------------------------
-- 10. Índices das consultas mais usadas
-- -----------------------------------------------------------------------------
create index if not exists idx_deals_pipeline_stage on public.deals (pipeline_id, stage_id);
create index if not exists idx_deals_stage_id       on public.deals (stage_id);
create index if not exists idx_deals_company_id     on public.deals (company_id);
create index if not exists idx_deals_closed_at      on public.deals (workspace_id, closed_at) where closed_at is not null;
create index if not exists idx_deal_tags_tag_id     on public.deal_tags (tag_id);

-- -----------------------------------------------------------------------------
-- 11. Workspace sem nenhum funil ganha o funil padrão
--     (workspaces novos já nascem com ele: lib/actions/workspace.ts)
-- -----------------------------------------------------------------------------
with empty_workspaces as (
  select w.id
  from public.workspaces w
  where not exists (select 1 from public.pipelines p where p.workspace_id = w.id)
),
new_pipelines as (
  insert into public.pipelines (workspace_id, name)
  select id, 'Funil Principal' from empty_workspaces
  returning id
)
insert into public.pipeline_stages (pipeline_id, name, color, order_index, status_kind)
select np.id, s.name, s.color, s.order_index, s.status_kind
from new_pipelines np
cross join (values
  ('Novo Lead',         'blue',    0, 'open'),
  ('Contato Realizado', 'cyan',    1, 'open'),
  ('Proposta Enviada',  'amber',   2, 'open'),
  ('Negociação',        'orange',  3, 'open'),
  ('Ganho',             'emerald', 4, 'won'),
  ('Perdido',           'rose',    5, 'lost')
) as s(name, color, order_index, status_kind);
