-- Painel mestre: ficha da conta e troca de plano pela equipe do CRM.
--
-- O plano de uma conta passa a ter duas fontes, que nunca se misturam:
--   - workspaces.billing_plan: o que a assinatura do Stripe garante (só o webhook grava);
--   - platform_plan_grants:    o Pro liberado pela equipe, com motivo e validade.
-- workspaces.plan continua sendo o plano que VALE (limites, telas, API): Pro se qualquer uma
-- das duas garantir; senão, grátis. Assim o webhook não desfaz o que a equipe liberou, e o
-- que a equipe liberou não esconde nem cancela uma assinatura paga.
--
-- Toda troca fica em platform_plan_events, que ninguém edita nem apaga pelo app.
-- As validades são dias do calendário de Brasília; o último dia vale inteiro.
--
-- Trava curta: a coluna nova pede trava em workspaces. Ocupada por mais de 5 segundos, a
-- migração desiste em vez de deixar o site na fila (basta rodar de novo).
set local lock_timeout = '5s';

-- 1. O que a assinatura paga garante ------------------------------------------------------
alter table public.workspaces
  add column if not exists billing_plan public.workspace_plan not null default 'free';

update public.workspaces
set billing_plan = 'pro'
where plan = 'pro' and stripe_subscription_id is not null and billing_plan <> 'pro';

-- 2. Tabelas ------------------------------------------------------------------------------
create table if not exists public.platform_plan_grants (
  workspace_id uuid primary key references public.workspaces(id) on delete cascade,
  reason       text not null check (reason in ('pago_por_fora', 'cortesia', 'teste', 'parceria', 'compensacao', 'outro')),
  note         text check (char_length(note) <= 500),
  expires_on   date,                 -- último dia de Pro; null = sem prazo
  granted_at   timestamptz not null default now(),
  granted_by   uuid references auth.users(id) on delete set null
);

create index if not exists idx_platform_plan_grants_expires
  on public.platform_plan_grants (expires_on) where expires_on is not null;
create index if not exists idx_platform_plan_grants_granted_by
  on public.platform_plan_grants (granted_by);

-- E-mail e nome da conta são copiados para o registro continuar legível depois que o
-- usuário ou a conta forem apagados. admin_email vazio = o sistema (validade ou Stripe).
create table if not exists public.platform_plan_events (
  id             bigint generated always as identity primary key,
  workspace_id   uuid references public.workspaces(id) on delete set null,
  workspace_name text not null,
  kind           text not null check (kind in
                   ('liberado', 'alterado', 'retirado', 'venceu', 'assinou', 'assinatura_encerrada')),
  plan_before    text not null check (plan_before in ('free', 'pro')),
  plan_after     text not null check (plan_after in ('free', 'pro')),
  expires_before date,
  expires_after  date,
  reason         text,
  note           text,
  admin_id       uuid references auth.users(id) on delete set null,
  admin_email    text,
  created_at     timestamptz not null default now()
);

create index if not exists idx_platform_plan_events_workspace
  on public.platform_plan_events (workspace_id, id desc);
create index if not exists idx_platform_plan_events_admin
  on public.platform_plan_events (admin_id);

-- Como em platform_admins: RLS sem regra nenhuma, e a chave de serviço só lê. Quem grava são
-- as funções daqui.
alter table public.platform_plan_grants enable row level security;
alter table public.platform_plan_grants force row level security;
alter table public.platform_plan_events enable row level security;
alter table public.platform_plan_events force row level security;

revoke all on public.platform_plan_grants from public, anon, authenticated, service_role;
revoke all on public.platform_plan_events from public, anon, authenticated, service_role;
grant select on public.platform_plan_grants to service_role;
grant select on public.platform_plan_events to service_role;

-- Contas que já estavam no Pro sem assinatura (liberadas à mão no banco) continuam no Pro.
insert into public.platform_plan_grants (workspace_id, reason, note, granted_at)
select w.id, 'outro', 'Já estava no Pro antes do controle de planos.', now()
from public.workspaces w
where w.plan = 'pro' and w.billing_plan = 'free'
on conflict (workspace_id) do nothing;

-- 3. Regra do plano que vale ----------------------------------------------------------------
create or replace function public.platform_today()
returns date
language sql
stable
set search_path = ''
as $$
  select (now() at time zone 'America/Sao_Paulo')::date;
$$;

create or replace function public.platform_effective_plan(p_workspace_id uuid)
returns public.workspace_plan
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when w.billing_plan = 'pro'
      or exists (
        select 1 from public.platform_plan_grants g
        where g.workspace_id = w.id
          and (g.expires_on is null or g.expires_on >= public.platform_today())
      )
    then 'pro'::public.workspace_plan
    else 'free'::public.workspace_plan
  end
  from public.workspaces w
  where w.id = p_workspace_id;
$$;

-- 4. Troca feita pela equipe ------------------------------------------------------------------
-- p_seen_event: a última troca que a tela conhecia (null = nenhuma). Se outra pessoa ou o
-- Stripe mudou o plano nesse meio-tempo, a troca é recusada em vez de passar por cima.
--
-- Erros: 42501 não é mestre | P0002 conta não existe | PF010 dado inválido
--        PF011 a conta tem assinatura paga | PF012 o plano mudou depois que a tela abriu
--        PF013 nada mudou
create or replace function public.platform_set_plan(
  p_workspace_id uuid,
  p_plan         text,
  p_reason       text,
  p_note         text   default null,
  p_expires_on   date   default null,
  p_seen_event   bigint default null
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin  uuid := (select auth.uid());
  v_email  text;
  v_note   text := nullif(btrim(p_note), '');
  v_ws     public.workspaces%rowtype;
  v_grant  public.platform_plan_grants%rowtype;
  v_last   bigint;
  v_after  public.workspace_plan;
  v_kind   text;
begin
  if not public.platform_is_admin() then
    raise exception 'Acesso restrito ao login mestre.' using errcode = '42501';
  end if;

  if p_plan is null or p_plan not in ('free', 'pro') then
    raise exception 'Plano inválido.' using errcode = 'PF010';
  end if;
  if p_reason is null
     or (p_plan = 'pro' and p_reason not in ('pago_por_fora', 'cortesia', 'teste', 'parceria', 'compensacao', 'outro'))
     or (p_plan = 'free' and p_reason not in ('fim_do_acordo', 'pedido_do_cliente', 'engano', 'outro')) then
    raise exception 'Escolha o motivo da troca.' using errcode = 'PF010';
  end if;
  if p_reason = 'outro' and v_note is null then
    raise exception 'Escreva qual foi o motivo.' using errcode = 'PF010';
  end if;
  if char_length(v_note) > 500 then
    raise exception 'A anotação passa de 500 letras.' using errcode = 'PF010';
  end if;
  if p_expires_on is not null
     and (p_plan = 'free'
          or p_expires_on < public.platform_today()
          or p_expires_on > public.platform_today() + 3660) then
    raise exception 'Data de validade inválida.' using errcode = 'PF010';
  end if;

  -- A trava na conta põe em fila duas trocas ao mesmo tempo (duas pessoas, ou o Stripe).
  select * into v_ws from public.workspaces w where w.id = p_workspace_id for update;
  if not found then
    raise exception 'Conta não encontrada.' using errcode = 'P0002';
  end if;

  select max(e.id) into v_last from public.platform_plan_events e where e.workspace_id = p_workspace_id;
  if v_last is distinct from p_seen_event then
    raise exception 'O plano desta conta mudou depois que a tela foi aberta.' using errcode = 'PF012';
  end if;

  if v_ws.billing_plan = 'pro' then
    raise exception 'Esta conta tem assinatura paga; a troca é feita no Stripe.' using errcode = 'PF011';
  end if;

  select * into v_grant from public.platform_plan_grants g where g.workspace_id = p_workspace_id;

  if p_plan = 'pro' then
    if v_ws.plan = 'pro' and v_grant.workspace_id is not null
       and v_grant.expires_on is not distinct from p_expires_on
       and v_grant.reason = p_reason
       and v_grant.note is not distinct from v_note then
      raise exception 'Nada mudou: o plano já está assim.' using errcode = 'PF013';
    end if;

    insert into public.platform_plan_grants as g (workspace_id, reason, note, expires_on, granted_at, granted_by)
    values (p_workspace_id, p_reason, v_note, p_expires_on, now(), v_admin)
    on conflict (workspace_id) do update
      set reason = excluded.reason, note = excluded.note, expires_on = excluded.expires_on,
          granted_at = excluded.granted_at, granted_by = excluded.granted_by;
    v_kind := case when v_ws.plan = 'pro' then 'alterado' else 'liberado' end;
  else
    if v_ws.plan = 'free' and v_grant.workspace_id is null then
      raise exception 'Nada mudou: o plano já está assim.' using errcode = 'PF013';
    end if;
    delete from public.platform_plan_grants g where g.workspace_id = p_workspace_id;
    v_kind := 'retirado';
  end if;

  v_after := public.platform_effective_plan(p_workspace_id);
  update public.workspaces w set plan = v_after where w.id = p_workspace_id and w.plan <> v_after;

  select u.email into v_email from auth.users u where u.id = v_admin;

  insert into public.platform_plan_events
    (workspace_id, workspace_name, kind, plan_before, plan_after, expires_before, expires_after,
     reason, note, admin_id, admin_email, created_at)
  values
    (p_workspace_id, v_ws.name, v_kind, v_ws.plan::text, v_after::text, v_grant.expires_on, p_expires_on,
     p_reason, v_note, v_admin, coalesce(v_email, v_admin::text), clock_timestamp());

  return v_after::text;
end;
$$;

-- 5. O que o Stripe informa ---------------------------------------------------------------------
-- Chamada pelo webhook, sempre com o estado atual da assinatura. Não toca no que a equipe liberou.
create or replace function public.apply_billing_state(
  p_workspace_id    uuid,
  p_billing_plan    text,
  p_customer_id     text,
  p_subscription_id text
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ws    public.workspaces%rowtype;
  v_after public.workspace_plan;
begin
  select * into v_ws from public.workspaces w where w.id = p_workspace_id for update;
  if not found then
    raise exception 'Conta não encontrada.' using errcode = 'P0002';
  end if;

  update public.workspaces w
  set billing_plan           = p_billing_plan::public.workspace_plan,
      stripe_customer_id     = p_customer_id,
      stripe_subscription_id = p_subscription_id
  where w.id = p_workspace_id;

  v_after := public.platform_effective_plan(p_workspace_id);
  update public.workspaces w set plan = v_after where w.id = p_workspace_id and w.plan <> v_after;

  if v_ws.billing_plan::text <> p_billing_plan then
    insert into public.platform_plan_events
      (workspace_id, workspace_name, kind, plan_before, plan_after, created_at)
    values
      (p_workspace_id, v_ws.name,
       case when p_billing_plan = 'pro' then 'assinou' else 'assinatura_encerrada' end,
       v_ws.plan::text, v_after::text, clock_timestamp());
  end if;

  return v_after::text;
end;
$$;

-- 6. Validade --------------------------------------------------------------------------------------
-- De hora em hora: o Pro que venceu ontem volta para o grátis (ou segue Pro, se há assinatura).
-- Nada é apagado: a conta só deixa de aceitar o que passa do limite.
create or replace function public.platform_expire_plan_grants()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id    uuid;
  v_ws    public.workspaces%rowtype;
  v_grant public.platform_plan_grants%rowtype;
  v_after public.workspace_plan;
  v_total int := 0;
begin
  for v_id in
    select g.workspace_id from public.platform_plan_grants g
    where g.expires_on < public.platform_today()
    order by g.workspace_id
  loop
    select * into v_ws from public.workspaces w where w.id = v_id for update;
    -- Lida de novo depois da trava: a equipe pode ter prorrogado nesse instante.
    select * into v_grant from public.platform_plan_grants g
    where g.workspace_id = v_id and g.expires_on < public.platform_today();
    continue when v_ws.id is null or v_grant.workspace_id is null;

    delete from public.platform_plan_grants g where g.workspace_id = v_id;
    v_after := public.platform_effective_plan(v_id);
    update public.workspaces w set plan = v_after where w.id = v_id and w.plan <> v_after;

    insert into public.platform_plan_events
      (workspace_id, workspace_name, kind, plan_before, plan_after, expires_before, reason, created_at)
    values
      (v_id, v_ws.name, 'venceu', v_ws.plan::text, v_after::text, v_grant.expires_on, v_grant.reason, clock_timestamp());
    v_total := v_total + 1;
  end loop;
  return v_total;
end;
$$;

select cron.schedule('pipeflow-plan-grants', '2 * * * *', $job$select public.platform_expire_plan_grants();$job$);

-- 7. Última vez de cada pessoa no CRM ----------------------------------------------------------------
-- O último login engana: quem não sai da conta fica semanas sem "entrar". A sessão é renovada
-- enquanto o CRM está aberto, então a data dela mostra o uso de verdade.
-- A sessão é da pessoa, não da conta: quem participa de mais de uma (only_here = false) pode ter
-- aberto outra, então a data dela não serve de prova de que ESTA conta foi usada.
create or replace function public.platform_last_seen(p_workspace_id uuid default null)
returns table (user_id uuid, last_seen_at timestamptz, only_here boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select u.id,
         greatest(u.last_sign_in_at, (
           select max(greatest(se.updated_at, se.refreshed_at at time zone 'utc'))
           from auth.sessions se where se.user_id = u.id
         )),
         (select count(*) from public.workspace_members x where x.user_id = u.id) = 1
  from auth.users u
  where exists (
    select 1 from public.workspace_members wm
    where wm.user_id = u.id and (p_workspace_id is null or wm.workspace_id = p_workspace_id)
  );
$$;

-- 8. Lista de contas: agora com a última vez no CRM em vez do último login, e com a moeda da conta -------
-- Coluna nova no retorno exige recriar; quem chama pelo nome das colunas não percebe a diferença.
drop function if exists public.platform_accounts();
create function public.platform_accounts()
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
  currency              text,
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
    select wm.workspace_id, count(*)::int as total, max(seen.last_seen_at) filter (where seen.only_here) as last_seen
    from public.workspace_members wm
    left join public.platform_last_seen() seen on seen.user_id = wm.user_id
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
    w.currency::text,
    exists (
      select 1 from public.channel_connections c
      where c.workspace_id = w.id
        and c.status = 'connected'
        and c.provider in ('whatsapp_waha', 'whatsapp_zapi', 'whatsapp_cloud')
    ),
    greatest(l.last_created, d.last_updated, msg.last_message, m.last_seen),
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

-- 9. Ficha da conta ------------------------------------------------------------------------------------
-- Tudo o que a equipe precisa para atender, em uma chamada. Do cliente final (os leads da conta) só
-- saem contagens: nomes, telefones e conversas só entrando na conta, o que fica registrado.
-- Senhas de integração, tokens e chaves nunca saem daqui.
create or replace function public.platform_account_detail(p_workspace_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_ws      public.workspaces%rowtype;
  v_from    timestamptz := now() - interval '30 days';
  v_before  timestamptz := now() - interval '60 days';
  v_tz      constant text := 'America/Sao_Paulo';
  v_week0   date := date_trunc('week', now() at time zone 'America/Sao_Paulo')::date - 77; -- 12 semanas com a atual
  v_week0at timestamptz := (v_week0::timestamp at time zone 'America/Sao_Paulo');
  r         jsonb;
begin
  if not public.platform_is_admin() then
    raise exception 'Acesso restrito ao login mestre.' using errcode = '42501';
  end if;

  select * into v_ws from public.workspaces w where w.id = p_workspace_id;
  if not found then
    return null;
  end if;

  r := jsonb_build_object(
    'account', jsonb_build_object(
      'id', v_ws.id, 'name', v_ws.name, 'slug', v_ws.slug, 'created_at', v_ws.created_at,
      'timezone', v_ws.timezone, 'currency', v_ws.currency,
      'plan', v_ws.plan, 'billing_plan', v_ws.billing_plan,
      'stripe_customer_id', v_ws.stripe_customer_id, 'stripe_subscription_id', v_ws.stripe_subscription_id
    ),
    'owner', (
      select jsonb_build_object(
        'id', u.id, 'name', nullif(btrim(p.full_name), ''), 'email', u.email, 'avatar_url', p.avatar_url,
        'registered_at', u.created_at, 'email_confirmed', u.email_confirmed_at is not null,
        'is_test', coalesce(u.email ~* '[@.](local|example|test)$', false),
        'other_accounts', coalesce((
          select jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name, 'plan', o.plan) order by o.created_at)
          from public.workspaces o where o.owner_id = u.id and o.id <> v_ws.id
        ), '[]'::jsonb)
      )
      from auth.users u left join public.profiles p on p.id = u.id
      where u.id = v_ws.owner_id
    )
  );

  -- Plano: o que a equipe liberou e o histórico de trocas.
  r := r || jsonb_build_object(
    'grant', (
      select jsonb_build_object('reason', g.reason, 'note', g.note, 'expires_on', g.expires_on,
                                'granted_at', g.granted_at, 'granted_by', u.email)
      from public.platform_plan_grants g left join auth.users u on u.id = g.granted_by
      where g.workspace_id = v_ws.id
    ),
    'plan_events', coalesce((
      select jsonb_agg(to_jsonb(e) order by e.id desc)
      from (
        select pe.id, pe.kind, pe.plan_before, pe.plan_after, pe.expires_before, pe.expires_after,
               pe.reason, pe.note, pe.admin_email, pe.created_at
        from public.platform_plan_events pe
        where pe.workspace_id = v_ws.id
        order by pe.id desc
        limit 50
      ) e
    ), '[]'::jsonb)
  );

  -- Equipe: quem é, quando usou e quanto faz.
  r := r || jsonb_build_object(
    'members', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', wm.user_id, 'name', nullif(btrim(p.full_name), ''), 'email', u.email, 'avatar_url', p.avatar_url,
        'role', wm.role, 'is_owner', wm.user_id = v_ws.owner_id, 'joined_at', wm.joined_at,
        'email_confirmed', u.email_confirmed_at is not null,
        'last_seen_at', seen.last_seen_at, 'only_here', coalesce(seen.only_here, true),
        'leads', (select count(*) from public.leads l where l.workspace_id = v_ws.id and l.owner_id = wm.user_id),
        'won_deals', (select count(*) from public.deals d
                      where d.workspace_id = v_ws.id and d.owner_id = wm.user_id and d.status = 'won'),
        'messages_30d', (select count(*) from public.messages ms
                         where ms.workspace_id = v_ws.id and ms.sender_id = wm.user_id
                           and ms.provider_timestamp >= v_from)
      ) order by (wm.user_id = v_ws.owner_id) desc, wm.joined_at, wm.user_id)
      from public.workspace_members wm
      join auth.users u on u.id = wm.user_id
      left join public.profiles p on p.id = wm.user_id
      left join public.platform_last_seen(v_ws.id) seen on seen.user_id = wm.user_id
      where wm.workspace_id = v_ws.id
    ), '[]'::jsonb),
    'invites', coalesce((
      select jsonb_agg(jsonb_build_object('email', i.email, 'role', i.role, 'created_at', i.created_at,
                                          'expires_at', i.expires_at, 'expired', i.expires_at <= now())
                       order by i.created_at desc)
      from public.workspace_invites i
      where i.workspace_id = v_ws.id and i.accepted_at is null
    ), '[]'::jsonb)
  );

  -- Uso: totais, últimos 30 dias e os 30 anteriores.
  r := r || jsonb_build_object(
    'leads', (
      select jsonb_build_object(
        'total', count(*),
        'last30', count(*) filter (where l.created_at >= v_from),
        'prev30', count(*) filter (where l.created_at >= v_before and l.created_at < v_from),
        'first_at', min(l.created_at), 'last_at', max(l.created_at))
      from public.leads l where l.workspace_id = v_ws.id
    ),
    -- A origem é texto livre e pode trazer nome ou telefone ("Indicação da Maria, 41 9…").
    -- Por isso sai sempre um rótulo desta lista, nunca o que foi digitado.
    'lead_origins', coalesce((
      select jsonb_agg(jsonb_build_object('origin', o.origin, 'total', o.total) order by o.total desc, o.origin)
      from (
        select case
                 when s.raw is null then null
                 when s.raw ~ 'whats|^wpp|^zap' then 'WhatsApp'
                 when s.raw ~ 'insta|^ig$' then 'Instagram'
                 when s.raw ~ 'facebook|^fb$|^meta( |$)' then 'Facebook e Meta Ads'
                 when s.raw ~ 'google|adwords' then 'Google'
                 when s.raw ~ 'tik ?tok' then 'TikTok'
                 when s.raw ~ 'youtube' then 'YouTube'
                 when s.raw ~ 'linkedin' then 'LinkedIn'
                 when s.raw ~ '^indica' then 'Indicação'
                 when s.raw ~ '^formul' then 'Formulário'
                 when s.raw ~ '^(site|website|landing|blog)' then 'Site'
                 when s.raw ~ '^e-?mail' then 'E-mail'
                 when s.raw ~ '^(telefone|liga[cç])' then 'Telefone'
                 when s.raw ~ '^(evento|feira|palestra)' then 'Evento'
                 else 'Outras'
               end as origin, count(*) as total
        from public.leads l
        cross join lateral (
          select lower(coalesce(nullif(btrim(l.origin), ''), nullif(btrim(l.utm_source), ''))) as raw
        ) s
        where l.workspace_id = v_ws.id
        group by 1 order by 2 desc, 1 limit 6
      ) o
    ), '[]'::jsonb),
    'deals', (
      select jsonb_build_object(
        'open', count(*) filter (where d.status = 'open'),
        'open_value', coalesce(sum(d.value) filter (where d.status = 'open'), 0),
        'won', count(*) filter (where d.status = 'won'),
        'won_value', coalesce(sum(d.value) filter (where d.status = 'won'), 0),
        'lost', count(*) filter (where d.status = 'lost'),
        'won_last30', count(*) filter (where d.status = 'won' and d.closed_at >= v_from),
        'won_value_last30', coalesce(sum(d.value) filter (where d.status = 'won' and d.closed_at >= v_from), 0),
        'won_prev30', count(*) filter (where d.status = 'won' and d.closed_at >= v_before and d.closed_at < v_from),
        'won_value_prev30', coalesce(sum(d.value) filter (where d.status = 'won' and d.closed_at >= v_before and d.closed_at < v_from), 0),
        'lost_last30', count(*) filter (where d.status = 'lost' and d.closed_at >= v_from),
        'stale', count(*) filter (where d.status = 'open' and d.stage_entered_at < v_from),
        'first_at', min(d.created_at), 'first_won_at', min(d.closed_at) filter (where d.status = 'won'),
        'last_change_at', max(d.updated_at))
      from public.deals d where d.workspace_id = v_ws.id
    ),
    'first_move_at', (
      select min(h.created_at) from public.deal_history h
      where h.workspace_id = v_ws.id and h.event_type = 'stage_change'
    ),
    'pipelines', coalesce((
      select jsonb_agg(jsonb_build_object('name', pl.name, 'open', x.open, 'open_value', x.open_value, 'won', x.won)
                       order by x.open desc, pl.created_at)
      from public.pipelines pl
      cross join lateral (
        select count(*) filter (where d.status = 'open') as open,
               coalesce(sum(d.value) filter (where d.status = 'open'), 0) as open_value,
               count(*) filter (where d.status = 'won') as won
        from public.deals d where d.workspace_id = v_ws.id and d.pipeline_id = pl.id
      ) x
      where pl.workspace_id = v_ws.id
    ), '[]'::jsonb),
    'messages', (
      select jsonb_build_object(
        'total', count(*),
        'received_last30', count(*) filter (where ms.direction = 'inbound' and ms.provider_timestamp >= v_from),
        'sent_last30', count(*) filter (where ms.direction = 'outbound' and ms.provider_timestamp >= v_from),
        'prev30', count(*) filter (where ms.provider_timestamp >= v_before and ms.provider_timestamp < v_from),
        'failed_last7', count(*) filter (where ms.status = 'failed' and ms.provider_timestamp >= now() - interval '7 days'),
        'first_received_at', min(ms.provider_timestamp) filter (where ms.direction = 'inbound'),
        'first_sent_at', min(ms.provider_timestamp) filter (where ms.direction = 'outbound' and ms.sender_id is not null
          -- Resposta escrita pela equipe do CRM dentro da conta não é uso do cliente.
          and not exists (select 1 from public.platform_admins pa where pa.user_id = ms.sender_id)),
        'last_received_at', max(ms.provider_timestamp) filter (where ms.direction = 'inbound'),
        'last_sent_at', max(ms.provider_timestamp) filter (where ms.direction = 'outbound'))
      from public.messages ms where ms.workspace_id = v_ws.id
    ),
    'conversations', (
      select jsonb_build_object(
        'total', count(*),
        'unread', count(*) filter (where c.unread_count > 0),
        'last30', count(*) filter (where c.created_at >= v_from))
      from public.conversations c where c.workspace_id = v_ws.id
    ),
    'tasks', (
      select jsonb_build_object(
        'open', count(*) filter (where t.completed_at is null),
        -- Mesma regra do calendário do cliente: com horário, passou a hora; só com prazo, passou o dia.
        'overdue', count(*) filter (where t.completed_at is null and case
          when t.scheduled_start_at is not null then t.scheduled_start_at < now()
          else t.due_date < (date_trunc('day', now() at time zone v_ws.timezone) at time zone v_ws.timezone) end),
        'done_last30', count(*) filter (where t.completed_at >= v_from))
      from public.deal_activities t where t.workspace_id = v_ws.id
    ),
    'weeks', (
      select jsonb_agg(jsonb_build_object(
        'start', wk.start,
        'leads', coalesce(l.total, 0), 'messages', coalesce(m.total, 0),
        'won', coalesce(d.total, 0), 'won_value', coalesce(d.value, 0)) order by wk.start)
      from (select v_week0 + 7 * n as start from generate_series(0, 11) n) wk
      left join (
        select date_trunc('week', x.created_at at time zone v_tz)::date as start, count(*) as total
        from public.leads x where x.workspace_id = v_ws.id and x.created_at >= v_week0at group by 1
      ) l on l.start = wk.start
      left join (
        select date_trunc('week', x.provider_timestamp at time zone v_tz)::date as start, count(*) as total
        from public.messages x where x.workspace_id = v_ws.id and x.provider_timestamp >= v_week0at group by 1
      ) m on m.start = wk.start
      left join (
        select date_trunc('week', x.closed_at at time zone v_tz)::date as start, count(*) as total, sum(x.value) as value
        from public.deals x where x.workspace_id = v_ws.id and x.status = 'won' and x.closed_at >= v_week0at group by 1
      ) d on d.start = wk.start
    )
  );

  -- Canais e integrações.
  r := r || jsonb_build_object(
    'channels', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id, 'provider', c.provider, 'status', c.status, 'account_name', c.account_name,
        'account_handle', c.account_handle, 'connected_at', c.connected_at, 'updated_at', c.updated_at,
        'error', c.error_message,
        'last_message_at', (select max(cv.last_message_at) from public.conversations cv where cv.channel_connection_id = c.id)
      ) order by (c.status = 'connected') desc, c.updated_at desc)
      from public.channel_connections c where c.workspace_id = v_ws.id
    ), '[]'::jsonb),
    'forms', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', f.id, 'name', f.name, 'is_active', f.is_active, 'created_at', f.created_at,
        'total', s.total, 'last30', s.last30, 'failed_last7', s.failed7, 'blocked_last30', s.blocked30,
        -- Os envios antigos são apagados (ficam os 500 últimos); as conversões ficam para sempre.
        'first_ok_at', least(s.first_ok, (select min(k.converted_at) from public.lead_conversions k where k.webhook_id = f.id)),
        'last_at', s.last_at) order by f.created_at)
      from public.inbound_webhooks f
      cross join lateral (
        select count(*) as total,
               count(*) filter (where x.received_at >= v_from) as last30,
               count(*) filter (where x.status = 'erro' and x.received_at >= now() - interval '7 days') as failed7,
               count(*) filter (where x.status = 'limite_do_plano' and x.received_at >= v_from) as blocked30,
               min(x.received_at) filter (where x.status in ('lead_criado', 'lead_existente')) as first_ok,
               max(x.received_at) as last_at
        from public.inbound_webhook_submissions x where x.webhook_id = f.id
      ) s
      where f.workspace_id = v_ws.id
    ), '[]'::jsonb),
    'webhooks', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', h.id, 'name', h.name, 'is_active', h.is_active, 'last_triggered_at', h.last_triggered_at,
        'last_status_code', h.last_status_code,
        'failed_last7', (select count(*) from public.webhook_delivery_logs g
                         where g.webhook_id = h.id and g.delivered_at >= now() - interval '7 days'
                           and (g.response_status is null or g.response_status >= 400))
      ) order by h.created_at)
      from public.webhook_subscriptions h where h.workspace_id = v_ws.id
    ), '[]'::jsonb),
    'api_tokens', coalesce((
      select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'created_at', t.created_at,
                                          'last_used_at', t.last_used_at, 'expires_at', t.expires_at)
                       order by t.created_at)
      from public.api_tokens t where t.workspace_id = v_ws.id and t.revoked_at is null
    ), '[]'::jsonb),
    'meta_ads', (
      select jsonb_build_object(
        'status', mc.status, 'error', mc.last_error, 'last_sync_at', mc.last_sync_at, 'connected_at', mc.created_at,
        'accounts', (select count(*) from public.meta_ads_accounts a where a.workspace_id = v_ws.id and a.selected),
        -- Hoje e os 29 dias antes, como no painel do cliente. Um total por moeda: não se somam.
        'spend_last30', coalesce((
          select jsonb_agg(jsonb_build_object('currency', z.currency, 'total', z.total) order by z.total desc)
          from (
            select coalesce(a.currency, v_ws.currency) as currency, sum(i.spend) as total
            from public.meta_ads_insights_daily i
            left join public.meta_ads_accounts a on a.workspace_id = i.workspace_id and a.account_id = i.account_id
            where i.workspace_id = v_ws.id and i.day >= public.platform_today() - 29
            group by 1 having sum(i.spend) > 0
          ) z
        ), '[]'::jsonb))
      from public.meta_ads_connections mc where mc.workspace_id = v_ws.id
    )
  );

  -- Quanto do CRM a conta usa, e quem da equipe do CRM já entrou nela.
  r := r || jsonb_build_object(
    'features', jsonb_build_object(
      'companies', (select count(*) from public.companies x where x.workspace_id = v_ws.id),
      'activities', (select count(*) from public.activities x where x.workspace_id = v_ws.id),
      'tags', (select count(*) from public.tags x where x.workspace_id = v_ws.id),
      'custom_fields', (select count(*) from public.custom_field_definitions x where x.workspace_id = v_ws.id and x.is_active),
      'playbooks', (select count(*) from public.playbooks x where x.workspace_id = v_ws.id),
      'dashboards', (select count(*) from public.dashboards x where x.workspace_id = v_ws.id),
      'goals', (select count(*) from public.dashboard_goals x where x.workspace_id = v_ws.id)
    ),
    'access', (
      select jsonb_build_object(
        'total', count(*),
        'rows', coalesce((
          select jsonb_agg(to_jsonb(z) order by z.entered_at desc)
          from (
            select s.id, s.admin_email, s.workspace_name, s.entered_at, s.expires_at, s.ended_at, s.ended_reason
            from public.platform_access_sessions s
            where s.workspace_id = v_ws.id
            order by s.entered_at desc, s.id
            limit 10
          ) z
        ), '[]'::jsonb))
      from public.platform_access_sessions a where a.workspace_id = v_ws.id
    )
  );

  return r;
end;
$$;

-- 10. Quem pode chamar ------------------------------------------------------------------------------------
-- O padrão do schema public libera função nova para todos, inclusive visitante.
revoke all on function public.platform_today() from public, anon;
revoke all on function public.platform_effective_plan(uuid) from public, anon, authenticated, service_role;
revoke all on function public.platform_set_plan(uuid, text, text, text, date, bigint) from public, anon;
revoke all on function public.apply_billing_state(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.platform_expire_plan_grants() from public, anon, authenticated, service_role;
revoke all on function public.platform_last_seen(uuid) from public, anon, authenticated, service_role;
revoke all on function public.platform_accounts() from public, anon;
revoke all on function public.platform_account_detail(uuid) from public, anon;

grant execute on function public.platform_today() to authenticated, service_role;
grant execute on function public.platform_set_plan(uuid, text, text, text, date, bigint) to authenticated, service_role;
grant execute on function public.apply_billing_state(uuid, text, text, text) to service_role;
grant execute on function public.platform_accounts() to authenticated, service_role;
grant execute on function public.platform_account_detail(uuid) to authenticated, service_role;
