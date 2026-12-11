-- Migration: 20260516140000_deal_activities_action_label
-- Adds action_label to deal_activities and pipeline_stage_activities

ALTER TABLE public.deal_activities ADD COLUMN IF NOT EXISTS action_label text;
ALTER TABLE public.pipeline_stage_activities ADD COLUMN IF NOT EXISTS action_label text;
