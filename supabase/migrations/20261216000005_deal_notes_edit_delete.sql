-- Notas do negócio: editar e apagar.
-- Só linhas de nota (event_type = 'note_added') podem ser alteradas ou apagadas.
-- Os demais eventos do histórico seguem como registro de auditoria (sem update/delete).
--   Editar: só quem escreveu a nota, e só o texto (ver trigger abaixo).
--   Apagar: quem escreveu, ou o administrador do workspace.
-- Nos dois casos o negócio precisa estar acessível a quem age.

alter table public.deal_history
  add column if not exists edited_at timestamptz;

drop policy if exists "dh: update own note" on public.deal_history;
create policy "dh: update own note"
  on public.deal_history for update
  using (
    event_type = 'note_added'
    and user_id = (select auth.uid())
    and exists (
      select 1 from public.deals d
      where d.id = deal_history.deal_id
        and d.workspace_id = deal_history.workspace_id
        and public.can_access_deal(d.workspace_id, d.owner_id, d.pipeline_id))
  )
  with check (
    event_type = 'note_added'
    and user_id = (select auth.uid())
    and exists (
      select 1 from public.deals d
      where d.id = deal_history.deal_id
        and d.workspace_id = deal_history.workspace_id
        and public.can_access_deal(d.workspace_id, d.owner_id, d.pipeline_id))
  );

drop policy if exists "dh: delete own or admin note" on public.deal_history;
create policy "dh: delete own or admin note"
  on public.deal_history for delete
  using (
    event_type = 'note_added'
    and (user_id = (select auth.uid()) or public.is_workspace_admin(workspace_id))
    and exists (
      select 1 from public.deals d
      where d.id = deal_history.deal_id
        and d.workspace_id = deal_history.workspace_id
        and public.can_access_deal(d.workspace_id, d.owner_id, d.pipeline_id))
  );

-- A regra de update não enxerga quais colunas mudaram. Este gatilho garante que,
-- para quem está logado, só o texto da nota muda (e marca a edição): negócio,
-- workspace, autor, tipo e data ficam fixos.
-- Passam sem bloqueio: (1) apagar um usuário, que põe user_id = null no
-- histórico dele (chave estrangeira); (2) rotinas do banco e a chave de serviço
-- (sem usuário logado), que podem corrigir o histórico.
create or replace function public.deal_history_note_update_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.user_id is null and old.user_id is not null then
    return new;
  end if;
  if new.deal_id is distinct from old.deal_id
     or new.workspace_id is distinct from old.workspace_id
     or new.user_id is distinct from old.user_id
     or new.event_type is distinct from old.event_type
     or new.created_at is distinct from old.created_at
     or new.old_value is distinct from old.old_value
     or new.new_value is distinct from old.new_value then
    if (select auth.uid()) is null then
      return new;
    end if;
    raise exception 'Só o texto da nota pode ser alterado.';
  end if;
  if new.details is distinct from old.details then
    new.edited_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists deal_history_note_update_guard on public.deal_history;
create trigger deal_history_note_update_guard
  before update on public.deal_history
  for each row execute function public.deal_history_note_update_guard();
