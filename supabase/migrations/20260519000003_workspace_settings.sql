-- Add timezone and currency settings to workspaces
alter table public.workspaces
  add column if not exists timezone text not null default 'America/Sao_Paulo',
  add column if not exists currency  text not null default 'BRL';

comment on column public.workspaces.timezone is 'IANA timezone string, e.g. America/Sao_Paulo';
comment on column public.workspaces.currency  is 'ISO 4217 currency code, e.g. BRL, USD, EUR';
