-- Campo Google Meu Negócio (GMN) no contato/lead.
-- (instagram já existe; aqui só adicionamos a coluna do GMN.)
alter table public.leads add column if not exists google_business text;
