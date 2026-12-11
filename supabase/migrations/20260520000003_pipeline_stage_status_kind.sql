-- Adds a stable semantic role for pipeline stages.
-- Stage names remain editable, but each pipeline must have one fixed won stage
-- and one fixed lost stage so reporting can rely on deal.status consistently.

alter table public.pipeline_stages
  add column status_kind text not null default 'open'
  check (status_kind in ('open', 'won', 'lost'));

update public.pipeline_stages
set status_kind = 'won'
where lower(name) like '%ganho%' or color = 'emerald';

update public.pipeline_stages
set status_kind = 'lost'
where lower(name) like '%perdido%' or color = 'rose';

with ranked as (
  select
    id,
    pipeline_id,
    row_number() over (partition by pipeline_id order by order_index desc, created_at desc) as rn
  from public.pipeline_stages
  where pipeline_id not in (
    select pipeline_id from public.pipeline_stages where status_kind = 'lost'
  )
)
update public.pipeline_stages s
set status_kind = 'lost'
from ranked r
where s.id = r.id and r.rn = 1;

with ranked as (
  select
    id,
    pipeline_id,
    row_number() over (partition by pipeline_id order by order_index desc, created_at desc) as rn
  from public.pipeline_stages
  where status_kind = 'open'
    and pipeline_id not in (
      select pipeline_id from public.pipeline_stages where status_kind = 'won'
    )
)
update public.pipeline_stages s
set status_kind = 'won'
from ranked r
where s.id = r.id and r.rn = 1;

update public.pipeline_stages
set color = case status_kind
  when 'won' then 'emerald'
  when 'lost' then 'rose'
  else color
end;

create unique index pipeline_stages_one_won_per_pipeline
  on public.pipeline_stages (pipeline_id)
  where status_kind = 'won';

create unique index pipeline_stages_one_lost_per_pipeline
  on public.pipeline_stages (pipeline_id)
  where status_kind = 'lost';

