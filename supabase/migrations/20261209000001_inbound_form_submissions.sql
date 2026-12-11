-- Envios recebidos pelos webhooks de entrada (formulários).
-- Todo envio a um webhook ativo é guardado por inteiro, mesmo quando não vira lead.
-- Só o servidor (chave de serviço) grava; administradores do workspace leem.

create table if not exists public.inbound_webhook_submissions (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references public.workspaces(id) on delete cascade,
  webhook_id    uuid not null references public.inbound_webhooks(id) on delete cascade,
  received_at   timestamptz not null default now(),
  content_type  text,
  status        text not null check (status in ('lead_criado', 'lead_existente', 'sem_contato', 'erro', 'limite_do_plano')),
  answers       jsonb not null default '[]'::jsonb,
  raw           jsonb,
  utm           jsonb not null default '{}'::jsonb,
  contact_id    uuid references public.leads(id) on delete set null,
  deal_id       uuid references public.deals(id) on delete set null,
  error_message text,
  -- Resumo (SHA-256) do corpo recebido: acha entregas repetidas por reenvio automático.
  body_hash     text
);

create index if not exists idx_inbound_submissions_webhook_received
  on public.inbound_webhook_submissions (webhook_id, received_at desc);
create index if not exists idx_inbound_submissions_hash
  on public.inbound_webhook_submissions (webhook_id, body_hash, received_at desc);
create index if not exists idx_inbound_submissions_workspace
  on public.inbound_webhook_submissions (workspace_id);

alter table public.inbound_webhook_submissions enable row level security;
alter table public.inbound_webhook_submissions force row level security;

drop policy if exists "inbound_webhook_submissions: admins can read" on public.inbound_webhook_submissions;
create policy "inbound_webhook_submissions: admins can read"
  on public.inbound_webhook_submissions for select
  using (public.is_workspace_admin(workspace_id));

-- Sem política de INSERT, UPDATE ou DELETE: o usuário logado não grava aqui.
revoke insert, update, delete on public.inbound_webhook_submissions from anon, authenticated;
