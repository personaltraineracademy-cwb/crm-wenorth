-- Migration: move scheduled jobs from Vercel to Supabase Cron.
-- This keeps the recurring jobs inside Postgres and avoids Vercel Hobby cron limits.

create extension if not exists pg_cron;
create extension if not exists pg_net;

do $$
declare
  job_id integer;
begin
  select jobid into job_id
  from cron.job
  where jobname = 'pipeflow-activity-reminders';

  if job_id is not null then
    perform cron.unschedule(job_id);
  end if;

  select jobid into job_id
  from cron.job
  where jobname = 'pipeflow-refresh-instagram-tokens';

  if job_id is not null then
    perform cron.unschedule(job_id);
  end if;
end $$;

select cron.schedule(
  'pipeflow-activity-reminders',
  '*/5 * * * *',
  $$
    select net.http_get(
      url := 'https://pipeflow-crm-xi.vercel.app/api/cron/activity-reminders',
      headers := jsonb_build_object(
        'Authorization',
        'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'vercel_cron_secret' limit 1)
      )
    );
  $$
);

select cron.schedule(
  'pipeflow-refresh-instagram-tokens',
  '0 0 * * *',
  $$
    select net.http_get(
      url := 'https://pipeflow-crm-xi.vercel.app/api/cron/refresh-instagram-tokens',
      headers := jsonb_build_object(
        'Authorization',
        'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'vercel_cron_secret' limit 1)
      )
    );
  $$
);
