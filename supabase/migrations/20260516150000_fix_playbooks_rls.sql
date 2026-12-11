-- Migration: 20260516150000_fix_playbooks_rls
-- Fixes critical RLS vulnerabilities in playbooks and playbook_activities tables.
-- Previous migration used ENABLE (allows postgres/owner to bypass RLS) and
-- FOR ALL USING (...) without WITH CHECK (INSERT not verified by workspace policy).

-- 1. FORCE RLS so the postgres/owner role is also subject to policies
ALTER TABLE public.playbooks FORCE ROW LEVEL SECURITY;
ALTER TABLE public.playbook_activities FORCE ROW LEVEL SECURITY;

-- 2. Add missing indexes for workspace isolation performance
CREATE INDEX IF NOT EXISTS playbooks_workspace_id_idx ON public.playbooks(workspace_id);
CREATE INDEX IF NOT EXISTS playbook_activities_workspace_id_idx ON public.playbook_activities(workspace_id);
CREATE INDEX IF NOT EXISTS playbook_activities_playbook_id_idx ON public.playbook_activities(playbook_id);

-- 3. Add updated_at triggers consistent with the rest of the project
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'set_playbooks_updated_at'
  ) THEN
    CREATE TRIGGER set_playbooks_updated_at
      BEFORE UPDATE ON public.playbooks
      FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'set_playbook_activities_updated_at'
  ) THEN
    CREATE TRIGGER set_playbook_activities_updated_at
      BEFORE UPDATE ON public.playbook_activities
      FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
  END IF;
END $$;

-- 4. Drop all existing policies (old overbroad names AND new granular names from 130000 rewrite)
--    so this migration is idempotent regardless of which version of 130000 was applied.
DROP POLICY IF EXISTS "Users can view playbooks in their workspace" ON public.playbooks;
DROP POLICY IF EXISTS "Users can manage playbooks in their workspace" ON public.playbooks;
DROP POLICY IF EXISTS "Users can view playbook_activities in their workspace" ON public.playbook_activities;
DROP POLICY IF EXISTS "Users can manage playbook_activities in their workspace" ON public.playbook_activities;
DROP POLICY IF EXISTS "playbooks: workspace members can read" ON public.playbooks;
DROP POLICY IF EXISTS "playbooks: workspace members can insert" ON public.playbooks;
DROP POLICY IF EXISTS "playbooks: workspace members can update" ON public.playbooks;
DROP POLICY IF EXISTS "playbooks: workspace members can delete" ON public.playbooks;
DROP POLICY IF EXISTS "playbook_activities: workspace members can read" ON public.playbook_activities;
DROP POLICY IF EXISTS "playbook_activities: workspace members can insert" ON public.playbook_activities;
DROP POLICY IF EXISTS "playbook_activities: workspace members can update" ON public.playbook_activities;
DROP POLICY IF EXISTS "playbook_activities: workspace members can delete" ON public.playbook_activities;

-- 5. Create granular policies for playbooks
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

-- 6. Create granular policies for playbook_activities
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
