-- Auditoria 2026-12 (parte 7): busca que ignora acento e maiúsculas.
--
-- Antes: a busca usava ILIKE direto nas colunas, e "joao" não achava "João",
-- "conceicao" não achava "Conceição". Em português isso faz a busca parecer
-- quebrada.
--
-- Agora: cada tabela buscável ganha um "campo calculado" search_text (função
-- que recebe a linha), com o texto sem acento e em minúsculas. O app compara
-- esse campo com o termo digitado, também sem acento. Não muda nenhuma tabela
-- nem o que `select *` devolve: campo calculado só aparece quando é pedido.

create extension if not exists unaccent with schema extensions;

-- Texto sem acento e em minúsculas. IMMUTABLE (com o dicionário explícito) para
-- poder ser usado em índice no futuro.
create or replace function public.search_normalize(value text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select lower(extensions.unaccent('extensions.unaccent'::regdictionary, coalesce(value, '')))
$$;

comment on function public.search_normalize(text) is
  'Texto sem acento e em minúsculas, para busca.';

-- Leads: nome, empresa, e-mail e telefone (os mesmos campos de antes).
create or replace function public.search_text(lead public.leads)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select public.search_normalize(
    coalesce(lead.name, '') || ' ' || coalesce(lead.company, '') || ' ' ||
    coalesce(lead.email, '') || ' ' || coalesce(lead.phone, '')
  )
$$;

-- Negócios: título.
create or replace function public.search_text(deal public.deals)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select public.search_normalize(deal.title)
$$;

-- Empresas: nome.
create or replace function public.search_text(company public.companies)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select public.search_normalize(company.name)
$$;

-- Conversas: nome do contato, identificador (telefone/usuário) e id da conversa
-- no canal (os mesmos campos de antes).
create or replace function public.search_text(conversation public.conversations)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select public.search_normalize(
    coalesce(conversation.contact_name, '') || ' ' || coalesce(conversation.contact_handle, '') || ' ' ||
    coalesce(conversation.provider_thread_id, '')
  )
$$;

-- As funções não leem nenhuma tabela (só a linha recebida), então não abrem
-- dado nenhum: quem chama já passou pelo RLS para ter a linha.
revoke all on function public.search_normalize(text) from public, anon;
revoke all on function public.search_text(public.leads) from public, anon;
revoke all on function public.search_text(public.deals) from public, anon;
revoke all on function public.search_text(public.companies) from public, anon;
revoke all on function public.search_text(public.conversations) from public, anon;

grant execute on function public.search_normalize(text) to authenticated, service_role;
grant execute on function public.search_text(public.leads) to authenticated, service_role;
grant execute on function public.search_text(public.deals) to authenticated, service_role;
grant execute on function public.search_text(public.companies) to authenticated, service_role;
grant execute on function public.search_text(public.conversations) to authenticated, service_role;

-- O PostgREST precisa reler o esquema para enxergar os campos calculados.
notify pgrst, 'reload schema';
