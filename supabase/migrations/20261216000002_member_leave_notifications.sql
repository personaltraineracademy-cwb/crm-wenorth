-- Simulação 2026-12-16 (equipe, E-08): avisos do sino de quem saiu do
-- workspace ficavam guardados e voltavam se a pessoa entrasse de novo
-- (apontando para negócios que já não eram dela). Mesma função de antes,
-- com a limpeza dos avisos no fim.

create or replace function public.workspace_members_handover()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_owner uuid;
begin
  select w.owner_id into v_owner from public.workspaces w where w.id = old.workspace_id;
  if not found or v_owner = old.user_id then
    return null;
  end if;

  update public.leads
  set owner_id = v_owner
  where workspace_id = old.workspace_id and owner_id = old.user_id;

  update public.deals
  set owner_id = v_owner
  where workspace_id = old.workspace_id and owner_id = old.user_id;

  update public.deal_activities
  set assigned_to = v_owner
  where workspace_id = old.workspace_id and assigned_to = old.user_id and completed_at is null;

  update public.conversations
  set assigned_to = null
  where workspace_id = old.workspace_id and assigned_to = old.user_id;

  update public.inbound_webhooks
  set default_owner_id = null
  where workspace_id = old.workspace_id and default_owner_id = old.user_id;

  -- Os tokens de API criados por quem saiu deixam de valer.
  update public.api_tokens
  set revoked_at = now()
  where workspace_id = old.workspace_id and created_by = old.user_id and revoked_at is null;

  -- Avisos do sino de quem saiu não servem mais (e voltariam numa reentrada).
  delete from public.notifications
  where workspace_id = old.workspace_id and user_id = old.user_id;

  return null;
end;
$function$;
