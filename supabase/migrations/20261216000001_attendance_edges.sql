-- Simulação 2026-12-16: painel de Atendimento com números errados na borda do período.
--
-- O painel lê as mensagens do período com 1 dia antes e 3 depois. Quando o
-- contato já esperava havia mais de 1 dia (bloco começou antes), o bloco
-- "começava" dentro do período e o tempo de resposta saía curto demais. Quando
-- a resposta vinha mais de 3 dias depois do fim, a conversa virava "sem
-- resposta". Esta função devolve, para as conversas com mensagem na janela, só
-- as duas pontas que faltam:
--   * a primeira mensagem recebida ainda sem resposta antes da janela;
--   * a primeira resposta de uma pessoa depois da janela.
-- Roda com as permissões de quem chama (RLS das mensagens vale).

create or replace function public.attendance_edges(p_workspace_id uuid, p_from timestamptz, p_to timestamptz)
returns table (conversation_id uuid, direction text, sender_type text, sender_id uuid, at timestamptz)
language sql
stable
security invoker
set search_path = ''
as $$
  with active as (
    select distinct m.conversation_id
    from public.messages m
    where m.workspace_id = p_workspace_id
      and m.provider_timestamp >= p_from
      and m.provider_timestamp < p_to
  ),
  last_reply as (
    select m.conversation_id, max(m.provider_timestamp) as at
    from public.messages m
    join active a on a.conversation_id = m.conversation_id
    where m.workspace_id = p_workspace_id
      and m.direction = 'outbound'
      and m.deleted_at is null
      and m.sender_type::text not in ('bot', 'system', 'automation', 'automated', 'workflow')
      and m.provider_timestamp < p_from
    group by m.conversation_id
  ),
  open_before as (
    select distinct on (m.conversation_id)
      m.conversation_id, m.direction::text, m.sender_type::text, m.sender_id, m.provider_timestamp
    from public.messages m
    join active a on a.conversation_id = m.conversation_id
    left join last_reply r on r.conversation_id = m.conversation_id
    where m.workspace_id = p_workspace_id
      and m.direction = 'inbound'
      and m.deleted_at is null
      and m.provider_timestamp < p_from
      and (r.at is null or m.provider_timestamp > r.at)
    order by m.conversation_id, m.provider_timestamp
  ),
  reply_after as (
    select distinct on (m.conversation_id)
      m.conversation_id, m.direction::text, m.sender_type::text, m.sender_id, m.provider_timestamp
    from public.messages m
    join active a on a.conversation_id = m.conversation_id
    where m.workspace_id = p_workspace_id
      and m.direction = 'outbound'
      and m.deleted_at is null
      and m.sender_type::text not in ('bot', 'system', 'automation', 'automated', 'workflow')
      and m.provider_timestamp >= p_to
    order by m.conversation_id, m.provider_timestamp
  )
  select * from open_before
  union all
  select * from reply_after
$$;

revoke all on function public.attendance_edges(uuid, timestamptz, timestamptz) from public, anon;
grant execute on function public.attendance_edges(uuid, timestamptz, timestamptz) to authenticated, service_role;

create index if not exists idx_messages_conversation_ts on public.messages (conversation_id, provider_timestamp);

notify pgrst, 'reload schema';
