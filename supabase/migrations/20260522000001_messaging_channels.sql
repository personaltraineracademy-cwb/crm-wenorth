-- =============================================================================
-- PipeFlow CRM — Canais de Mensagens Omnicanal (WhatsApp & Instagram)
-- Migration: 20260522000001_messaging_channels
--
-- Adiciona tabelas para conexões de canais, conversas/threads e mensagens.
-- Define RLS e ativação do Supabase Realtime.
-- =============================================================================

-- 1. Enums para providers e status
create type public.channel_provider as enum ('instagram', 'whatsapp_zapi', 'whatsapp_cloud');
create type public.channel_status as enum ('connected', 'disconnected', 'error');
create type public.conversation_status as enum ('open', 'resolved', 'pending');
create type public.message_direction as enum ('inbound', 'outbound');
create type public.message_sender_type as enum ('contact', 'agent');
create type public.message_content_type as enum ('text', 'image', 'audio', 'video', 'document');
create type public.message_status as enum ('sent', 'delivered', 'read', 'failed');

-- 2. Tabela public.channel_connections — Conexões de canais do workspace
create table public.channel_connections (
  id                uuid primary key default gen_random_uuid(),
  workspace_id      uuid not null references public.workspaces (id) on delete cascade,
  provider          public.channel_provider not null,
  status            public.channel_status not null default 'disconnected',
  account_handle    text,
  account_name      text,
  account_avatar    text,
  access_token      text,
  token_expires_at  timestamptz,
  external_config   jsonb not null default '{}'::jsonb,
  connected_by      uuid references auth.users (id) on delete set null,
  connected_at      timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  error_message     text
);

create index idx_channel_connections_workspace_id on public.channel_connections (workspace_id);

create trigger set_channel_connections_updated_at
  before update on public.channel_connections
  for each row execute procedure public.set_updated_at();

alter table public.channel_connections force row level security;

-- 3. Tabela public.conversations — Tópicos de conversas / threads por contato e canal
create table public.conversations (
  id                    uuid primary key default gen_random_uuid(),
  workspace_id          uuid not null references public.workspaces (id) on delete cascade,
  channel_connection_id uuid not null references public.channel_connections (id) on delete cascade,
  lead_id               uuid references public.leads (id) on delete set null,
  deal_id               uuid references public.deals (id) on delete set null,
  assigned_to           uuid references auth.users (id) on delete set null,
  provider              public.channel_provider not null,
  provider_thread_id    text not null,
  contact_handle        text,
  contact_name          text,
  contact_avatar_url    text,
  status                public.conversation_status not null default 'open',
  last_message_at       timestamptz not null default now(),
  last_message_preview  text,
  unread_count          integer not null default 0 check (unread_count >= 0),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  constraint uq_channel_thread unique (channel_connection_id, provider_thread_id)
);

create index idx_conversations_workspace_id on public.conversations (workspace_id);
create index idx_conversations_channel_connection_id on public.conversations (channel_connection_id);
create index idx_conversations_lead_id on public.conversations (lead_id);
create index idx_conversations_deal_id on public.conversations (deal_id);
create index idx_conversations_assigned_to on public.conversations (assigned_to);

create trigger set_conversations_updated_at
  before update on public.conversations
  for each row execute procedure public.set_updated_at();

alter table public.conversations force row level security;

-- 4. Tabela public.messages — Mensagens individuais de cada conversa
create table public.messages (
  id                  uuid primary key default gen_random_uuid(),
  conversation_id     uuid not null references public.conversations (id) on delete cascade,
  workspace_id        uuid not null references public.workspaces (id) on delete cascade,
  direction           public.message_direction not null,
  sender_type         public.message_sender_type not null,
  sender_id           uuid references auth.users (id) on delete set null,
  provider_message_id text,
  content_type        public.message_content_type not null default 'text',
  content             text,
  media_url           text,
  status              public.message_status not null default 'sent',
  provider_timestamp  timestamptz not null default now(),
  created_at          timestamptz not null default now(),
  constraint uq_conv_msg_id unique (conversation_id, provider_message_id)
);

create index idx_messages_conversation_id on public.messages (conversation_id);
create index idx_messages_workspace_id on public.messages (workspace_id);

alter table public.messages force row level security;

-- 5. Políticas RLS (Row Level Security) isoladas por workspace
create policy "channel_connections: workspace members can read"
  on public.channel_connections for select
  using (workspace_id = any(array(select public.my_workspace_ids())));

create policy "channel_connections: workspace members can insert"
  on public.channel_connections for insert
  with check (workspace_id = any(array(select public.my_workspace_ids())));

create policy "channel_connections: workspace members can update"
  on public.channel_connections for update
  using (workspace_id = any(array(select public.my_workspace_ids())));

create policy "channel_connections: workspace members can delete"
  on public.channel_connections for delete
  using (workspace_id = any(array(select public.my_workspace_ids())));

create policy "conversations: workspace members can read"
  on public.conversations for select
  using (workspace_id = any(array(select public.my_workspace_ids())));

create policy "conversations: workspace members can insert"
  on public.conversations for insert
  with check (workspace_id = any(array(select public.my_workspace_ids())));

create policy "conversations: workspace members can update"
  on public.conversations for update
  using (workspace_id = any(array(select public.my_workspace_ids())));

create policy "conversations: workspace members can delete"
  on public.conversations for delete
  using (workspace_id = any(array(select public.my_workspace_ids())));

create policy "messages: workspace members can read"
  on public.messages for select
  using (workspace_id = any(array(select public.my_workspace_ids())));

create policy "messages: workspace members can insert"
  on public.messages for insert
  with check (workspace_id = any(array(select public.my_workspace_ids())));

create policy "messages: workspace members can update"
  on public.messages for update
  using (workspace_id = any(array(select public.my_workspace_ids())));

create policy "messages: workspace members can delete"
  on public.messages for delete
  using (workspace_id = any(array(select public.my_workspace_ids())));

-- 6. Habilita o Supabase Realtime para conversas e mensagens
alter publication supabase_realtime add table public.conversations;
alter publication supabase_realtime add table public.messages;
