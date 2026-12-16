-- Simulação 2026-12-16 (vendas, A1): qualquer membro editava e apagava todas
-- as empresas do workspace (as regras só olhavam o workspace). Apagar uma
-- empresa em uso tirava a empresa de negócios de outras pessoas.
--
-- Nova regra (igual à de leads e negócios: membro cuida do que é dele):
--   ler e criar: qualquer membro do workspace (como antes);
--   editar: admin, ou membro dono de um lead/negócio ligado à empresa, ou
--           empresa ainda sem lead nem negócio (recém-criada por ele);
--   apagar: admin, ou empresa sem lead nem negócio (desfazer uma criação).

create or replace function public.company_in_use(p_company_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.leads where company_id = p_company_id)
      or exists (select 1 from public.deals where company_id = p_company_id);
$$;

create or replace function public.can_edit_company(p_workspace_id uuid, p_company_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_workspace_id in (select public.my_workspace_ids())
     and (
       public.is_workspace_admin(p_workspace_id)
       or exists (
         select 1 from public.leads l
         where l.company_id = p_company_id and l.workspace_id = p_workspace_id and l.owner_id = (select auth.uid())
       )
       or exists (
         select 1 from public.deals d
         where d.company_id = p_company_id and d.workspace_id = p_workspace_id and d.owner_id = (select auth.uid())
       )
       or not public.company_in_use(p_company_id)
     );
$$;

revoke all on function public.company_in_use(uuid) from public, anon;
revoke all on function public.can_edit_company(uuid, uuid) from public, anon;
grant execute on function public.company_in_use(uuid) to authenticated, service_role;
grant execute on function public.can_edit_company(uuid, uuid) to authenticated, service_role;

drop policy if exists "companies: workspace members can update" on public.companies;
drop policy if exists "companies: workspace members can delete" on public.companies;

create policy "companies: update admin or own linked" on public.companies
  for update
  using (public.can_edit_company(workspace_id, id))
  with check (workspace_id in (select public.my_workspace_ids()));

create policy "companies: delete admin or unused" on public.companies
  for delete
  using (
    workspace_id in (select public.my_workspace_ids())
    and (public.is_workspace_admin(workspace_id) or not public.company_in_use(id))
  );
