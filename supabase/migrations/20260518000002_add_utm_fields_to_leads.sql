-- Migration: 20260518000002_add_utm_fields_to_leads
-- Adds utm_term, utm_content, and utm_track fields to public.leads.

ALTER TABLE public.leads
  ADD COLUMN IF NOT EXISTS utm_term text CHECK (utm_term IS NULL OR length(utm_term) <= 500),
  ADD COLUMN IF NOT EXISTS utm_content text CHECK (utm_content IS NULL OR length(utm_content) <= 500),
  ADD COLUMN IF NOT EXISTS utm_track text CHECK (utm_track IS NULL OR length(utm_track) <= 500);
