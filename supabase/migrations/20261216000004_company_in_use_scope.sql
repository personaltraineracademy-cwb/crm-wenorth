-- Revisão 2026-12-16: company_in_use (security definer) respondia "em uso / sem
-- uso" para qualquer empresa, até de outro workspace, a quem soubesse o id.
-- Agora só responde sobre empresas dos workspaces de quem pergunta; para as
-- outras devolve false (as regras de empresas já exigem o workspace antes).

create or replace function public.company_in_use(p_company_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
           select 1 from public.companies c
           where c.id = p_company_id
             and c.workspace_id in (select public.my_workspace_ids())
         )
     and (
           exists (select 1 from public.leads where company_id = p_company_id)
        or exists (select 1 from public.deals where company_id = p_company_id)
     );
$$;
