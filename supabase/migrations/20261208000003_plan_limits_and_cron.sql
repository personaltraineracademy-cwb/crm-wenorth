-- =============================================================================
-- Auditoria 2026-12 (3/3): limites do plano Free e tarefas agendadas
--
--   1. Limites do plano Free valem no banco, para qualquer caminho (tela, API,
--      importação, webhook, chamada direta). Os números espelham lib/limits.ts:
--      50 leads e 2 pessoas (membros + convites pendentes).
--      Erros: PF001 = limite de leads, PF002 = limite de pessoas.
--   2. As tarefas agendadas deixam de ter o endereço de produção fixo: leem
--      'app_base_url' do Vault (se não existir, usam o endereço antigo) e não
--      chamam nada quando o segredo 'vercel_cron_secret' não está configurado.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Limite de leads
-- -----------------------------------------------------------------------------
create or replace function public.enforce_free_lead_limit()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare
  v_plan  public.workspace_plan;
  v_count integer;
begin
  select w.plan into v_plan from public.workspaces w where w.id = new.workspace_id;
  if v_plan is distinct from 'free' then
    return new;
  end if;

  -- Uma inclusão por vez em cada workspace Free, para duas ao mesmo tempo não
  -- passarem juntas do limite.
  perform pg_advisory_xact_lock(hashtextextended('pf_lead_limit:' || new.workspace_id::text, 0));

  select count(*) into v_count from public.leads l where l.workspace_id = new.workspace_id;
  if v_count >= 50 then
    raise exception 'Limite de 50 leads do plano Free atingido. Faça upgrade para o Pro para adicionar mais.'
      using errcode = 'PF001';
  end if;

  return new;
end;
$$;

drop trigger if exists leads_enforce_free_limit on public.leads;
create trigger leads_enforce_free_limit
  before insert on public.leads
  for each row execute function public.enforce_free_lead_limit();

-- -----------------------------------------------------------------------------
-- 2. Limite de pessoas (membros + convites pendentes)
-- -----------------------------------------------------------------------------
create or replace function public.enforce_free_member_limit()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare
  v_plan  public.workspace_plan;
  v_count integer;
begin
  select w.plan into v_plan from public.workspaces w where w.id = new.workspace_id;
  if v_plan is distinct from 'free' then
    return new;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('pf_member_limit:' || new.workspace_id::text, 0));

  select count(*) into v_count
  from public.workspace_members wm where wm.workspace_id = new.workspace_id;
  if v_count >= 2 then
    raise exception 'O workspace atingiu o limite de 2 pessoas do plano Free.'
      using errcode = 'PF002';
  end if;

  return new;
end;
$$;

drop trigger if exists workspace_members_enforce_free_limit on public.workspace_members;
create trigger workspace_members_enforce_free_limit
  before insert on public.workspace_members
  for each row execute function public.enforce_free_member_limit();

create or replace function public.workspace_invites_before_insert()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare
  v_plan    public.workspace_plan;
  v_members integer;
  v_pending integer;
begin
  new.email := lower(btrim(new.email));

  -- Convite vencido para o mesmo e-mail dá lugar ao novo.
  delete from public.workspace_invites wi
  where wi.workspace_id = new.workspace_id
    and lower(wi.email) = new.email
    and wi.accepted_at is null
    and wi.expires_at <= now();

  select w.plan into v_plan from public.workspaces w where w.id = new.workspace_id;
  if v_plan is distinct from 'free' then
    return new;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('pf_member_limit:' || new.workspace_id::text, 0));

  select count(*) into v_members
  from public.workspace_members wm where wm.workspace_id = new.workspace_id;

  select count(*) into v_pending
  from public.workspace_invites wi
  where wi.workspace_id = new.workspace_id
    and wi.accepted_at is null
    and wi.expires_at > now();

  if v_members + v_pending >= 2 then
    raise exception 'O workspace atingiu o limite de 2 pessoas do plano Free (contando convites pendentes).'
      using errcode = 'PF002';
  end if;

  return new;
end;
$$;

drop trigger if exists workspace_invites_before_insert on public.workspace_invites;
create trigger workspace_invites_before_insert
  before insert on public.workspace_invites
  for each row execute function public.workspace_invites_before_insert();

-- -----------------------------------------------------------------------------
-- 3. Tarefas agendadas
-- -----------------------------------------------------------------------------
do $$
declare
  job_id integer;
begin
  for job_id in
    select jobid from cron.job
    where jobname in ('pipeflow-activity-reminders', 'pipeflow-refresh-instagram-tokens')
  loop
    perform cron.unschedule(job_id);
  end loop;
end $$;

select cron.schedule(
  'pipeflow-activity-reminders',
  '*/5 * * * *',
  $job$
    select net.http_get(
      url := rtrim(coalesce(
               (select decrypted_secret from vault.decrypted_secrets where name = 'app_base_url' limit 1),
               'https://pipeflow-crm-xi.vercel.app'), '/')
             || '/api/cron/activity-reminders',
      headers := jsonb_build_object('Authorization', 'Bearer ' || s.decrypted_secret)
    )
    from vault.decrypted_secrets s
    where s.name = 'vercel_cron_secret'
    limit 1;
  $job$
);

select cron.schedule(
  'pipeflow-refresh-instagram-tokens',
  '0 0 * * *',
  $job$
    select net.http_get(
      url := rtrim(coalesce(
               (select decrypted_secret from vault.decrypted_secrets where name = 'app_base_url' limit 1),
               'https://pipeflow-crm-xi.vercel.app'), '/')
             || '/api/cron/refresh-instagram-tokens',
      headers := jsonb_build_object('Authorization', 'Bearer ' || s.decrypted_secret)
    )
    from vault.decrypted_secrets s
    where s.name = 'vercel_cron_secret'
    limit 1;
  $job$
);
