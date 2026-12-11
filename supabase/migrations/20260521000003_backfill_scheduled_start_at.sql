-- Migration: 20260521000003_backfill_scheduled_start_at
-- Backfills scheduled_start_at for all existing activities that have due_date but no
-- scheduled_start_at. Also ensures assigned_to defaults to the deal owner for any
-- activity that still has it null.
-- This is safe to run multiple times (all conditions are guarded by IS NULL).

-- 1. Backfill scheduled_start_at from due_date for activities missing it
update public.deal_activities
set scheduled_start_at = due_date
where scheduled_start_at is null
  and due_date is not null;

-- 2. Backfill assigned_to from deal owner for activities still missing it
update public.deal_activities da
set assigned_to = d.owner_id
from public.deals d
where da.deal_id = d.id
  and da.workspace_id = d.workspace_id
  and da.assigned_to is null
  and d.owner_id is not null;
