alter table public.messages
  add column if not exists status_error_code text,
  add column if not exists status_error_message text;
