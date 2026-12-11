-- WhatsApp por QR code (WAHA), parte 1: o novo tipo de canal.
--
-- Fica num arquivo só dele porque o Postgres não deixa usar um valor novo de
-- enum na mesma transação em que ele foi criado (a parte 2 usa o valor em
-- índices e regras).

alter type public.channel_provider add value if not exists 'whatsapp_waha';
