-- Auditoria final 2026-12-15: busca por telefone ignora a formatação.
--
-- Antes: o telefone entrava na busca como foi gravado ("(11) 99999-9999"), então
-- digitar "11999999999" não achava ninguém, e o campo WhatsApp do lead nem
-- entrava na busca. Agora o texto de busca leva também o telefone e o WhatsApp
-- só com os dígitos. Nas conversas, o identificador do contato também ganha a
-- versão só com dígitos.

create or replace function public.search_text(lead public.leads)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select public.search_normalize(
    coalesce(lead.name, '') || ' ' || coalesce(lead.company, '') || ' ' ||
    coalesce(lead.email, '') || ' ' || coalesce(lead.phone, '') || ' ' ||
    coalesce(lead.whatsapp, '') || ' ' ||
    regexp_replace(coalesce(lead.phone, ''), '\D', '', 'g') || ' ' ||
    regexp_replace(coalesce(lead.whatsapp, ''), '\D', '', 'g')
  )
$$;

create or replace function public.search_text(conversation public.conversations)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select public.search_normalize(
    coalesce(conversation.contact_name, '') || ' ' || coalesce(conversation.contact_handle, '') || ' ' ||
    coalesce(conversation.provider_thread_id, '') || ' ' ||
    regexp_replace(coalesce(conversation.contact_handle, ''), '\D', '', 'g')
  )
$$;

notify pgrst, 'reload schema';
