-- API tokens table: stores hashed API tokens for external access
CREATE TABLE public.api_tokens (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  created_by   uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name         text NOT NULL,
  token_hash   text NOT NULL UNIQUE,
  scopes       text[] NOT NULL DEFAULT '{}',
  last_used_at timestamptz,
  expires_at   timestamptz,
  revoked_at   timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_api_tokens_workspace_id ON public.api_tokens (workspace_id);
CREATE INDEX idx_api_tokens_token_hash   ON public.api_tokens (token_hash);

ALTER TABLE public.api_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.api_tokens FORCE ROW LEVEL SECURITY;

CREATE POLICY "api_tokens: workspace members can select"
  ON public.api_tokens FOR SELECT
  USING (workspace_id IN (SELECT public.my_workspace_ids()));

CREATE POLICY "api_tokens: workspace members can insert"
  ON public.api_tokens FOR INSERT
  WITH CHECK (workspace_id IN (SELECT public.my_workspace_ids()));

CREATE POLICY "api_tokens: workspace members can update"
  ON public.api_tokens FOR UPDATE
  USING (workspace_id IN (SELECT public.my_workspace_ids()));

CREATE POLICY "api_tokens: workspace members can delete"
  ON public.api_tokens FOR DELETE
  USING (workspace_id IN (SELECT public.my_workspace_ids()));

-- Outbound webhook subscriptions
CREATE TABLE public.webhook_subscriptions (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id      uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  name              text NOT NULL,
  url               text NOT NULL,
  events            text[] NOT NULL DEFAULT '{}',
  secret            text NOT NULL,
  is_active         boolean NOT NULL DEFAULT true,
  last_triggered_at timestamptz,
  last_status_code  integer,
  created_at        timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_webhook_subscriptions_workspace_id ON public.webhook_subscriptions (workspace_id);

ALTER TABLE public.webhook_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.webhook_subscriptions FORCE ROW LEVEL SECURITY;

CREATE POLICY "webhook_subscriptions: workspace members can select"
  ON public.webhook_subscriptions FOR SELECT
  USING (workspace_id IN (SELECT public.my_workspace_ids()));

CREATE POLICY "webhook_subscriptions: workspace members can insert"
  ON public.webhook_subscriptions FOR INSERT
  WITH CHECK (workspace_id IN (SELECT public.my_workspace_ids()));

CREATE POLICY "webhook_subscriptions: workspace members can update"
  ON public.webhook_subscriptions FOR UPDATE
  USING (workspace_id IN (SELECT public.my_workspace_ids()));

CREATE POLICY "webhook_subscriptions: workspace members can delete"
  ON public.webhook_subscriptions FOR DELETE
  USING (workspace_id IN (SELECT public.my_workspace_ids()));

-- Webhook delivery audit log
CREATE TABLE public.webhook_delivery_logs (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  webhook_id      uuid NOT NULL REFERENCES public.webhook_subscriptions(id) ON DELETE CASCADE,
  event_type      text NOT NULL,
  payload         jsonb NOT NULL DEFAULT '{}',
  response_status integer,
  error_message   text,
  attempt_count   integer NOT NULL DEFAULT 1,
  delivered_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_webhook_delivery_logs_webhook_id ON public.webhook_delivery_logs (webhook_id);
CREATE INDEX idx_webhook_delivery_logs_delivered_at ON public.webhook_delivery_logs (delivered_at DESC);

ALTER TABLE public.webhook_delivery_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.webhook_delivery_logs FORCE ROW LEVEL SECURITY;

CREATE POLICY "webhook_delivery_logs: workspace members can select via webhook"
  ON public.webhook_delivery_logs FOR SELECT
  USING (
    webhook_id IN (
      SELECT id FROM public.webhook_subscriptions
      WHERE workspace_id IN (SELECT public.my_workspace_ids())
    )
  );

-- Inbound webhook configurations (URL-keyed lead intake)
CREATE TABLE public.inbound_webhooks (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id     uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  name             text NOT NULL,
  webhook_key      text NOT NULL UNIQUE,
  pipeline_id      uuid REFERENCES public.pipelines(id) ON DELETE SET NULL,
  default_stage_id uuid REFERENCES public.pipeline_stages(id) ON DELETE SET NULL,
  default_owner_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  default_tags     text[] NOT NULL DEFAULT '{}',
  default_product  text,
  field_map        jsonb NOT NULL DEFAULT '{}',
  is_active        boolean NOT NULL DEFAULT true,
  created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX idx_inbound_webhooks_key       ON public.inbound_webhooks (webhook_key);
CREATE INDEX        idx_inbound_webhooks_workspace  ON public.inbound_webhooks (workspace_id);

ALTER TABLE public.inbound_webhooks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inbound_webhooks FORCE ROW LEVEL SECURITY;

CREATE POLICY "inbound_webhooks: workspace members can select"
  ON public.inbound_webhooks FOR SELECT
  USING (workspace_id IN (SELECT public.my_workspace_ids()));

CREATE POLICY "inbound_webhooks: workspace members can insert"
  ON public.inbound_webhooks FOR INSERT
  WITH CHECK (workspace_id IN (SELECT public.my_workspace_ids()));

CREATE POLICY "inbound_webhooks: workspace members can update"
  ON public.inbound_webhooks FOR UPDATE
  USING (workspace_id IN (SELECT public.my_workspace_ids()));

CREATE POLICY "inbound_webhooks: workspace members can delete"
  ON public.inbound_webhooks FOR DELETE
  USING (workspace_id IN (SELECT public.my_workspace_ids()));
