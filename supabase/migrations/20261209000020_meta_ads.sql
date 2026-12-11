-- Meta Ads: conexão por token colado pelo administrador e cópia diária dos
-- números das campanhas para o painel.
--
-- Segurança:
--  * O token fica em meta_ads_secrets, cifrado no servidor (AES-256-GCM).
--    A tabela tem RLS ligado e nenhuma política: só a chave de serviço lê.
--  * A conexão e os números ficam visíveis para os membros do workspace
--    (o painel é de todos), mas só o servidor escreve.

create table if not exists public.meta_ads_connections (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null unique references public.workspaces(id) on delete cascade,
  meta_user_id text not null,
  meta_user_name text,
  token_hint text,
  status text not null default 'connected' check (status in ('connected', 'error')),
  last_error text,
  last_sync_at timestamptz,
  last_sync_started_at timestamptz,
  connected_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.meta_ads_secrets (
  connection_id uuid primary key references public.meta_ads_connections(id) on delete cascade,
  token_ciphertext text not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.meta_ads_accounts (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  account_id text not null,
  name text not null,
  currency text,
  timezone_name text,
  account_status integer,
  selected boolean not null default true,
  updated_at timestamptz not null default now(),
  primary key (workspace_id, account_id)
);

create table if not exists public.meta_ads_insights_daily (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  account_id text not null,
  campaign_id text not null,
  campaign_name text not null,
  objective text,
  day date not null,
  spend numeric(14, 2) not null default 0,
  impressions bigint not null default 0,
  reach bigint not null default 0,
  clicks bigint not null default 0,
  link_clicks bigint not null default 0,
  leads integer not null default 0,
  conversations integer not null default 0,
  purchases integer not null default 0,
  purchase_value numeric(14, 2) not null default 0,
  updated_at timestamptz not null default now(),
  primary key (workspace_id, account_id, campaign_id, day)
);

create index if not exists meta_ads_insights_daily_ws_day
  on public.meta_ads_insights_daily (workspace_id, day);

create table if not exists public.meta_ads_campaigns (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  account_id text not null,
  campaign_id text not null,
  name text not null,
  objective text,
  effective_status text,
  daily_budget numeric(14, 2),
  lifetime_budget numeric(14, 2),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, campaign_id)
);

alter table public.meta_ads_connections enable row level security;
alter table public.meta_ads_secrets enable row level security;
alter table public.meta_ads_accounts enable row level security;
alter table public.meta_ads_insights_daily enable row level security;
alter table public.meta_ads_campaigns enable row level security;

-- Sem política em meta_ads_secrets: ninguém além da chave de serviço lê o token.
revoke all on public.meta_ads_secrets from anon, authenticated;

drop policy if exists "meta_ads_connections: membros leem" on public.meta_ads_connections;
create policy "meta_ads_connections: membros leem" on public.meta_ads_connections
  for select to authenticated using (workspace_id = any(array(select public.my_workspace_ids())));

drop policy if exists "meta_ads_accounts: membros leem" on public.meta_ads_accounts;
create policy "meta_ads_accounts: membros leem" on public.meta_ads_accounts
  for select to authenticated using (workspace_id = any(array(select public.my_workspace_ids())));

drop policy if exists "meta_ads_insights_daily: membros leem" on public.meta_ads_insights_daily;
create policy "meta_ads_insights_daily: membros leem" on public.meta_ads_insights_daily
  for select to authenticated using (workspace_id = any(array(select public.my_workspace_ids())));

drop policy if exists "meta_ads_campaigns: membros leem" on public.meta_ads_campaigns;
create policy "meta_ads_campaigns: membros leem" on public.meta_ads_campaigns
  for select to authenticated using (workspace_id = any(array(select public.my_workspace_ids())));

-- Só leitura para quem entra pelo app; escrita apenas pela chave de serviço.
revoke insert, update, delete on public.meta_ads_connections, public.meta_ads_accounts,
  public.meta_ads_insights_daily, public.meta_ads_campaigns from anon, authenticated;

-- Atualização automática a cada hora (mesmo esquema da rotina do WhatsApp).
do $$
declare
  job_id integer;
begin
  for job_id in select jobid from cron.job where jobname = 'pipeflow-meta-ads-sync'
  loop
    perform cron.unschedule(job_id);
  end loop;
end $$;

select cron.schedule(
  'pipeflow-meta-ads-sync',
  '17 * * * *',
  $job$
    select net.http_get(
      url := rtrim(coalesce(
               (select decrypted_secret from vault.decrypted_secrets where name = 'app_base_url' limit 1),
               'https://pipeflow-crm-xi.vercel.app'), '/')
             || '/api/cron/meta-ads-sync',
      headers := jsonb_build_object('Authorization', 'Bearer ' || s.decrypted_secret),
      timeout_milliseconds := 55000
    )
    from vault.decrypted_secrets s
    where s.name = 'vercel_cron_secret'
    limit 1;
  $job$
);
