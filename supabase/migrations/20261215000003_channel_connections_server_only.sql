-- Auditoria final 2026-12-15 (SEG-02): canais só são gravados pelo servidor.
--
-- Antes: o admin de qualquer workspace podia gravar direto em
-- channel_connections (pela chave pública), escolhendo provider, status e
-- external_config. Com isso dava para apontar para uma sessão do WhatsApp que
-- não é do CRM, reservar o número de outra empresa ou, com os canais da Meta
-- ligados, desviar mensagens. Qualquer pessoa vira admin criando uma conta.
--
-- Agora: o usuário só lê (admin, do próprio workspace) e pode apagar a linha
-- do próprio workspace. Criar e alterar passa sempre por rota do servidor, que
-- confere o admin e grava com a service role.

drop policy if exists "channel_connections: workspace admins can insert" on public.channel_connections;
drop policy if exists "channel_connections: workspace admins can update" on public.channel_connections;

revoke insert, update on public.channel_connections from authenticated;
revoke insert, update on public.channel_connections from anon;

-- SEG-06: a conversa só pode usar canal do próprio workspace. Antes o banco
-- aceitava uma conversa com o canal de outra empresa, o que podia bloquear a
-- entrada de um cliente dela (o par canal + número é único). Hoje nenhuma
-- conversa está nessa situação; a chave é validada na hora.
alter table public.channel_connections
  add constraint channel_connections_id_workspace_key unique (id, workspace_id);

alter table public.conversations
  add constraint conversations_channel_workspace_fk
  foreign key (channel_connection_id, workspace_id)
  references public.channel_connections (id, workspace_id)
  on delete cascade;
