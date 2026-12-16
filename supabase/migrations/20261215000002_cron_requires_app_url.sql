-- Auditoria final 2026-12-15: agendamentos só chamam o app quando os DOIS
-- segredos do Vault existem (app_base_url e vercel_cron_secret).
--
-- Antes: sem app_base_url, a chamada ia para um endereço antigo fixo
-- (pipeflow-crm-xi.vercel.app) levando a senha do cron no cabeçalho. Bastava
-- cadastrar só a senha para ela vazar para um endereço que não é nosso.
-- Agora, sem o endereço, o agendamento não chama nada.

do $$
declare
  job record;
begin
  for job in
    select * from (values
      ('pipeflow-activity-reminders',       '*/5 * * * *', '/api/cron/activity-reminders',       ''),
      ('pipeflow-refresh-instagram-tokens', '0 0 * * *',   '/api/cron/refresh-instagram-tokens', ''),
      ('pipeflow-waha-sync',                '*/5 * * * *', '/api/cron/waha-sync',                ''),
      ('pipeflow-meta-ads-sync',            '17 * * * *',  '/api/cron/meta-ads-sync',            ', timeout_milliseconds := 55000')
    ) as t(name, schedule, path, extra)
  loop
    perform cron.schedule(
      job.name,
      job.schedule,
      format($job$
    select net.http_get(
      url := rtrim(u.decrypted_secret, '/') || %L,
      headers := jsonb_build_object('Authorization', 'Bearer ' || s.decrypted_secret)%s
    )
    from vault.decrypted_secrets s, vault.decrypted_secrets u
    where s.name = 'vercel_cron_secret'
      and u.name = 'app_base_url'
      and coalesce(u.decrypted_secret, '') <> ''
    limit 1;
  $job$, job.path, job.extra)
    );
  end loop;
end $$;
