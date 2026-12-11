-- Auditoria 2026-12 (parte 4): painéis e reparos de dados.
--
-- 1. Painéis e widgets: todos do workspace leem; só admin cria, altera e apaga
--    (regra do produto: Membro cuida de leads e negócios). Os painéis padrão
--    são criados pelo servidor com a chave de serviço.
-- 2. Um único painel padrão por workspace. O código antigo criava os 8 modelos
--    ao mesmo tempo e marcava todos como padrão, com a mesma ordem.
-- 3. Títulos de negócio gravados com acento quebrado ("NegÃ³cio - Fulano").

-- ---------------------------------------------------------------------------
-- 1. Regras de acesso
-- ---------------------------------------------------------------------------
drop policy if exists "dashboards: workspace members can insert" on public.dashboards;
drop policy if exists "dashboards: workspace members can update" on public.dashboards;
drop policy if exists "dashboards: workspace members can delete" on public.dashboards;
drop policy if exists "dashboards: admins can insert" on public.dashboards;
drop policy if exists "dashboards: admins can update" on public.dashboards;
drop policy if exists "dashboards: admins can delete" on public.dashboards;

create policy "dashboards: admins can insert" on public.dashboards
  for insert to authenticated
  with check (public.is_workspace_admin(workspace_id));

create policy "dashboards: admins can update" on public.dashboards
  for update to authenticated
  using (public.is_workspace_admin(workspace_id))
  with check (public.is_workspace_admin(workspace_id));

create policy "dashboards: admins can delete" on public.dashboards
  for delete to authenticated
  using (public.is_workspace_admin(workspace_id));

drop policy if exists "dashboard_widgets: workspace members can insert" on public.dashboard_widgets;
drop policy if exists "dashboard_widgets: workspace members can update" on public.dashboard_widgets;
drop policy if exists "dashboard_widgets: workspace members can delete" on public.dashboard_widgets;
drop policy if exists "dashboard_widgets: admins can insert" on public.dashboard_widgets;
drop policy if exists "dashboard_widgets: admins can update" on public.dashboard_widgets;
drop policy if exists "dashboard_widgets: admins can delete" on public.dashboard_widgets;

create policy "dashboard_widgets: admins can insert" on public.dashboard_widgets
  for insert to authenticated
  with check (public.is_workspace_admin(workspace_id));

create policy "dashboard_widgets: admins can update" on public.dashboard_widgets
  for update to authenticated
  using (public.is_workspace_admin(workspace_id))
  with check (public.is_workspace_admin(workspace_id));

create policy "dashboard_widgets: admins can delete" on public.dashboard_widgets
  for delete to authenticated
  using (public.is_workspace_admin(workspace_id));

-- ---------------------------------------------------------------------------
-- 2. Um painel padrão por workspace
-- ---------------------------------------------------------------------------

-- 2a. Ordem dos modelos onde o defeito deixou todos com a mesma posição.
with broken as (
  select workspace_id
  from public.dashboards
  group by workspace_id
  having count(*) > 1 and count(distinct sort_order) = 1
),
ranked as (
  select d.id,
         row_number() over (
           partition by d.workspace_id
           order by
             case d.template_key
               when 'crm' then 0
               when 'paid_media' then 1
               when 'pipeline_overview' then 2
               when 'traffic_sources' then 3
               when 'high_ticket' then 4
               when 'low_ticket' then 5
               when 'sdr_productivity' then 6
               when 'whatsapp_support' then 7
               else 8
             end,
             d.created_at,
             d.id
         ) - 1 as pos
  from public.dashboards d
  join broken b on b.workspace_id = d.workspace_id
)
update public.dashboards d
set sort_order = r.pos
from ranked r
where r.id = d.id and d.sort_order is distinct from r.pos;

-- 2b. Exatamente um padrão: o "Dashboard CRM" quando ele está entre os
--     marcados; senão o primeiro pela ordem.
with counts as (
  select workspace_id, count(*) filter (where is_default) as defaults
  from public.dashboards
  group by workspace_id
),
chosen as (
  select distinct on (d.workspace_id) d.workspace_id, d.id
  from public.dashboards d
  join counts c on c.workspace_id = d.workspace_id
  where c.defaults <> 1
    and (c.defaults = 0 or d.is_default)
  order by d.workspace_id, (d.template_key = 'crm') desc nulls last, d.sort_order, d.created_at, d.id
)
update public.dashboards d
set is_default = (d.id = c.id)
from chosen c
where c.workspace_id = d.workspace_id
  and d.is_default is distinct from (d.id = c.id);

-- 2c. Daqui para a frente o banco garante: marcar um painel como padrão
--     desmarca os outros; apagar o padrão promove o próximo.
create or replace function public.dashboards_default_lock()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.is_default then
    -- Duas criações simultâneas esperam uma pela outra.
    perform pg_advisory_xact_lock(hashtextextended('dashboards_default:' || new.workspace_id::text, 0));
  end if;
  return new;
end;
$$;

create or replace function public.dashboards_single_default()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Numa gravação de várias linhas, este gatilho roda uma vez por linha, no
  -- fim do comando. Se outra linha do mesmo comando já tirou o padrão desta,
  -- ela não desmarca mais ninguém (senão nenhuma sobraria): vale a primeira.
  if not exists (
    select 1 from public.dashboards where id = new.id and is_default
  ) then
    return null;
  end if;

  update public.dashboards
  set is_default = false
  where workspace_id = new.workspace_id
    and id <> new.id
    and is_default;
  return null;
end;
$$;

create or replace function public.dashboards_promote_default()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.dashboards where workspace_id = old.workspace_id and is_default
  ) then
    update public.dashboards
    set is_default = true
    where id = (
      select id from public.dashboards
      where workspace_id = old.workspace_id
      order by sort_order, created_at, id
      limit 1
    );
  end if;
  return null;
end;
$$;

revoke all on function public.dashboards_default_lock() from public, anon, authenticated;
revoke all on function public.dashboards_single_default() from public, anon, authenticated;
revoke all on function public.dashboards_promote_default() from public, anon, authenticated;

drop trigger if exists dashboards_default_lock on public.dashboards;
create trigger dashboards_default_lock
  before insert or update of is_default on public.dashboards
  for each row execute function public.dashboards_default_lock();

drop trigger if exists dashboards_single_default on public.dashboards;
create trigger dashboards_single_default
  after insert or update of is_default on public.dashboards
  for each row when (new.is_default)
  execute function public.dashboards_single_default();

drop trigger if exists dashboards_promote_default on public.dashboards;
create trigger dashboards_promote_default
  after delete on public.dashboards
  for each row when (old.is_default)
  execute function public.dashboards_promote_default();

-- ---------------------------------------------------------------------------
-- 3. Acento quebrado gravado pelo formulário de lead
-- ---------------------------------------------------------------------------
-- O formulário montava o título com o texto já corrompido no código-fonte.
-- Só o prefixo fixo estava errado; o nome digitado pelo usuário está certo,
-- por isso a troca é pontual (uma conversão do texto inteiro estragaria o nome).
update public.deals
set title = replace(title, 'NegÃ³cio', 'Negócio')
where title like '%NegÃ³cio%';

update public.deal_history
set old_value = replace(old_value, 'NegÃ³cio', 'Negócio')
where old_value like '%NegÃ³cio%';

update public.deal_history
set new_value = replace(new_value, 'NegÃ³cio', 'Negócio')
where new_value like '%NegÃ³cio%';

update public.deal_history
set details = replace(details, 'NegÃ³cio', 'Negócio')
where details like '%NegÃ³cio%';
