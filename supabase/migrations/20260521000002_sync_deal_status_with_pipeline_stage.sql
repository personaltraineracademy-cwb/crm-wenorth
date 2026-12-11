-- Repairs old inconsistencies after pipeline stages became configurable.
-- If a deal was already marked as won/lost, keep that business result and move it
-- to the configured terminal stage. Then align deal.status with the stage role.

with terminal_stages as (
  select
    pipeline_id,
    (array_agg(id order by order_index asc) filter (where status_kind = 'won'))[1] as won_stage_id,
    (array_agg(id order by order_index asc) filter (where status_kind = 'lost'))[1] as lost_stage_id
  from public.pipeline_stages
  group by pipeline_id
)
update public.deals d
set stage_id = case
  when d.status = 'won' and ts.won_stage_id is not null then ts.won_stage_id
  when d.status = 'lost' and ts.lost_stage_id is not null then ts.lost_stage_id
  else d.stage_id
end
from terminal_stages ts
where d.pipeline_id = ts.pipeline_id
  and (
    (d.status = 'won' and ts.won_stage_id is not null and d.stage_id is distinct from ts.won_stage_id)
    or (d.status = 'lost' and ts.lost_stage_id is not null and d.stage_id is distinct from ts.lost_stage_id)
  );

update public.deals d
set status = case s.status_kind
  when 'won' then 'won'
  when 'lost' then 'lost'
  else 'open'
end
from public.pipeline_stages s
where d.stage_id = s.id
  and d.pipeline_id = s.pipeline_id
  and d.status is distinct from case s.status_kind
    when 'won' then 'won'
    when 'lost' then 'lost'
    else 'open'
  end;
