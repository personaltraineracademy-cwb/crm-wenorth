-- Painel de Atendimento: conversas esperando resposta e índice por período.
--
-- A função é "security invoker": roda com o usuário logado, então o RLS de
-- conversations e messages continua valendo (Membro só vê as conversas dele).

-- Mensagens do período (o painel lê por janela de tempo, não a tabela inteira).
create index if not exists idx_messages_workspace_provider_ts
  on public.messages (workspace_id, provider_timestamp);

create or replace function public.attendance_waiting_conversations(p_workspace_id uuid)
returns table (
  conversation_id uuid,
  waiting_since timestamptz,
  provider public.channel_provider,
  contact_name text,
  lead_id uuid
)
language sql
stable
security invoker
set search_path = public
as $$
  select
    c.id,
    -- Desde quando espera: primeira mensagem recebida depois da última resposta de pessoa.
    (
      select min(m.provider_timestamp)
      from public.messages m
      where m.conversation_id = c.id
        and m.deleted_at is null
        and m.direction = 'inbound'
        and m.provider_timestamp > coalesce(
          (
            select max(r.provider_timestamp)
            from public.messages r
            where r.conversation_id = c.id
              and r.deleted_at is null
              and r.direction = 'outbound'
              and r.sender_type::text not in ('bot', 'system', 'automation', 'automated', 'workflow')
          ),
          '-infinity'::timestamptz
        )
    ),
    c.provider,
    c.contact_name,
    c.lead_id
  from public.conversations c
  join lateral (
    select m.direction
    from public.messages m
    where m.conversation_id = c.id and m.deleted_at is null
    order by m.provider_timestamp desc, m.created_at desc
    limit 1
  ) last_message on true
  where c.workspace_id = p_workspace_id
    and c.status = 'open'
    and last_message.direction = 'inbound';
$$;

revoke all on function public.attendance_waiting_conversations(uuid) from public, anon;
grant execute on function public.attendance_waiting_conversations(uuid) to authenticated;
