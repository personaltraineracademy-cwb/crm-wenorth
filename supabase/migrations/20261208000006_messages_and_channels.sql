-- Auditoria 2026-12 (parte 6): mensagens e canais.
--
-- 1. Mensagens: quem usa o app só LÊ. Toda gravação (enviar, receber pelo
--    webhook, atualizar status de entrega) é feita pelo servidor com a chave de
--    serviço, depois de conferir o acesso. Antes, um Membro com acesso à
--    conversa conseguia alterar direto no banco o endereço do anexo
--    (media_url) ou o texto de uma mensagem já enviada.
-- 2. Canais: o mesmo número de WhatsApp, a mesma conta do Instagram ou a mesma
--    instância não pode estar "conectada" em dois lugares ao mesmo tempo
--    (as mensagens que chegam não saberiam para qual workspace ir).

-- ---------------------------------------------------------------------------
-- 1. Mensagens somente leitura para o usuário
-- ---------------------------------------------------------------------------
drop policy if exists "messages: insert if conversation accessible" on public.messages;
drop policy if exists "messages: update if conversation accessible" on public.messages;
drop policy if exists "messages: delete if conversation accessible" on public.messages;

revoke insert, update, delete on public.messages from anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Um canal conectado por identificador externo
-- ---------------------------------------------------------------------------
-- Se já houver repetidos, o índice não é criado e fica um aviso: é preciso
-- decidir manualmente qual conexão é a verdadeira e desconectar a outra.
do $$
declare
  v_def record;
begin
  for v_def in
    select * from (values
      ('channel_connections_whatsapp_cloud_connected_key', 'whatsapp_cloud', 'phoneNumberId'),
      ('channel_connections_instagram_connected_key',      'instagram',      'instagramUserId'),
      ('channel_connections_zapi_connected_key',           'whatsapp_zapi',  'instanceId')
    ) as t(index_name, provider, config_key)
  loop
    begin
      execute format(
        'create unique index if not exists %I on public.channel_connections ((external_config->>%L)) '
        || 'where provider = %L and status = ''connected'' and external_config->>%L is not null',
        v_def.index_name, v_def.config_key, v_def.provider, v_def.config_key
      );
    exception when unique_violation then
      raise warning 'Índice % não criado: há mais de um canal % conectado com o mesmo %. Desconecte o repetido e rode de novo.',
        v_def.index_name, v_def.provider, v_def.config_key;
    end;
  end loop;
end;
$$;
