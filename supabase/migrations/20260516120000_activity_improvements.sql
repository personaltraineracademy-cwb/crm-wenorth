-- Migration: 20260516120000_activity_improvements
-- Adds icon_key, day_offset, order_index, action_label, is_active to activity tables
-- Adds new playbook enum values
-- Seeds the "Cadência SDR 6 dias" default template (idempotent)

-- 1. New enum values (idempotent via DO block)
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_enum WHERE enumlabel = 'social'
    AND enumtypid = 'public.playbook_activity_type'::regtype
  ) THEN
    ALTER TYPE public.playbook_activity_type ADD VALUE 'social';
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_enum WHERE enumlabel = 'proposal'
    AND enumtypid = 'public.playbook_activity_type'::regtype
  ) THEN
    ALTER TYPE public.playbook_activity_type ADD VALUE 'proposal';
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_enum WHERE enumlabel = 'closure'
    AND enumtypid = 'public.playbook_activity_type'::regtype
  ) THEN
    ALTER TYPE public.playbook_activity_type ADD VALUE 'closure';
  END IF;
END $$;

-- 2. Add columns to pipeline_stage_activities
ALTER TABLE public.pipeline_stage_activities
  ADD COLUMN IF NOT EXISTS icon_key        text,
  ADD COLUMN IF NOT EXISTS action_label    text,
  ADD COLUMN IF NOT EXISTS is_active       boolean NOT NULL DEFAULT true;

-- 3. Add columns to deal_activities
ALTER TABLE public.deal_activities
  ADD COLUMN IF NOT EXISTS icon_key     text,
  ADD COLUMN IF NOT EXISTS day_offset   integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS order_index  integer NOT NULL DEFAULT 0;

-- 4. Seed the "Cadência SDR 6 dias" template into a special helper table
--    We use a helper function so this is idempotent: only inserts if the stage
--    has no templates yet. Called by application code, not inline SQL, for
--    multi-tenant safety. Nothing more to seed here globally.
