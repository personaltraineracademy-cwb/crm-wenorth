-- =============================================================================
-- Auditoria 2026-12 (1/3): regras de acesso (RLS)
--
-- O que esta migração corrige:
--   1. RLS estava DESLIGADO em 9 tabelas (só o FORCE estava ligado, e FORCE sem
--      ENABLE não faz nada). Qualquer pessoa com a chave pública lia e alterava
--      funis, etapas, etiquetas, atividades, histórico e playbooks de todos.
--   2. As políticas de workspace_members consultavam a própria tabela e caíam em
--      recursão infinita (42P17): mudar papel, remover membro e sair não funcionavam.
--   3. Um admin trocava plan/owner_id/stripe_* do próprio workspace por PATCH direto.
--   4. Membros criavam tokens de API e webhooks (acesso total ao workspace).
--   5. Membros liam conversas, mensagens e campos personalizados de leads e
--      negócios que não eram deles.
--   6. Histórico do negócio podia ser reescrito ou apagado.
--
-- Regra de papéis depois desta migração:
--   Admin  : tudo no workspace.
--   Membro : os próprios leads e negócios (nos funis em que foi incluído) e o que
--            pende deles (atividades, etiquetas do negócio, histórico, campos,
--            conversas). Não mexe em funis, etapas, etiquetas, campos
--            personalizados, metas, integrações, membros nem cobrança.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. RLS religado nas 9 tabelas
-- -----------------------------------------------------------------------------
alter table public.pipelines                 enable row level security;
alter table public.pipeline_stages           enable row level security;
alter table public.tags                      enable row level security;
alter table public.deal_tags                 enable row level security;
alter table public.pipeline_stage_activities enable row level security;
alter table public.deal_activities           enable row level security;
alter table public.deal_history              enable row level security;
alter table public.playbooks                 enable row level security;
alter table public.playbook_activities       enable row level security;

-- -----------------------------------------------------------------------------
-- 2. Funções auxiliares (SECURITY DEFINER: leem as tabelas sem reentrar no RLS)
-- -----------------------------------------------------------------------------
create or replace function public.can_access_lead_id(p_lead_id uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.leads l
    where l.id = p_lead_id
      and public.can_access_lead(l.workspace_id, l.owner_id)
  );
$$;

create or replace function public.can_access_deal_id(p_deal_id uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.deals d
    where d.id = p_deal_id
      and public.can_access_deal(d.workspace_id, d.owner_id, d.pipeline_id)
  );
$$;

-- Conversa: admin vê todas. Membro vê as atribuídas a ele, as ligadas a um lead
-- ou negócio que ele acessa, e as que ainda não têm dono nem vínculo (para alguém
-- poder assumir).
create or replace function public.can_access_conversation_row(
  p_workspace_id uuid,
  p_assigned_to  uuid,
  p_lead_id      uuid,
  p_deal_id      uuid
)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select p_workspace_id = any(array(select public.my_workspace_ids()))
    and (
      public.is_workspace_admin(p_workspace_id)
      or p_assigned_to = (select auth.uid())
      or (p_assigned_to is null and p_lead_id is null and p_deal_id is null)
      or (p_lead_id is not null and public.can_access_lead_id(p_lead_id))
      or (p_deal_id is not null and public.can_access_deal_id(p_deal_id))
    );
$$;

create or replace function public.can_access_conversation(p_conversation_id uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.conversations c
    where c.id = p_conversation_id
      and public.can_access_conversation_row(c.workspace_id, c.assigned_to, c.lead_id, c.deal_id)
  );
$$;

-- Valor de campo personalizado: segue o acesso à entidade dona do valor.
create or replace function public.can_access_custom_field_entity(
  p_workspace_id uuid,
  p_field_id     uuid,
  p_entity_id    uuid
)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select p_workspace_id = any(array(select public.my_workspace_ids()))
    and exists (
      select 1
      from public.custom_field_definitions f
      where f.id = p_field_id
        and f.workspace_id = p_workspace_id
        and case f.entity_type
          when 'deal' then exists (
            select 1 from public.deals d
            where d.id = p_entity_id
              and d.workspace_id = p_workspace_id
              and public.can_access_deal(d.workspace_id, d.owner_id, d.pipeline_id))
          when 'contact' then exists (
            select 1 from public.leads l
            where l.id = p_entity_id
              and l.workspace_id = p_workspace_id
              and public.can_access_lead(l.workspace_id, l.owner_id))
          when 'company' then exists (
            select 1 from public.companies c
            where c.id = p_entity_id
              and c.workspace_id = p_workspace_id)
          else false
        end
    );
$$;

-- Só responde sobre workspaces de quem pergunta (não vira oráculo de membros).
create or replace function public.is_workspace_peer(p_workspace_id uuid, p_user_id uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select p_workspace_id = any(array(select public.my_workspace_ids()))
    and exists (
      select 1 from public.workspace_members wm
      where wm.workspace_id = p_workspace_id and wm.user_id = p_user_id
    );
$$;

-- -----------------------------------------------------------------------------
-- 3. workspaces: plano, dono e dados do Stripe só mudam pelo servidor
-- -----------------------------------------------------------------------------
drop policy if exists "workspaces: authenticated can create" on public.workspaces;
drop policy if exists "workspaces: admins can update"        on public.workspaces;

create policy "workspaces: admins can update"
  on public.workspaces for update
  using (public.is_workspace_admin(id))
  with check (public.is_workspace_admin(id));

-- A criação já é feita com service role (lib/actions/workspace.ts).
revoke insert, update on public.workspaces from anon, authenticated;
grant update (name, timezone, currency, updated_at) on public.workspaces to authenticated;

-- -----------------------------------------------------------------------------
-- 4. workspace_members: sem recursão; entrada só por convite (service role)
-- -----------------------------------------------------------------------------
drop policy if exists "workspace_members: admins can update"               on public.workspace_members;
drop policy if exists "workspace_members: admins can remove or self-leave" on public.workspace_members;
drop policy if exists "workspace_members: owner bootstrap or admin invite" on public.workspace_members;

create policy "workspace_members: admins can update"
  on public.workspace_members for update
  using (public.is_workspace_admin(workspace_id))
  with check (public.is_workspace_admin(workspace_id));

create policy "workspace_members: admins can remove or self-leave"
  on public.workspace_members for delete
  using (user_id = (select auth.uid()) or public.is_workspace_admin(workspace_id));

-- Sem política de INSERT: criar workspace e aceitar convite usam service role.
-- A proteção do dono (não pode ser removido nem rebaixado) fica num gatilho na
-- migração 2/3, para valer também para o service role.
revoke insert, update on public.workspace_members from anon, authenticated;
grant update (role) on public.workspace_members to authenticated;

-- -----------------------------------------------------------------------------
-- 5. Convites: a política "token holder can accept" deixava qualquer usuário
--    logado marcar convites alheios como aceitos. O aceite real usa service role.
-- -----------------------------------------------------------------------------
drop policy if exists "invites: token holder can accept" on public.workspace_invites;

-- -----------------------------------------------------------------------------
-- 6. Integrações: só admin
-- -----------------------------------------------------------------------------
drop policy if exists "api_tokens: workspace members can select" on public.api_tokens;
drop policy if exists "api_tokens: workspace members can insert" on public.api_tokens;
drop policy if exists "api_tokens: workspace members can update" on public.api_tokens;
drop policy if exists "api_tokens: workspace members can delete" on public.api_tokens;

create policy "api_tokens: admins can read"
  on public.api_tokens for select
  using (public.is_workspace_admin(workspace_id));
create policy "api_tokens: admins can insert"
  on public.api_tokens for insert
  with check (public.is_workspace_admin(workspace_id) and created_by = (select auth.uid()));
create policy "api_tokens: admins can update"
  on public.api_tokens for update
  using (public.is_workspace_admin(workspace_id))
  with check (public.is_workspace_admin(workspace_id));
create policy "api_tokens: admins can delete"
  on public.api_tokens for delete
  using (public.is_workspace_admin(workspace_id));

drop policy if exists "webhook_subscriptions: workspace members can select" on public.webhook_subscriptions;
drop policy if exists "webhook_subscriptions: workspace members can insert" on public.webhook_subscriptions;
drop policy if exists "webhook_subscriptions: workspace members can update" on public.webhook_subscriptions;
drop policy if exists "webhook_subscriptions: workspace members can delete" on public.webhook_subscriptions;

create policy "webhook_subscriptions: admins can read"
  on public.webhook_subscriptions for select
  using (public.is_workspace_admin(workspace_id));
create policy "webhook_subscriptions: admins can insert"
  on public.webhook_subscriptions for insert
  with check (public.is_workspace_admin(workspace_id));
create policy "webhook_subscriptions: admins can update"
  on public.webhook_subscriptions for update
  using (public.is_workspace_admin(workspace_id))
  with check (public.is_workspace_admin(workspace_id));
create policy "webhook_subscriptions: admins can delete"
  on public.webhook_subscriptions for delete
  using (public.is_workspace_admin(workspace_id));

drop policy if exists "inbound_webhooks: workspace members can select" on public.inbound_webhooks;
drop policy if exists "inbound_webhooks: workspace members can insert" on public.inbound_webhooks;
drop policy if exists "inbound_webhooks: workspace members can update" on public.inbound_webhooks;
drop policy if exists "inbound_webhooks: workspace members can delete" on public.inbound_webhooks;

create policy "inbound_webhooks: admins can read"
  on public.inbound_webhooks for select
  using (public.is_workspace_admin(workspace_id));
create policy "inbound_webhooks: admins can insert"
  on public.inbound_webhooks for insert
  with check (
    public.is_workspace_admin(workspace_id)
    and (pipeline_id is null or exists (
      select 1 from public.pipelines p
      where p.id = pipeline_id and p.workspace_id = inbound_webhooks.workspace_id))
    and (default_stage_id is null or exists (
      select 1 from public.pipeline_stages s
      where s.id = default_stage_id and s.pipeline_id = inbound_webhooks.pipeline_id))
    and (default_owner_id is null or public.is_workspace_peer(workspace_id, default_owner_id))
  );
create policy "inbound_webhooks: admins can update"
  on public.inbound_webhooks for update
  using (public.is_workspace_admin(workspace_id))
  with check (
    public.is_workspace_admin(workspace_id)
    and (pipeline_id is null or exists (
      select 1 from public.pipelines p
      where p.id = pipeline_id and p.workspace_id = inbound_webhooks.workspace_id))
    and (default_stage_id is null or exists (
      select 1 from public.pipeline_stages s
      where s.id = default_stage_id and s.pipeline_id = inbound_webhooks.pipeline_id))
    and (default_owner_id is null or public.is_workspace_peer(workspace_id, default_owner_id))
  );
create policy "inbound_webhooks: admins can delete"
  on public.inbound_webhooks for delete
  using (public.is_workspace_admin(workspace_id));

-- -----------------------------------------------------------------------------
-- 7. Estrutura do funil: leitura por quem acessa, escrita só de admin
-- -----------------------------------------------------------------------------
drop policy if exists "pipelines: admins can update" on public.pipelines;
create policy "pipelines: admins can update"
  on public.pipelines for update
  using (public.is_workspace_admin(workspace_id))
  with check (public.is_workspace_admin(workspace_id));

drop policy if exists "pipeline_stages: admins can update" on public.pipeline_stages;
create policy "pipeline_stages: admins can update"
  on public.pipeline_stages for update
  using (exists (
    select 1 from public.pipelines p
    where p.id = pipeline_stages.pipeline_id and public.is_workspace_admin(p.workspace_id)))
  with check (exists (
    select 1 from public.pipelines p
    where p.id = pipeline_stages.pipeline_id and public.is_workspace_admin(p.workspace_id)));

-- Modelo de atividade da etapa: a etapa precisa ser do mesmo workspace.
drop policy if exists "psa: admins can insert" on public.pipeline_stage_activities;
drop policy if exists "psa: admins can update" on public.pipeline_stage_activities;
create policy "psa: admins can insert"
  on public.pipeline_stage_activities for insert
  with check (
    public.is_workspace_admin(workspace_id)
    and exists (
      select 1
      from public.pipeline_stages ps
      join public.pipelines p on p.id = ps.pipeline_id
      where ps.id = pipeline_stage_activities.stage_id
        and p.workspace_id = pipeline_stage_activities.workspace_id)
  );
create policy "psa: admins can update"
  on public.pipeline_stage_activities for update
  using (public.is_workspace_admin(workspace_id))
  with check (
    public.is_workspace_admin(workspace_id)
    and exists (
      select 1
      from public.pipeline_stages ps
      join public.pipelines p on p.id = ps.pipeline_id
      where ps.id = pipeline_stage_activities.stage_id
        and p.workspace_id = pipeline_stage_activities.workspace_id)
  );

-- Etiquetas: todos leem, só admin cria, renomeia e apaga (tela de Configurações).
drop policy if exists "tags: workspace members can insert" on public.tags;
drop policy if exists "tags: workspace members can update" on public.tags;
drop policy if exists "tags: workspace members can delete" on public.tags;
create policy "tags: admins can insert"
  on public.tags for insert
  with check (public.is_workspace_admin(workspace_id));
create policy "tags: admins can update"
  on public.tags for update
  using (public.is_workspace_admin(workspace_id))
  with check (public.is_workspace_admin(workspace_id));
create policy "tags: admins can delete"
  on public.tags for delete
  using (public.is_workspace_admin(workspace_id));

-- Campos personalizados: todos leem a definição, só admin altera.
drop policy if exists "cfd: workspace members can manage" on public.custom_field_definitions;
create policy "cfd: admins can insert"
  on public.custom_field_definitions for insert
  with check (public.is_workspace_admin(workspace_id));
create policy "cfd: admins can update"
  on public.custom_field_definitions for update
  using (public.is_workspace_admin(workspace_id))
  with check (public.is_workspace_admin(workspace_id));
create policy "cfd: admins can delete"
  on public.custom_field_definitions for delete
  using (public.is_workspace_admin(workspace_id));

-- Metas do painel: todos leem, só admin define.
drop policy if exists "dashboard_goals: workspace members can insert" on public.dashboard_goals;
drop policy if exists "dashboard_goals: workspace members can update" on public.dashboard_goals;
drop policy if exists "dashboard_goals: workspace members can delete" on public.dashboard_goals;
create policy "dashboard_goals: admins can insert"
  on public.dashboard_goals for insert
  with check (public.is_workspace_admin(workspace_id));
create policy "dashboard_goals: admins can update"
  on public.dashboard_goals for update
  using (public.is_workspace_admin(workspace_id))
  with check (public.is_workspace_admin(workspace_id));
create policy "dashboard_goals: admins can delete"
  on public.dashboard_goals for delete
  using (public.is_workspace_admin(workspace_id));

-- -----------------------------------------------------------------------------
-- 8. O que pende do negócio
-- -----------------------------------------------------------------------------
-- Atividades: o negócio precisa ser acessível e do mesmo workspace da linha.
drop policy if exists "da: insert if deal accessible" on public.deal_activities;
drop policy if exists "da: update if deal accessible" on public.deal_activities;
create policy "da: insert if deal accessible"
  on public.deal_activities for insert
  with check (exists (
    select 1 from public.deals d
    where d.id = deal_activities.deal_id
      and d.workspace_id = deal_activities.workspace_id
      and public.can_access_deal(d.workspace_id, d.owner_id, d.pipeline_id)));
create policy "da: update if deal accessible"
  on public.deal_activities for update
  using (exists (
    select 1 from public.deals d
    where d.id = deal_activities.deal_id
      and public.can_access_deal(d.workspace_id, d.owner_id, d.pipeline_id)))
  with check (exists (
    select 1 from public.deals d
    where d.id = deal_activities.deal_id
      and d.workspace_id = deal_activities.workspace_id
      and public.can_access_deal(d.workspace_id, d.owner_id, d.pipeline_id)));

-- Etiquetas do negócio: negócio acessível e etiqueta do mesmo workspace.
drop policy if exists "deal_tags: insert if deal accessible" on public.deal_tags;
drop policy if exists "deal_tags: update if deal accessible" on public.deal_tags;
create policy "deal_tags: insert if deal accessible"
  on public.deal_tags for insert
  with check (
    exists (
      select 1 from public.deals d
      where d.id = deal_tags.deal_id
        and d.workspace_id = deal_tags.workspace_id
        and public.can_access_deal(d.workspace_id, d.owner_id, d.pipeline_id))
    and exists (
      select 1 from public.tags t
      where t.id = deal_tags.tag_id and t.workspace_id = deal_tags.workspace_id)
  );

-- Histórico: só leitura e inclusão, sempre em nome de quem está logado.
drop policy if exists "dh: insert if deal accessible" on public.deal_history;
drop policy if exists "dh: update if deal accessible" on public.deal_history;
drop policy if exists "dh: delete if deal accessible" on public.deal_history;
create policy "dh: insert if deal accessible"
  on public.deal_history for insert
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.deals d
      where d.id = deal_history.deal_id
        and d.workspace_id = deal_history.workspace_id
        and public.can_access_deal(d.workspace_id, d.owner_id, d.pipeline_id))
  );

-- Valores de campos personalizados: seguem a entidade.
drop policy if exists "cfv: workspace members can manage" on public.custom_field_values;
drop policy if exists "cfv: workspace members can read"   on public.custom_field_values;
create policy "cfv: read if entity accessible"
  on public.custom_field_values for select
  using (public.can_access_custom_field_entity(workspace_id, field_id, entity_id));
create policy "cfv: insert if entity accessible"
  on public.custom_field_values for insert
  with check (public.can_access_custom_field_entity(workspace_id, field_id, entity_id));
create policy "cfv: update if entity accessible"
  on public.custom_field_values for update
  using (public.can_access_custom_field_entity(workspace_id, field_id, entity_id))
  with check (public.can_access_custom_field_entity(workspace_id, field_id, entity_id));
create policy "cfv: delete if entity accessible"
  on public.custom_field_values for delete
  using (public.can_access_custom_field_entity(workspace_id, field_id, entity_id));

-- -----------------------------------------------------------------------------
-- 9. Inbox: conversas e mensagens seguem a mesma regra de leads e negócios
-- -----------------------------------------------------------------------------
drop policy if exists "conversations: workspace members can read"   on public.conversations;
drop policy if exists "conversations: workspace members can insert" on public.conversations;
drop policy if exists "conversations: workspace members can update" on public.conversations;
drop policy if exists "conversations: workspace members can delete" on public.conversations;

create policy "conversations: read scoped"
  on public.conversations for select
  using (public.can_access_conversation_row(workspace_id, assigned_to, lead_id, deal_id));
create policy "conversations: insert scoped"
  on public.conversations for insert
  with check (public.can_access_conversation_row(workspace_id, assigned_to, lead_id, deal_id));
create policy "conversations: update scoped"
  on public.conversations for update
  using (public.can_access_conversation_row(workspace_id, assigned_to, lead_id, deal_id))
  with check (workspace_id = any(array(select public.my_workspace_ids())));
create policy "conversations: delete scoped"
  on public.conversations for delete
  using (public.can_access_conversation_row(workspace_id, assigned_to, lead_id, deal_id));

drop policy if exists "messages: workspace members can read"   on public.messages;
drop policy if exists "messages: workspace members can insert" on public.messages;
drop policy if exists "messages: workspace members can update" on public.messages;
drop policy if exists "messages: workspace members can delete" on public.messages;

create policy "messages: read if conversation accessible"
  on public.messages for select
  using (public.can_access_conversation(conversation_id));
create policy "messages: insert if conversation accessible"
  on public.messages for insert
  with check (
    workspace_id = any(array(select public.my_workspace_ids()))
    and public.can_access_conversation(conversation_id));
create policy "messages: update if conversation accessible"
  on public.messages for update
  using (public.can_access_conversation(conversation_id))
  with check (
    workspace_id = any(array(select public.my_workspace_ids()))
    and public.can_access_conversation(conversation_id));
create policy "messages: delete if conversation accessible"
  on public.messages for delete
  using (public.can_access_conversation(conversation_id));

-- -----------------------------------------------------------------------------
-- 10. Conferência: nenhuma tabela do schema public pode ficar sem RLS
-- -----------------------------------------------------------------------------
do $$
declare
  v_tables text;
begin
  select string_agg(c.relname, ', ' order by c.relname)
    into v_tables
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity;

  if v_tables is not null then
    raise exception 'Tabelas sem RLS no schema public: %', v_tables;
  end if;
end $$;
