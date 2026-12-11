-- Índices de performance (Fase 1).
--
-- A maior parte do schema já estava bem indexada (workspace_id em todas as
-- tabelas quentes; deal_tags coberto pela PK composta (deal_id, tag_id)).
-- Estes são os poucos índices genuinamente aditivos, todos IF NOT EXISTS e
-- somente aditivos (não alteram dados nem travam tabela em base pequena).

-- getDeals ordena por created_at dentro do workspace. Índice composto evita o
-- sort em memória quando a base de negócios cresce.
create index if not exists idx_deals_workspace_created
  on public.deals (workspace_id, created_at);

-- getDeals conta atividades por negócio (deal_id) lendo completed_at.
-- Índice cobrindo evita ir à heap para somar total/concluídas.
create index if not exists idx_da_deal_completed
  on public.deal_activities (deal_id, completed_at);

-- getLeads ordena por created_at desc dentro do workspace (listagem de leads).
create index if not exists idx_leads_workspace_created
  on public.leads (workspace_id, created_at desc);
