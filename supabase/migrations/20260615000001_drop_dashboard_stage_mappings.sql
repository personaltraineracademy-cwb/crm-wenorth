-- Remove tabela órfã `dashboard_stage_mappings`.
--
-- Criada no dashboard_builder (20260518000004) para mapear etapas a colunas de
-- funil, mas a feature nunca foi implementada: 0 linhas, 0 referências no código
-- (o dashboard configura tudo via dashboard_widgets). CASCADE limpa o trigger
-- set_dashboard_stage_mappings_updated_at e as policies RLS junto.

drop table if exists public.dashboard_stage_mappings cascade;
