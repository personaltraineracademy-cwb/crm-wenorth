-- Migration: 20260519000001_link_leads_to_companies
-- Links contacts/leads to reusable company records while preserving the legacy text company field.

alter table public.leads
  add column if not exists company_id uuid references public.companies(id) on delete set null;

create index if not exists idx_leads_company_id on public.leads(company_id);

with matched as (
  select
    l.id as lead_id,
    c.id as company_id
  from public.leads l
  join public.companies c
    on c.workspace_id = l.workspace_id
   and lower(trim(c.name)) = lower(trim(l.company))
  where l.company_id is null
    and l.company is not null
    and trim(l.company) <> ''
)
update public.leads l
set company_id = matched.company_id
from matched
where l.id = matched.lead_id;
