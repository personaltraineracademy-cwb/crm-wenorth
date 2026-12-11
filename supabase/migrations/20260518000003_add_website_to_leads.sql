-- Migration: 20260518000003_add_website_to_leads
-- Adds website field to public.leads.

ALTER TABLE public.leads
  ADD COLUMN IF NOT EXISTS website text CHECK (website IS NULL OR length(website) <= 500);
