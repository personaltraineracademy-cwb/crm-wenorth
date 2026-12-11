-- Auditoria 2026-12 (parte 5): pendências que apareceram durante as correções.
--
-- 1. Leads e negócios cujo dono já não é do workspace passam para o dono do
--    workspace (mesma regra que o banco aplica quando um membro sai).
-- 2. Modelos de playbook com o mesmo nome no mesmo workspace: impede de vez.

-- ---------------------------------------------------------------------------
-- 1. Donos órfãos
-- ---------------------------------------------------------------------------
update public.leads l
set owner_id = w.owner_id
from public.workspaces w
where w.id = l.workspace_id
  and l.owner_id is distinct from w.owner_id
  and not exists (
    select 1 from public.workspace_members m
    where m.workspace_id = l.workspace_id and m.user_id = l.owner_id
  )
  and exists (
    select 1 from public.workspace_members m
    where m.workspace_id = w.id and m.user_id = w.owner_id
  );

update public.deals d
set owner_id = w.owner_id
from public.workspaces w
where w.id = d.workspace_id
  and d.owner_id is distinct from w.owner_id
  and not exists (
    select 1 from public.workspace_members m
    where m.workspace_id = d.workspace_id and m.user_id = d.owner_id
  )
  and exists (
    select 1 from public.workspace_members m
    where m.workspace_id = w.id and m.user_id = w.owner_id
  );

-- ---------------------------------------------------------------------------
-- 2. Playbooks com nome repetido
-- ---------------------------------------------------------------------------
-- Os repetidos ganham um sufixo "(2)", "(3)"... em vez de serem apagados:
-- podem ter atividades diferentes e estar em uso em etapas.
-- Repete enquanto houver repetidos (o nome novo pode coincidir com outro que já
-- existia, por exemplo "Cadência (2)").
do $$
declare
  v_round int := 0;
begin
  loop
    with ranked as (
      select id,
             row_number() over (
               partition by workspace_id, lower(btrim(name))
               order by created_at, id
             ) as n
      from public.playbooks
    )
    update public.playbooks p
    set name = btrim(p.name) || ' (' || r.n || ')'
    from ranked r
    where r.id = p.id and r.n > 1;

    exit when not found;
    v_round := v_round + 1;
    exit when v_round >= 10;
  end loop;
end;
$$;

create unique index if not exists playbooks_workspace_name_key
  on public.playbooks (workspace_id, lower(btrim(name)));

-- ---------------------------------------------------------------------------
-- 3. Widgets dos painéis-modelo que nunca tiveram dado de origem
-- ---------------------------------------------------------------------------
-- "No-show", "reagendamentos" e "renovações" vieram nos modelos antigos, mas o
-- CRM não registra esses eventos: mostravam sempre zero (ou um número de outra
-- coisa). Saíram dos modelos no código; aqui saem dos painéis já criados.
-- Só mexe em painéis criados a partir de modelo.
delete from public.dashboard_widgets w
using public.dashboards d
where d.id = w.dashboard_id
  and d.template_key is not null
  and (
    w.metric in ('no_show', 'reschedules', 'connections_done')
    or w.title in ('Valor total de renovações', 'Quantidade de renovações')
  );
