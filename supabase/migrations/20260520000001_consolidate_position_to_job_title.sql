-- Consolidate leads.position into leads.job_title.
-- position is the legacy field (set by the UI form);
-- job_title is used by the API, inbound webhooks, and CSV import/export.
-- This migration copies data from position to job_title where job_title is still empty,
-- so no existing data is lost.
update public.leads
  set job_title = position
  where job_title is null
    and position is not null
    and position <> '';
