-- Migration: 20260516170000_clint_crm_structure
-- Implements multi-entity structure (Contacts, Companies, Deals) and Custom Fields.

-- 1. COMPANIES table
CREATE TABLE IF NOT EXISTS public.companies (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id         uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  name                 text NOT NULL,
  website              text,
  cnpj                 text,
  city                 text,
  state                text,
  category             text,
  segment              text,
  employee_count       text,
  current_crm          text,
  faturamento_estimado text,
  linkedin_url         text,
  notes                text,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_companies_workspace_id ON public.companies (workspace_id);
ALTER TABLE public.companies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.companies FORCE ROW LEVEL SECURITY;

CREATE POLICY "companies: workspace members can read" ON public.companies FOR SELECT USING (workspace_id IN (SELECT public.my_workspace_ids()));
CREATE POLICY "companies: workspace members can insert" ON public.companies FOR INSERT WITH CHECK (workspace_id IN (SELECT public.my_workspace_ids()));
CREATE POLICY "companies: workspace members can update" ON public.companies FOR UPDATE USING (workspace_id IN (SELECT public.my_workspace_ids()));
CREATE POLICY "companies: workspace members can delete" ON public.companies FOR DELETE USING (workspace_id IN (SELECT public.my_workspace_ids()));

-- 2. CONTACTS (LEADS) refinement
ALTER TABLE public.leads 
  ADD COLUMN IF NOT EXISTS whatsapp text,
  ADD COLUMN IF NOT EXISTS instagram text,
  ADD COLUMN IF NOT EXISTS job_title text,
  ADD COLUMN IF NOT EXISTS birthdate date,
  ADD COLUMN IF NOT EXISTS utm_source text,
  ADD COLUMN IF NOT EXISTS utm_medium text,
  ADD COLUMN IF NOT EXISTS utm_campaign text,
  ADD COLUMN IF NOT EXISTS origin text;

-- 3. DEALS refinement
ALTER TABLE public.deals
  ADD COLUMN IF NOT EXISTS company_id uuid REFERENCES public.companies(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'open', -- open, won, lost
  ADD COLUMN IF NOT EXISTS product_name text,
  ADD COLUMN IF NOT EXISTS temperature text, -- cold, warm, hot
  ADD COLUMN IF NOT EXISTS expected_close_date date,
  ADD COLUMN IF NOT EXISTS lost_reason text,
  ADD COLUMN IF NOT EXISTS utm_source text,
  ADD COLUMN IF NOT EXISTS utm_medium text,
  ADD COLUMN IF NOT EXISTS utm_campaign text,
  ADD COLUMN IF NOT EXISTS utm_content text,
  ADD COLUMN IF NOT EXISTS utm_term text,
  ADD COLUMN IF NOT EXISTS origin_page text,
  ADD COLUMN IF NOT EXISTS acquisition_channel text,
  ADD COLUMN IF NOT EXISTS landing_page_url text,
  ADD COLUMN IF NOT EXISTS proposal_url text,
  ADD COLUMN IF NOT EXISTS payment_url text,
  ADD COLUMN IF NOT EXISTS scheduling_url text,
  ADD COLUMN IF NOT EXISTS contract_url text;

-- 4. CUSTOM FIELDS
CREATE TYPE public.custom_field_type AS ENUM (
  'text', 'number', 'monetary', 'date', 'datetime', 'phone', 'email', 'url', 'select', 'multi_select', 'textarea', 'checkbox'
);

CREATE TYPE public.custom_field_entity AS ENUM ('contact', 'company', 'deal');

CREATE TABLE IF NOT EXISTS public.custom_field_definitions (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id      uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  entity_type       public.custom_field_entity NOT NULL,
  group_name        text NOT NULL DEFAULT 'Geral',
  label             text NOT NULL,
  field_type        public.custom_field_type NOT NULL DEFAULT 'text',
  placeholder       text,
  options           jsonb, -- For select/multi_select
  is_required       boolean NOT NULL DEFAULT false,
  sort_order        integer NOT NULL DEFAULT 0,
  is_active         boolean NOT NULL DEFAULT true,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cfd_workspace_id ON public.custom_field_definitions (workspace_id);
ALTER TABLE public.custom_field_definitions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "cfd: workspace members can read" ON public.custom_field_definitions FOR SELECT USING (workspace_id IN (SELECT public.my_workspace_ids()));
CREATE POLICY "cfd: workspace members can manage" ON public.custom_field_definitions FOR ALL USING (workspace_id IN (SELECT public.my_workspace_ids()));

CREATE TABLE IF NOT EXISTS public.custom_field_values (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id      uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  field_id          uuid NOT NULL REFERENCES public.custom_field_definitions(id) ON DELETE CASCADE,
  entity_id         uuid NOT NULL, -- id of contact, company or deal
  value             text,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE(field_id, entity_id)
);

CREATE INDEX IF NOT EXISTS idx_cfv_workspace_id ON public.custom_field_values (workspace_id);
CREATE INDEX IF NOT EXISTS idx_cfv_entity_id ON public.custom_field_values (entity_id);
ALTER TABLE public.custom_field_values ENABLE ROW LEVEL SECURITY;

CREATE POLICY "cfv: workspace members can read" ON public.custom_field_values FOR SELECT USING (workspace_id IN (SELECT public.my_workspace_ids()));
CREATE POLICY "cfv: workspace members can manage" ON public.custom_field_values FOR ALL USING (workspace_id IN (SELECT public.my_workspace_ids()));

-- 5. HISTORY Expansion
-- Note: deal_history_event enum is expanded via ALTER TYPE if possible, but in Postgres it's easier to use check constraints if it changes a lot.
-- Since it's an enum, we'll try to add values.
ALTER TYPE public.deal_history_event ADD VALUE IF NOT EXISTS 'contact_updated';
ALTER TYPE public.deal_history_event ADD VALUE IF NOT EXISTS 'company_updated';
ALTER TYPE public.deal_history_event ADD VALUE IF NOT EXISTS 'field_updated';
ALTER TYPE public.deal_history_event ADD VALUE IF NOT EXISTS 'deal_created';
ALTER TYPE public.deal_history_event ADD VALUE IF NOT EXISTS 'playbook_applied';
ALTER TYPE public.deal_history_event ADD VALUE IF NOT EXISTS 'activity_created';
ALTER TYPE public.deal_history_event ADD VALUE IF NOT EXISTS 'activity_updated';

-- 6. Trigger for updated_at
CREATE TRIGGER set_companies_updated_at BEFORE UPDATE ON public.companies FOR EACH ROW EXECUTE PROCEDURE public.set_updated_at();
CREATE TRIGGER set_cfd_updated_at BEFORE UPDATE ON public.custom_field_definitions FOR EACH ROW EXECUTE PROCEDURE public.set_updated_at();
CREATE TRIGGER set_cfv_updated_at BEFORE UPDATE ON public.custom_field_values FOR EACH ROW EXECUTE PROCEDURE public.set_updated_at();
