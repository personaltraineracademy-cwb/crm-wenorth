-- Login mestre: a equipe do CRM entra em uma conta de cliente por vez, com os poderes do
-- administrador daquela conta, e cada entrada fica registrada.
--
-- - platform_admins: quem é mestre. Só SQL direto no banco grava aqui.
-- - platform_access_sessions: a entrada aberta (estado) e o registro de quem entrou, em
--   qual conta, quando entrou e quando saiu. A entrada vale 12 horas.
-- - O mestre não tem linha em workspace_members: não ocupa vaga do plano nem aparece na
--   equipe. Quem abre a porta são as duas funções raiz (my_workspace_ids e
--   is_workspace_admin), das quais quase todas as regras de acesso dependem.
-- - Para quem não é mestre nada muda: a parte nova das funções não devolve nada.
--
-- Trava curta: as regras de channel_connections, workspace_invites e profiles e as chaves
-- estrangeiras pedem trava nas tabelas. Se alguma estiver ocupada por mais de 5 segundos,
-- a migração desiste em vez de deixar o site na fila (basta rodar de novo).
set local lock_timeout = '5s';

-- 1. Tabelas ------------------------------------------------------------------------------
create table if not exists public.platform_admins (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

-- E-mail e nome da conta são copiados para o registro continuar legível depois que o
-- usuário ou a conta forem apagados.
create table if not exists public.platform_access_sessions (
  id             uuid primary key default gen_random_uuid(),
  admin_id       uuid references auth.users(id) on delete set null,
  admin_email    text not null,
  workspace_id   uuid references public.workspaces(id) on delete set null,
  workspace_name text not null,
  entered_at     timestamptz not null default now(),
  expires_at     timestamptz not null,
  ended_at       timestamptz,
  ended_reason   text check (ended_reason in ('saiu', 'trocou', 'expirou')),
  constraint platform_access_sessions_ended_check
    check ((ended_at is null) = (ended_reason is null))
);

-- Uma conta por vez. É também o índice que as funções raiz consultam a cada tela: para o
-- cliente comum é uma busca que não acha nada.
create unique index if not exists platform_access_sessions_open_key
  on public.platform_access_sessions (admin_id) where ended_at is null;
-- Quem já entrou em cada conta (nome do mestre nas notas e atividades).
create index if not exists idx_platform_access_sessions_workspace
  on public.platform_access_sessions (workspace_id, admin_id);
-- Histórico do painel, do mais recente para o mais antigo.
create index if not exists idx_platform_access_sessions_entered
  on public.platform_access_sessions (entered_at desc);

-- RLS ligada e sem nenhuma regra: ninguém logado lê nem grava direto. O padrão do schema
-- public dá tudo a todos em tabela nova, por isso o revoke. A chave de serviço só lê: nem
-- um erro no servidor promove alguém ou apaga o registro.
alter table public.platform_admins enable row level security;
alter table public.platform_admins force row level security;
alter table public.platform_access_sessions enable row level security;
alter table public.platform_access_sessions force row level security;

revoke all on public.platform_admins from public, anon, authenticated, service_role;
revoke all on public.platform_access_sessions from public, anon, authenticated, service_role;
grant select on public.platform_admins to service_role;
grant select on public.platform_access_sessions to service_role;

-- 2. Quem é mestre e onde está ------------------------------------------------------------
-- Conta da entrada aberta e não vencida. Confere platform_admins toda vez: quem sai da
-- lista perde o acesso na hora, mesmo com a entrada aberta.
create or replace function public.platform_active_workspace()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return (
    select s.workspace_id
    from public.platform_access_sessions s
    where s.admin_id = (select auth.uid())
      and s.ended_at is null
      and s.expires_at > now()
      and exists (select 1 from public.platform_admins a where a.user_id = s.admin_id)
  );
end;
$$;

create or replace function public.platform_is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.platform_admins a where a.user_id = (select auth.uid())
  );
$$;

-- 3. Entrar e sair ------------------------------------------------------------------------
create or replace function public.platform_enter(p_workspace_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin uuid := (select auth.uid());
  v_email text;
  v_name  text;
  v_open  public.platform_access_sessions%rowtype;
  v_now   timestamptz;
  v_id    uuid;
begin
  -- A trava na linha do mestre põe em fila duas chamadas ao mesmo tempo (clique duplo,
  -- duas abas): a segunda só segue depois da primeira e já enxerga a entrada dela.
  perform 1 from public.platform_admins a where a.user_id = v_admin for update;
  if not found then
    raise exception 'Acesso restrito ao login mestre.' using errcode = '42501';
  end if;

  select w.name into v_name from public.workspaces w where w.id = p_workspace_id;
  if not found then
    raise exception 'Conta não encontrada.' using errcode = 'P0002';
  end if;

  select * into v_open
  from public.platform_access_sessions s
  where s.admin_id = v_admin and s.ended_at is null
  for update;

  -- Hora do relógio, lida depois das travas: a chamada pode ter esperado na fila, e com a
  -- hora do início o registro mostraria duas contas abertas ao mesmo tempo.
  v_now := clock_timestamp();

  if v_open.id is not null then
    if v_open.workspace_id = p_workspace_id and v_open.expires_at > v_now then
      return v_open.id;
    end if;
    -- Entrada vencida terminou quando venceu, não agora.
    update public.platform_access_sessions s
    set ended_at     = least(s.expires_at, v_now),
        ended_reason = case when s.expires_at <= v_now then 'expirou' else 'trocou' end
    where s.id = v_open.id;
  end if;

  select u.email into v_email from auth.users u where u.id = v_admin;

  insert into public.platform_access_sessions
    (admin_id, admin_email, workspace_id, workspace_name, entered_at, expires_at)
  values
    (v_admin, coalesce(v_email, v_admin::text), p_workspace_id, v_name, v_now, v_now + interval '12 hours')
  returning id into v_id;

  return v_id;
end;
$$;

-- Fecha a entrada de quem chama. Não exige estar em platform_admins: quem saiu da lista
-- ainda pode fechar a própria entrada, e para os outros não há nada a fechar.
create or replace function public.platform_exit()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id  uuid;
  v_now timestamptz;
begin
  select s.id into v_id
  from public.platform_access_sessions s
  where s.admin_id = (select auth.uid()) and s.ended_at is null
  for update;

  v_now := clock_timestamp();

  update public.platform_access_sessions s
  set ended_at     = least(s.expires_at, v_now),
      ended_reason = case when s.expires_at <= v_now then 'expirou' else 'saiu' end
  where s.id = v_id;
end;
$$;

-- 4. Painel -------------------------------------------------------------------------------
-- Uma linha por conta, com cada tabela somada uma vez só. A última mensagem sai do índice
-- (workspace_id, provider_timestamp), sem varrer as mensagens.
create or replace function public.platform_accounts()
returns table (
  id                    uuid,
  name                  text,
  plan                  text,
  created_at            timestamptz,
  owner_name            text,
  owner_email           text,
  owner_last_sign_in_at timestamptz,
  members               int,
  leads                 int,
  leads_30d             int,
  open_deals            int,
  open_value            numeric,
  won_deals_30d         int,
  whatsapp_connected    boolean,
  last_activity_at      timestamptz,
  is_test               boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not public.platform_is_admin() then
    raise exception 'Acesso restrito ao login mestre.' using errcode = '42501';
  end if;

  return query
  with m as (
    select wm.workspace_id, count(*)::int as total, max(u.last_sign_in_at) as last_sign_in
    from public.workspace_members wm
    join auth.users u on u.id = wm.user_id
    group by wm.workspace_id
  ), l as (
    select ld.workspace_id,
           count(*)::int as total,
           (count(*) filter (where ld.created_at >= now() - interval '30 days'))::int as recent,
           max(ld.created_at) as last_created
    from public.leads ld
    group by ld.workspace_id
  ), d as (
    select dl.workspace_id,
           (count(*) filter (where dl.status = 'open'))::int as open_total,
           coalesce(sum(dl.value) filter (where dl.status = 'open'), 0) as open_value,
           (count(*) filter (where dl.status = 'won' and dl.closed_at >= now() - interval '30 days'))::int as won_recent,
           max(dl.updated_at) as last_updated
    from public.deals dl
    group by dl.workspace_id
  )
  select
    w.id,
    w.name,
    w.plan::text,
    w.created_at,
    nullif(btrim(p.full_name), ''),
    o.email::text,
    o.last_sign_in_at,
    coalesce(m.total, 0),
    coalesce(l.total, 0),
    coalesce(l.recent, 0),
    coalesce(d.open_total, 0),
    coalesce(d.open_value, 0),
    coalesce(d.won_recent, 0),
    exists (
      select 1 from public.channel_connections c
      where c.workspace_id = w.id
        and c.status = 'connected'
        and c.provider in ('whatsapp_waha', 'whatsapp_zapi', 'whatsapp_cloud')
    ),
    greatest(l.last_created, d.last_updated, msg.last_message, m.last_sign_in),
    m.total is null or coalesce(o.email ~* '[@.](local|example|test)$', false)
  from public.workspaces w
  left join auth.users o on o.id = w.owner_id
  left join public.profiles p on p.id = w.owner_id
  left join m on m.workspace_id = w.id
  left join l on l.workspace_id = w.id
  left join d on d.workspace_id = w.id
  left join lateral (
    select max(ms.provider_timestamp) as last_message
    from public.messages ms
    where ms.workspace_id = w.id
  ) msg on true
  order by w.created_at desc, w.id;
end;
$$;

create or replace function public.platform_access_history(p_limit int default 50)
returns table (
  id             uuid,
  admin_email    text,
  workspace_id   uuid,
  workspace_name text,
  entered_at     timestamptz,
  expires_at     timestamptz,
  ended_at       timestamptz,
  ended_reason   text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not public.platform_is_admin() then
    raise exception 'Acesso restrito ao login mestre.' using errcode = '42501';
  end if;

  return query
  select s.id, s.admin_email, s.workspace_id, s.workspace_name,
         s.entered_at, s.expires_at, s.ended_at, s.ended_reason
  from public.platform_access_sessions s
  order by s.entered_at desc, s.id
  limit least(greatest(coalesce(p_limit, 50), 1), 200);
end;
$$;

-- 5. Funções raiz: o que já valia + a conta aberta pelo mestre ------------------------------
-- Estas duas rodam uma vez por LINHA lida (can_access_lead, can_access_deal...). Passam de
-- sql para plpgsql porque a função em sql refaz o plano a cada chamada: com a consulta a
-- mais, as telas do cliente ficariam até 2x mais lentas. Em plpgsql o plano fica guardado na
-- conexão e elas ficam mais rápidas do que eram. O resultado para quem não é mestre é o mesmo.
create or replace function public.my_workspace_ids()
returns setof uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_platform uuid;
begin
  return query
    select wm.workspace_id
    from public.workspace_members wm
    where wm.user_id = (select auth.uid());

  v_platform := public.platform_active_workspace();
  if v_platform is not null then
    return next v_platform;
  end if;
end;
$$;

create or replace function public.is_workspace_admin(p_workspace_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  return exists (
    select 1 from public.workspace_members wm
    where wm.workspace_id = p_workspace_id
      and wm.user_id = (select auth.uid())
      and wm.role = 'admin'
  )
  or coalesce(p_workspace_id = public.platform_active_workspace(), false);
end;
$$;

-- 6. Regras que conferiam o administrador à mão, sem passar pela função raiz ----------------
drop policy if exists "channel_connections: workspace admins can read" on public.channel_connections;
create policy "channel_connections: workspace admins can read"
  on public.channel_connections for select
  using (public.is_workspace_admin(workspace_id));

drop policy if exists "channel_connections: workspace admins can delete" on public.channel_connections;
create policy "channel_connections: workspace admins can delete"
  on public.channel_connections for delete
  using (public.is_workspace_admin(workspace_id));

drop policy if exists "invites: admins can read" on public.workspace_invites;
create policy "invites: admins can read"
  on public.workspace_invites for select
  using (public.is_workspace_admin(workspace_id));

drop policy if exists "invites: admins can insert" on public.workspace_invites;
create policy "invites: admins can insert"
  on public.workspace_invites for insert
  with check (public.is_workspace_admin(workspace_id));

drop policy if exists "invites: admins can delete" on public.workspace_invites;
create policy "invites: admins can delete"
  on public.workspace_invites for delete
  using (public.is_workspace_admin(workspace_id));

-- 7. Nomes ----------------------------------------------------------------------------------
-- Perfis que a regra antiga (colegas de workspace) não cobre por causa do login mestre:
--   - o mestre lê o perfil dos membros da conta em que está;
--   - quem é da conta lê o perfil do mestre que já entrou nela, também depois de ele sair
--     ou deixar de ser mestre, para o nome não sumir das notas antigas.
-- Devolve a lista de uma vez para a regra calcular uma vez por consulta, não por perfil.
create or replace function public.platform_visible_profile_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select wm.user_id
  from public.workspace_members wm
  where wm.workspace_id = (select public.platform_active_workspace())
  union
  select s.admin_id
  from public.platform_access_sessions s
  where s.admin_id is not null
    and s.workspace_id = any (array(select public.my_workspace_ids()));
$$;

-- Só para quem está logado: o visitante não pode executar a função acima.
drop policy if exists "profiles: login mestre" on public.profiles;
create policy "profiles: login mestre"
  on public.profiles for select
  to authenticated
  using (id = any (array(select public.platform_visible_profile_ids())));

-- 8. Quem pode chamar -------------------------------------------------------------------------
-- O padrão do schema public libera função nova para todos, inclusive visitante.
revoke all on function public.platform_active_workspace() from public, anon;
revoke all on function public.platform_is_admin() from public, anon;
revoke all on function public.platform_enter(uuid) from public, anon;
revoke all on function public.platform_exit() from public, anon;
revoke all on function public.platform_accounts() from public, anon;
revoke all on function public.platform_access_history(int) from public, anon;
revoke all on function public.platform_visible_profile_ids() from public, anon;

grant execute on function public.platform_active_workspace() to authenticated, service_role;
grant execute on function public.platform_is_admin() to authenticated, service_role;
grant execute on function public.platform_enter(uuid) to authenticated, service_role;
grant execute on function public.platform_exit() to authenticated, service_role;
grant execute on function public.platform_accounts() to authenticated, service_role;
grant execute on function public.platform_access_history(int) to authenticated, service_role;
grant execute on function public.platform_visible_profile_ids() to authenticated, service_role;
