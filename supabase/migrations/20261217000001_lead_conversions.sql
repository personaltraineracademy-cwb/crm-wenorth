-- Histórico de cadastros do lead (cada envio de formulário que virou ou atualizou um lead)
-- e origem mais recente no contato (página e placement).
--
-- - lead_conversions: permanente (os envios em inbound_webhook_submissions são podados em
--   500 por webhook). Guarda data e hora, página, todas as UTMs (com placement), códigos de
--   clique e todas as respostas do formulário.
-- - leads.page_url e leads.utm_placement: a aba Contato mostra a origem do último cadastro.
-- - is_paid é calculado aqui (coluna gerada) para a pontuação do lead usar uma regra só.
-- Só o servidor (chave de serviço) grava; quem pode ver o lead lê o histórico dele.

-- 1. Contato: página e placement do último cadastro ------------------------------------
alter table public.leads add column if not exists page_url text;
alter table public.leads add column if not exists utm_placement text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'leads_page_url_check') then
    alter table public.leads add constraint leads_page_url_check check (page_url is null or char_length(page_url) <= 2000);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'leads_utm_placement_check') then
    alter table public.leads add constraint leads_utm_placement_check check (utm_placement is null or char_length(utm_placement) <= 500);
  end if;
  -- Chave composta: o histórico sempre no mesmo workspace do lead.
  if not exists (select 1 from pg_constraint where conname = 'leads_id_workspace_key') then
    alter table public.leads add constraint leads_id_workspace_key unique (id, workspace_id);
  end if;
end $$;

-- 2. Histórico de cadastros --------------------------------------------------------------
create table if not exists public.lead_conversions (
  id              uuid primary key default gen_random_uuid(),
  workspace_id    uuid not null references public.workspaces(id) on delete cascade,
  lead_id         uuid not null,
  deal_id         uuid references public.deals(id) on delete set null,
  webhook_id      uuid references public.inbound_webhooks(id) on delete set null,
  submission_id   uuid unique references public.inbound_webhook_submissions(id) on delete set null,
  source_name     text check (source_name is null or char_length(source_name) <= 200),
  converted_at    timestamptz not null default now(),
  is_new_lead     boolean not null default false,
  page_url        text check (page_url is null or char_length(page_url) <= 2000),
  referrer        text check (referrer is null or char_length(referrer) <= 2000),
  utm_source      text check (utm_source is null or char_length(utm_source) <= 500),
  utm_medium      text check (utm_medium is null or char_length(utm_medium) <= 500),
  utm_campaign    text check (utm_campaign is null or char_length(utm_campaign) <= 500),
  utm_term        text check (utm_term is null or char_length(utm_term) <= 500),
  utm_content     text check (utm_content is null or char_length(utm_content) <= 500),
  utm_placement   text check (utm_placement is null or char_length(utm_placement) <= 500),
  utm_track       text check (utm_track is null or char_length(utm_track) <= 500),
  gclid           text check (gclid is null or char_length(gclid) <= 500),
  gbraid          text check (gbraid is null or char_length(gbraid) <= 500),
  wbraid          text check (wbraid is null or char_length(wbraid) <= 500),
  fbclid          text check (fbclid is null or char_length(fbclid) <= 500),
  extra_tracking  jsonb not null default '{}'::jsonb,
  answers         jsonb not null default '[]'::jsonb,
  -- Veio de anúncio: clique do Google Ads (gclid/gbraid/wbraid), placement (só existe em
  -- anúncio) ou utm_medium de mídia paga. O fbclid não conta: o Facebook e o Instagram
  -- também o colocam em links orgânicos.
  is_paid boolean generated always as (
    coalesce(gclid, gbraid, wbraid, utm_placement) is not null
    or coalesce(utm_medium, '') ~* '(cpc|ppc|cpm|cpa|cpv|paid|pago|paga|anuncio|retarget|remarket)'
    or coalesce(utm_medium, '') ~* '(^|[^a-z])(ad|ads|display)([^a-z]|$)'
  ) stored,
  created_at      timestamptz not null default now(),
  constraint lead_conversions_lead_fkey
    foreign key (lead_id, workspace_id) references public.leads (id, workspace_id) on delete cascade
);

create index if not exists idx_lead_conversions_lead
  on public.lead_conversions (lead_id, converted_at desc);
create index if not exists idx_lead_conversions_workspace
  on public.lead_conversions (workspace_id, converted_at desc);
create index if not exists idx_lead_conversions_deal
  on public.lead_conversions (deal_id);

alter table public.lead_conversions enable row level security;
alter table public.lead_conversions force row level security;

drop policy if exists "lead_conversions: quem vê o lead lê" on public.lead_conversions;
create policy "lead_conversions: quem vê o lead lê"
  on public.lead_conversions for select
  using (public.can_access_lead_id(lead_id));

-- Sem política de INSERT, UPDATE ou DELETE: o usuário logado não grava aqui.
-- TRUNCATE ignora o RLS, por isso sai também. Visitante sem login não tem acesso nenhum.
revoke all on public.lead_conversions from anon;
revoke insert, update, delete, truncate, trigger, references on public.lead_conversions from authenticated;

-- 3. Histórico dos envios já recebidos (os que ainda não foram podados) -----------------
insert into public.lead_conversions (
  workspace_id, lead_id, deal_id, webhook_id, submission_id, source_name, converted_at, is_new_lead,
  page_url, referrer, utm_source, utm_medium, utm_campaign, utm_term, utm_content, utm_placement,
  utm_track, gclid, gbraid, wbraid, fbclid, extra_tracking, answers
)
select
  s.workspace_id, s.contact_id, s.deal_id, s.webhook_id, s.id, left(w.name, 200), s.received_at,
  s.status = 'lead_criado',
  left(s.utm ->> 'page_url', 2000), left(s.utm ->> 'referrer', 2000),
  left(s.utm ->> 'utm_source', 500), left(s.utm ->> 'utm_medium', 500), left(s.utm ->> 'utm_campaign', 500),
  left(s.utm ->> 'utm_term', 500), left(s.utm ->> 'utm_content', 500), left(s.utm ->> 'utm_placement', 500),
  left(s.utm ->> 'utm_track', 500), left(s.utm ->> 'gclid', 500), left(s.utm ->> 'gbraid', 500),
  left(s.utm ->> 'wbraid', 500), left(s.utm ->> 'fbclid', 500),
  coalesce(s.utm, '{}'::jsonb) - array['page_url', 'referrer', 'utm_source', 'utm_medium', 'utm_campaign',
    'utm_term', 'utm_content', 'utm_placement', 'utm_track', 'gclid', 'gbraid', 'wbraid', 'fbclid'],
  coalesce(s.answers, '[]'::jsonb)
from public.inbound_webhook_submissions s
join public.leads l on l.id = s.contact_id and l.workspace_id = s.workspace_id
left join public.inbound_webhooks w on w.id = s.webhook_id
where s.status in ('lead_criado', 'lead_existente')
on conflict (submission_id) do nothing;

-- Página do último cadastro no contato (só onde ainda está vazia).
update public.leads l
set page_url = c.page_url
from (
  select distinct on (lead_id) lead_id, page_url
  from public.lead_conversions
  where page_url is not null
  order by lead_id, converted_at desc
) c
where c.lead_id = l.id and l.page_url is null;
