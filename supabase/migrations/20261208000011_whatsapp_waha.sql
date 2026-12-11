-- WhatsApp por QR code (WAHA), parte 2.
--
-- 1. Conversas e mensagens: campos que o WhatsApp por QR code precisa.
-- 2. Canal WAHA: um por workspace, uma sessão por canal, um número conectado
--    em um lugar só.
-- 3. Plano Free: o limite de 1 canal conectado passa a valer também no banco.
-- 4. "Novas conversas": configuração, por workspace, do funil que recebe o
--    lead de cada conversa nova (padrão: ligado, no funil mais antigo).
-- 5. Regra que cria o lead e o negócio de uma conversa nova, de uma vez só.
-- 6. Tarefa agendada que confere as sessões e busca mensagens perdidas.

-- -----------------------------------------------------------------------------
-- 1. Conversas e mensagens
-- -----------------------------------------------------------------------------
-- O WhatsApp passou a identificar contatos por um código próprio ("LID") em vez
-- do telefone. provider_thread_id continua sendo o telefone quando ele é
-- conhecido (como nos outros canais); provider_contact_ref guarda o endereço
-- exato que o WhatsApp usou, que é para onde a resposta deve ir.
alter table public.conversations
  add column if not exists provider_contact_ref text;

create index if not exists idx_conversations_contact_ref
  on public.conversations (channel_connection_id, provider_contact_ref)
  where provider_contact_ref is not null;

comment on column public.conversations.provider_contact_ref is
  'Endereço do contato no provedor (ex.: 123@lid ou 5511...@c.us no WAHA). Usado para responder e para reconhecer o contato.';

-- Quando a conversa foi mandada para o funil. Cada conversa vai uma vez só: se o
-- lead ou o negócio for apagado depois, a próxima mensagem não cria tudo de novo.
alter table public.conversations
  add column if not exists routed_at timestamptz;

comment on column public.conversations.routed_at is
  'Quando a conversa virou lead e negócio automaticamente. Preenchido = não cria de novo.';

-- Mensagem editada ou apagada pelo contato (ou pelo atendente no celular).
alter table public.messages
  add column if not exists edited_at timestamptz,
  add column if not exists deleted_at timestamptz;

-- -----------------------------------------------------------------------------
-- 2. Canal WAHA
-- -----------------------------------------------------------------------------
-- Um canal WAHA por workspace: reconectar reaproveita a mesma linha, e o
-- histórico de conversas continua no mesmo lugar.
create unique index if not exists channel_connections_waha_workspace_key
  on public.channel_connections (workspace_id)
  where provider = 'whatsapp_waha';

-- Cada canal tem a sua sessão no servidor WAHA.
create unique index if not exists channel_connections_waha_session_key
  on public.channel_connections ((external_config->>'sessionName'))
  where provider = 'whatsapp_waha' and external_config->>'sessionName' is not null;

-- O mesmo número não fica conectado em dois workspaces (mesma regra dos outros canais).
create unique index if not exists channel_connections_waha_connected_key
  on public.channel_connections ((external_config->>'phone'))
  where provider = 'whatsapp_waha' and status = 'connected' and external_config->>'phone' is not null;

-- Grava só as chaves informadas do external_config, de uma vez (sem ler antes).
-- A conferência periódica, os avisos do WAHA e a tela gravam no mesmo canal ao
-- mesmo tempo; regravar o JSON inteiro faria um desfazer o que o outro gravou.
create or replace function public.patch_channel_config(p_connection_id uuid, p_patch jsonb)
returns void
language sql security definer
set search_path = ''
as $$
  update public.channel_connections c
  set external_config = coalesce(c.external_config, '{}'::jsonb) || coalesce(p_patch, '{}'::jsonb)
  where c.id = p_connection_id;
$$;

revoke all on function public.patch_channel_config(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.patch_channel_config(uuid, jsonb) to service_role;

-- -----------------------------------------------------------------------------
-- 3. Plano Free: 1 canal conectado
-- -----------------------------------------------------------------------------
-- Antes a regra só existia no código de cada tela de conexão. Agora o banco
-- recusa o segundo canal conectado em qualquer caminho.
create or replace function public.enforce_free_channel_limit()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare
  v_plan  public.workspace_plan;
  v_count integer;
begin
  if new.status is distinct from 'connected' then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.status = 'connected' then
    return new;
  end if;

  select w.plan into v_plan from public.workspaces w where w.id = new.workspace_id;
  if v_plan is distinct from 'free' then
    return new;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('pf_channel_limit:' || new.workspace_id::text, 0));

  select count(*) into v_count
  from public.channel_connections c
  where c.workspace_id = new.workspace_id and c.status = 'connected' and c.id <> new.id;
  if v_count >= 1 then
    raise exception 'O plano Free permite 1 canal conectado. Desconecte o canal atual ou faça o upgrade para o Pro.'
      using errcode = 'PF004';
  end if;

  return new;
end;
$$;

drop trigger if exists channel_connections_enforce_free_limit on public.channel_connections;
create trigger channel_connections_enforce_free_limit
  before insert or update of status on public.channel_connections
  for each row execute function public.enforce_free_channel_limit();

-- -----------------------------------------------------------------------------
-- 4. Configuração de "Novas conversas"
-- -----------------------------------------------------------------------------
-- Sem linha = padrão: ligado, funil mais antigo do workspace, primeira etapa
-- aberta, responsável = quem conectou o canal.
create table if not exists public.workspace_inbox_settings (
  workspace_id      uuid primary key references public.workspaces (id) on delete cascade,
  auto_lead_enabled boolean not null default true,
  pipeline_id       uuid references public.pipelines (id) on delete set null,
  stage_id          uuid references public.pipeline_stages (id) on delete set null,
  owner_id          uuid references auth.users (id) on delete set null,
  updated_by        uuid references auth.users (id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

comment on table public.workspace_inbox_settings is
  'Para onde vai o lead de cada conversa nova (WhatsApp, Instagram). Campo vazio = padrão do workspace.';

drop trigger if exists set_workspace_inbox_settings_updated_at on public.workspace_inbox_settings;
create trigger set_workspace_inbox_settings_updated_at
  before update on public.workspace_inbox_settings
  for each row execute procedure public.set_updated_at();

-- Quem pode ser responsável por negócios de um funil: Admin do workspace, ou
-- Membro que participa do funil (senão ele não enxergaria o negócio).
create or replace function public.user_can_own_deals_in(p_workspace_id uuid, p_user_id uuid, p_pipeline_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.workspace_members wm
    where wm.workspace_id = p_workspace_id and wm.user_id = p_user_id
      and (
        wm.role = 'admin'
        or exists (
          select 1 from public.pipeline_members pm
          where pm.pipeline_id = p_pipeline_id and pm.user_id = p_user_id
        )
      )
  );
$$;

-- Só as regras do banco usam (rodam como dono). Usuário logado não chama: a
-- resposta revelaria o papel de uma pessoa em outro workspace.
revoke all on function public.user_can_own_deals_in(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.user_can_own_deals_in(uuid, uuid, uuid) to service_role;

-- Funil que recebe as conversas novas: o escolhido, ou o mais antigo do workspace.
create or replace function public.inbox_target_pipeline(p_workspace_id uuid, p_pipeline_id uuid)
returns uuid
language sql stable security definer
set search_path = ''
as $$
  select coalesce(
    (select p.id from public.pipelines p where p.id = p_pipeline_id and p.workspace_id = p_workspace_id),
    (select p.id from public.pipelines p where p.workspace_id = p_workspace_id order by p.created_at, p.id limit 1)
  );
$$;

revoke all on function public.inbox_target_pipeline(uuid, uuid) from public, anon, authenticated;
grant execute on function public.inbox_target_pipeline(uuid, uuid) to service_role;

-- Recusa escolha inválida feita pela tela. Quando um funil, etapa ou pessoa é
-- apagado depois (o banco zera o campo sozinho), o que sobrou e deixou de valer
-- volta ao padrão em vez de travar a exclusão.
create or replace function public.workspace_inbox_settings_validate()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare
  v_pipeline      uuid;
  v_same_pipeline boolean := tg_op = 'UPDATE' and new.pipeline_id is not distinct from old.pipeline_id;
  v_same_stage    boolean := tg_op = 'UPDATE' and new.stage_id is not distinct from old.stage_id;
  v_same_owner    boolean := tg_op = 'UPDATE' and new.owner_id is not distinct from old.owner_id;
begin
  if new.pipeline_id is not null and not exists (
    select 1 from public.pipelines p where p.id = new.pipeline_id and p.workspace_id = new.workspace_id
  ) then
    if v_same_pipeline then
      new.pipeline_id := null;  -- o funil está sendo apagado
    else
      raise exception 'O funil escolhido não é deste workspace.' using errcode = '23514';
    end if;
  end if;

  if new.stage_id is not null then
    if new.pipeline_id is null then
      if v_same_stage then
        new.stage_id := null;  -- a etapa era do funil que saiu
      else
        raise exception 'Escolha o funil antes de escolher a etapa.' using errcode = '23514';
      end if;
    elsif not exists (
      select 1 from public.pipeline_stages s
      where s.id = new.stage_id and s.pipeline_id = new.pipeline_id and s.status_kind = 'open'
    ) then
      if v_same_stage and v_same_pipeline then
        new.stage_id := null;  -- a etapa foi apagada ou deixou de ser aberta
      else
        raise exception 'A etapa escolhida precisa ser uma etapa aberta do funil escolhido.' using errcode = '23514';
      end if;
    end if;
  end if;

  if new.owner_id is not null then
    v_pipeline := public.inbox_target_pipeline(new.workspace_id, new.pipeline_id);
    if not public.user_can_own_deals_in(new.workspace_id, new.owner_id, v_pipeline) then
      if v_same_owner then
        new.owner_id := null;  -- a pessoa perdeu o acesso ao funil que passou a valer
      else
        raise exception 'O responsável escolhido precisa ter acesso ao funil escolhido.' using errcode = '23514';
      end if;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists workspace_inbox_settings_validate on public.workspace_inbox_settings;
create trigger workspace_inbox_settings_validate
  before insert or update on public.workspace_inbox_settings
  for each row execute function public.workspace_inbox_settings_validate();

alter table public.workspace_inbox_settings enable row level security;
alter table public.workspace_inbox_settings force row level security;

drop policy if exists "workspace_inbox_settings: admins read" on public.workspace_inbox_settings;
create policy "workspace_inbox_settings: admins read"
  on public.workspace_inbox_settings for select
  using (public.is_workspace_admin(workspace_id));

drop policy if exists "workspace_inbox_settings: admins insert" on public.workspace_inbox_settings;
create policy "workspace_inbox_settings: admins insert"
  on public.workspace_inbox_settings for insert
  with check (public.is_workspace_admin(workspace_id));

drop policy if exists "workspace_inbox_settings: admins update" on public.workspace_inbox_settings;
create policy "workspace_inbox_settings: admins update"
  on public.workspace_inbox_settings for update
  using (public.is_workspace_admin(workspace_id))
  with check (public.is_workspace_admin(workspace_id));

revoke all on public.workspace_inbox_settings from anon;
revoke truncate, references, trigger, delete on public.workspace_inbox_settings from authenticated;
grant select, insert, update on public.workspace_inbox_settings to authenticated;
grant all on public.workspace_inbox_settings to service_role;

-- -----------------------------------------------------------------------------
-- 5. Conversa nova vira lead e negócio
-- -----------------------------------------------------------------------------
-- Chamada só pelo servidor (chave de serviço), depois de gravar a conversa.
-- Tudo acontece numa transação, com a conversa travada: duas mensagens que
-- chegam juntas não criam dois leads nem dois negócios.
--
-- Regras:
--  - desligado nas configurações: não faz nada;
--  - a conversa já tem negócio, ou já foi para o funil uma vez: não faz nada;
--  - lead: o da conversa, ou o que o servidor achou pelo telefone, ou um novo;
--  - negócio: se o lead já tem negócio aberto, a conversa é ligada a ele (não
--    duplica); senão cria um na etapa de entrada do funil configurado;
--  - responsável: o configurado; senão quem conectou o canal; senão o dono do
--    workspace (sempre alguém que enxerga o funil);
--  - plano Free no limite de leads: a conversa fica sem lead (status
--    'lead_limit') e nada quebra.
create or replace function public.route_new_conversation(
  p_conversation_id  uuid,
  p_existing_lead_id uuid default null,
  p_contact_name     text default null,
  p_phone            text default null,
  p_instagram        text default null
)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_conv        public.conversations%rowtype;
  v_enabled     boolean := true;
  v_cfg_pipe    uuid;
  v_cfg_stage   uuid;
  v_cfg_owner   uuid;
  v_connected   uuid;
  v_ws_owner    uuid;
  v_pipeline_id uuid;
  v_stage_id    uuid;
  v_owner_id    uuid;
  v_lead_id     uuid;
  v_deal_id     uuid;
  v_name        text;
  v_phone       text;
  v_origin      text;
  v_new_lead    boolean := false;
  v_new_deal    boolean := false;
begin
  select * into v_conv from public.conversations c where c.id = p_conversation_id for update;
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;
  -- Já tem negócio, ou já foi para o funil uma vez (o lead ou o negócio pode ter
  -- sido apagado de propósito depois): não cria de novo.
  if v_conv.deal_id is not null or v_conv.routed_at is not null then
    return jsonb_build_object('status', 'already_routed', 'lead_id', v_conv.lead_id, 'deal_id', v_conv.deal_id);
  end if;

  select s.auto_lead_enabled, s.pipeline_id, s.stage_id, s.owner_id
    into v_enabled, v_cfg_pipe, v_cfg_stage, v_cfg_owner
  from public.workspace_inbox_settings s
  where s.workspace_id = v_conv.workspace_id;
  if found and not v_enabled then
    return jsonb_build_object('status', 'disabled');
  end if;

  v_pipeline_id := public.inbox_target_pipeline(v_conv.workspace_id, v_cfg_pipe);
  if v_pipeline_id is null then
    return jsonb_build_object('status', 'no_pipeline');
  end if;

  -- Etapa: a configurada (se ainda é uma etapa aberta deste funil) ou a primeira aberta.
  select s.id into v_stage_id
  from public.pipeline_stages s
  where s.id = v_cfg_stage and s.pipeline_id = v_pipeline_id and s.status_kind = 'open';
  if v_stage_id is null then
    select s.id into v_stage_id
    from public.pipeline_stages s
    where s.pipeline_id = v_pipeline_id and s.status_kind = 'open'
    order by s.order_index, s.created_at, s.id
    limit 1;
  end if;
  if v_stage_id is null then
    return jsonb_build_object('status', 'no_stage');
  end if;

  -- Responsável: o primeiro desta lista que enxerga o funil.
  select c.connected_by into v_connected
  from public.channel_connections c where c.id = v_conv.channel_connection_id;
  select w.owner_id into v_ws_owner from public.workspaces w where w.id = v_conv.workspace_id;

  select candidate into v_owner_id
  from unnest(array[v_cfg_owner, v_conv.assigned_to, v_connected, v_ws_owner]) with ordinality as t(candidate, ord)
  where candidate is not null
    and public.user_can_own_deals_in(v_conv.workspace_id, candidate, v_pipeline_id)
  order by ord
  limit 1;
  if v_owner_id is null then
    return jsonb_build_object('status', 'no_owner');
  end if;

  -- Lead
  v_lead_id := v_conv.lead_id;
  if v_lead_id is null and p_existing_lead_id is not null then
    select l.id into v_lead_id
    from public.leads l
    where l.id = p_existing_lead_id and l.workspace_id = v_conv.workspace_id;
  end if;

  v_name := nullif(btrim(coalesce(p_contact_name, v_conv.contact_name, '')), '');
  v_phone := nullif(btrim(coalesce(p_phone, '')), '');
  if v_name is null then
    v_name := coalesce(v_phone, nullif(btrim(coalesce(p_instagram, '')), ''), 'Contato sem nome');
  end if;
  v_name := left(v_name, 200);
  v_origin := case when v_conv.provider = 'instagram' then 'Instagram' else 'WhatsApp' end;

  if v_lead_id is null then
    begin
      insert into public.leads (workspace_id, owner_id, name, phone, whatsapp, instagram, status, origin)
      values (
        v_conv.workspace_id, v_owner_id, v_name, v_phone, v_phone,
        nullif(btrim(coalesce(p_instagram, '')), ''), 'new', v_origin
      )
      returning id into v_lead_id;
      v_new_lead := true;
    exception when sqlstate 'PF001' then
      return jsonb_build_object('status', 'lead_limit');
    end;
  end if;

  -- Negócio: reaproveita o negócio aberto mais recente do lead, se houver.
  select d.id into v_deal_id
  from public.deals d
  where d.lead_id = v_lead_id and d.workspace_id = v_conv.workspace_id and d.status = 'open'
  order by d.created_at desc, d.id
  limit 1;

  if v_deal_id is null then
    insert into public.deals (workspace_id, lead_id, owner_id, title, pipeline_id, stage_id, acquisition_channel)
    values (v_conv.workspace_id, v_lead_id, v_owner_id, v_name, v_pipeline_id, v_stage_id, v_origin)
    returning id into v_deal_id;
    v_new_deal := true;
  end if;

  update public.conversations c
  set lead_id = v_lead_id, deal_id = v_deal_id, routed_at = now()
  where c.id = v_conv.id;

  return jsonb_build_object(
    'status', 'routed',
    'lead_id', v_lead_id,
    'deal_id', v_deal_id,
    'created_lead', v_new_lead,
    'created_deal', v_new_deal
  );
end;
$$;

revoke all on function public.route_new_conversation(uuid, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.route_new_conversation(uuid, uuid, text, text, text) to service_role;

-- -----------------------------------------------------------------------------
-- 6. Tarefa agendada: conferir as sessões do WhatsApp e buscar mensagens perdidas
-- -----------------------------------------------------------------------------
-- Mesmo padrão das outras tarefas: endereço e segredo vêm do Vault; sem o
-- segredo 'vercel_cron_secret', não chama nada.
do $$
declare
  job_id integer;
begin
  for job_id in select jobid from cron.job where jobname = 'pipeflow-waha-sync'
  loop
    perform cron.unschedule(job_id);
  end loop;
end $$;

select cron.schedule(
  'pipeflow-waha-sync',
  '*/5 * * * *',
  $job$
    select net.http_get(
      url := rtrim(coalesce(
               (select decrypted_secret from vault.decrypted_secrets where name = 'app_base_url' limit 1),
               'https://pipeflow-crm-xi.vercel.app'), '/')
             || '/api/cron/waha-sync',
      headers := jsonb_build_object('Authorization', 'Bearer ' || s.decrypted_secret)
    )
    from vault.decrypted_secrets s
    where s.name = 'vercel_cron_secret'
    limit 1;
  $job$
);

-- -----------------------------------------------------------------------------
-- 7. Busca de mensagem pelo código do provedor
-- -----------------------------------------------------------------------------
-- Avisos de entrega, leitura, edição e exclusão chegam só com o código da
-- mensagem; a conferência periódica também consulta por ele.
create index if not exists idx_messages_provider_message_id
  on public.messages (workspace_id, provider_message_id)
  where provider_message_id is not null;

notify pgrst, 'reload schema';
