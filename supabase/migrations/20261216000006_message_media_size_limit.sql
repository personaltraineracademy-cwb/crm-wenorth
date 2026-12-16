-- Anexos do WhatsApp: o navegador sobe o arquivo direto para o Storage (sem
-- passar pelo servidor do app). O bucket passa a recusar sozinho arquivos acima
-- de 25 MB, o mesmo limite que o app mostra ao usuário e que o WhatsApp aceita.
insert into storage.buckets (id, name, public, file_size_limit)
values ('message-media', 'message-media', false, 26214400)
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit;
