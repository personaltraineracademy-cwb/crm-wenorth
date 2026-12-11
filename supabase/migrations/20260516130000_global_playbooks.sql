-- Migration: 20260516130000_global_playbooks
-- Adds global playbooks tables to allow independent cadence templates.

-- 1. playbooks table
CREATE TABLE IF NOT EXISTS public.playbooks (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
  updated_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- 2. playbook_activities table (the items inside a playbook)
CREATE TABLE IF NOT EXISTS public.playbook_activities (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  playbook_id uuid NOT NULL REFERENCES public.playbooks(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  title text NOT NULL,
  activity_type public.playbook_activity_type NOT NULL,
  icon_key text,
  day_offset integer NOT NULL DEFAULT 1,
  order_index integer NOT NULL DEFAULT 0,
  script text,
  action_label text,
  created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
  updated_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- 3. Indexes for workspace isolation performance
CREATE INDEX IF NOT EXISTS playbooks_workspace_id_idx ON public.playbooks(workspace_id);
CREATE INDEX IF NOT EXISTS playbook_activities_workspace_id_idx ON public.playbook_activities(workspace_id);
CREATE INDEX IF NOT EXISTS playbook_activities_playbook_id_idx ON public.playbook_activities(playbook_id);

-- 4. updated_at triggers (consistent with the rest of the project)
CREATE TRIGGER set_playbooks_updated_at
  BEFORE UPDATE ON public.playbooks
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER set_playbook_activities_updated_at
  BEFORE UPDATE ON public.playbook_activities
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 5. RLS — FORCE (not ENABLE) so that the postgres/owner role is also subject to policies
ALTER TABLE public.playbooks FORCE ROW LEVEL SECURITY;
ALTER TABLE public.playbook_activities FORCE ROW LEVEL SECURITY;

-- 6. Granular RLS policies for playbooks (SELECT/INSERT/UPDATE/DELETE separately)
--    INSERT uses WITH CHECK; SELECT/UPDATE/DELETE use USING — consistent with project pattern.

DROP POLICY IF EXISTS "Users can view playbooks in their workspace" ON public.playbooks;
DROP POLICY IF EXISTS "Users can manage playbooks in their workspace" ON public.playbooks;

CREATE POLICY "playbooks: workspace members can read"
  ON public.playbooks FOR SELECT
  USING (workspace_id IN (SELECT public.my_workspace_ids()));

CREATE POLICY "playbooks: workspace members can insert"
  ON public.playbooks FOR INSERT
  WITH CHECK (workspace_id IN (SELECT public.my_workspace_ids()));

CREATE POLICY "playbooks: workspace members can update"
  ON public.playbooks FOR UPDATE
  USING (workspace_id IN (SELECT public.my_workspace_ids()));

CREATE POLICY "playbooks: workspace members can delete"
  ON public.playbooks FOR DELETE
  USING (workspace_id IN (SELECT public.my_workspace_ids()));

-- 7. Granular RLS policies for playbook_activities

DROP POLICY IF EXISTS "Users can view playbook_activities in their workspace" ON public.playbook_activities;
DROP POLICY IF EXISTS "Users can manage playbook_activities in their workspace" ON public.playbook_activities;

CREATE POLICY "playbook_activities: workspace members can read"
  ON public.playbook_activities FOR SELECT
  USING (workspace_id IN (SELECT public.my_workspace_ids()));

CREATE POLICY "playbook_activities: workspace members can insert"
  ON public.playbook_activities FOR INSERT
  WITH CHECK (workspace_id IN (SELECT public.my_workspace_ids()));

CREATE POLICY "playbook_activities: workspace members can update"
  ON public.playbook_activities FOR UPDATE
  USING (workspace_id IN (SELECT public.my_workspace_ids()));

CREATE POLICY "playbook_activities: workspace members can delete"
  ON public.playbook_activities FOR DELETE
  USING (workspace_id IN (SELECT public.my_workspace_ids()));
