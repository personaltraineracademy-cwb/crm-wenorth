-- Testes das regras de banco do WhatsApp por QR code (migração 20261208000011).
-- Roda tudo dentro de uma transação e desfaz no fim (não deixa nada no banco).
--
-- Uso (banco local):
--   docker exec -i supabase_db_pipeflow-supabase psql -U postgres -X -q -At < supabase/tests/waha_routing.sql
-- Cada linha da saída começa com "ok" ou "FALHOU".
\set ON_ERROR_ROLLBACK on
\set VERBOSITY terse
begin;

create or replace function pg_temp.check(p_ok boolean, p_label text) returns text
language sql as $$ select case when p_ok then 'ok     ' else 'FALHOU ' end || p_label $$;

-- Cenário: workspace PRO "A" (admin a1, membro a2 só no funil 1, membro a3 em nenhum funil)
-- e workspace FREE "F" (admin f1).
insert into auth.users (id, email, instance_id, aud, role) values
  ('a1000000-0000-0000-0000-0000000000a1','waha-a1@pipeflow.local','00000000-0000-0000-0000-000000000000','authenticated','authenticated'),
  ('a2000000-0000-0000-0000-0000000000a2','waha-a2@pipeflow.local','00000000-0000-0000-0000-000000000000','authenticated','authenticated'),
  ('a3000000-0000-0000-0000-0000000000a3','waha-a3@pipeflow.local','00000000-0000-0000-0000-000000000000','authenticated','authenticated'),
  ('f1000000-0000-0000-0000-0000000000f1','waha-f1@pipeflow.local','00000000-0000-0000-0000-000000000000','authenticated','authenticated');
insert into workspaces (id, name, slug, owner_id, plan) values
  ('aaaa0000-0000-0000-0000-00000000a0a0','Waha A','waha-a','a1000000-0000-0000-0000-0000000000a1','pro'),
  ('ffff0000-0000-0000-0000-00000000f0f0','Waha F','waha-f','f1000000-0000-0000-0000-0000000000f1','free');
insert into workspace_members (workspace_id, user_id, role) values
  ('aaaa0000-0000-0000-0000-00000000a0a0','a1000000-0000-0000-0000-0000000000a1','admin'),
  ('aaaa0000-0000-0000-0000-00000000a0a0','a2000000-0000-0000-0000-0000000000a2','member'),
  ('aaaa0000-0000-0000-0000-00000000a0a0','a3000000-0000-0000-0000-0000000000a3','member'),
  ('ffff0000-0000-0000-0000-00000000f0f0','f1000000-0000-0000-0000-0000000000f1','admin');
-- Funil 1 é o mais antigo (padrão); funil 2 é mais novo.
insert into pipelines (id, workspace_id, name, created_at) values
  ('a0000000-0000-0000-0000-0000000f0001','aaaa0000-0000-0000-0000-00000000a0a0','Funil 1', now() - interval '2 days'),
  ('a0000000-0000-0000-0000-0000000f0002','aaaa0000-0000-0000-0000-00000000a0a0','Funil 2', now() - interval '1 day'),
  ('f0000000-0000-0000-0000-0000000f0001','ffff0000-0000-0000-0000-00000000f0f0','Funil F', now() - interval '1 day');
insert into pipeline_stages (id, pipeline_id, name, order_index, status_kind) values
  ('a0000000-0000-0000-0000-00000e010001','a0000000-0000-0000-0000-0000000f0001','Ganho',5,'won'),
  ('a0000000-0000-0000-0000-00000e010002','a0000000-0000-0000-0000-0000000f0001','Entrada',0,'open'),
  ('a0000000-0000-0000-0000-00000e010003','a0000000-0000-0000-0000-0000000f0001','Proposta',1,'open'),
  ('a0000000-0000-0000-0000-00000e020001','a0000000-0000-0000-0000-0000000f0002','Triagem',0,'open'),
  ('a0000000-0000-0000-0000-00000e020002','a0000000-0000-0000-0000-0000000f0002','Qualificado',1,'open'),
  ('f0000000-0000-0000-0000-00000e010001','f0000000-0000-0000-0000-0000000f0001','Entrada F',0,'open');
insert into pipeline_members (pipeline_id, user_id, workspace_id) values
  ('a0000000-0000-0000-0000-0000000f0001','a2000000-0000-0000-0000-0000000000a2','aaaa0000-0000-0000-0000-00000000a0a0');
insert into channel_connections (id, workspace_id, provider, status, connected_by, external_config) values
  ('a0000000-0000-0000-0000-00000000c001','aaaa0000-0000-0000-0000-00000000a0a0','whatsapp_waha','connected','a1000000-0000-0000-0000-0000000000a1','{"sessionName":"pf_teste_a","phone":"5511900000001"}'),
  ('f0000000-0000-0000-0000-00000000c001','ffff0000-0000-0000-0000-00000000f0f0','whatsapp_waha','connected','f1000000-0000-0000-0000-0000000000f1','{"sessionName":"pf_teste_f","phone":"5511900000002"}');

create or replace function pg_temp.new_conv(p_id uuid, p_ws uuid, p_conn uuid, p_thread text, p_name text default null)
returns uuid language sql as $$
  insert into public.conversations (id, workspace_id, channel_connection_id, provider, provider_thread_id, contact_name)
  values (p_id, p_ws, p_conn, 'whatsapp_waha', p_thread, p_name) returning id
$$;

-- ---------------------------------------------------------------------------
-- A. Padrão (sem configuração): funil mais antigo, primeira etapa aberta, quem conectou
-- ---------------------------------------------------------------------------
select pg_temp.new_conv('c0000000-0000-0000-0000-000000000001','aaaa0000-0000-0000-0000-00000000a0a0','a0000000-0000-0000-0000-00000000c001','5511911110001','Maria Padrão');
create temp table r1 as select public.route_new_conversation('c0000000-0000-0000-0000-000000000001', null, 'Maria Padrão', '+5511911110001') as r;
select pg_temp.check((select r->>'status' = 'routed' and (r->>'created_lead')::boolean and (r->>'created_deal')::boolean from r1), 'A1 conversa nova: cria lead e negócio');
select pg_temp.check((select d.pipeline_id = 'a0000000-0000-0000-0000-0000000f0001' and d.stage_id = 'a0000000-0000-0000-0000-00000e010002' and d.owner_id = 'a1000000-0000-0000-0000-0000000000a1' and d.title = 'Maria Padrão' and d.status = 'open' and d.acquisition_channel = 'WhatsApp'
  from deals d, r1 where d.id = (r1.r->>'deal_id')::uuid), 'A2 negócio no funil mais antigo, 1ª etapa aberta (não a "Ganho"), dono = quem conectou');
select pg_temp.check((select l.name = 'Maria Padrão' and l.phone = '+5511911110001' and l.whatsapp = '+5511911110001' and l.status = 'new' and l.origin = 'WhatsApp' and l.owner_id = 'a1000000-0000-0000-0000-0000000000a1'
  from leads l, r1 where l.id = (r1.r->>'lead_id')::uuid), 'A3 lead com nome, telefone, origem WhatsApp');
select pg_temp.check((select c.lead_id = (r1.r->>'lead_id')::uuid and c.deal_id = (r1.r->>'deal_id')::uuid from conversations c, r1 where c.id = 'c0000000-0000-0000-0000-000000000001'), 'A4 conversa ligada ao lead e ao negócio');
create temp table r1b as select public.route_new_conversation('c0000000-0000-0000-0000-000000000001', null, 'Maria Padrão', '+5511911110001') as r;
select pg_temp.check((select r->>'status' = 'already_routed' from r1b)
  and (select count(*) = 1 from leads where workspace_id = 'aaaa0000-0000-0000-0000-00000000a0a0')
  and (select count(*) = 1 from deals where workspace_id = 'aaaa0000-0000-0000-0000-00000000a0a0'), 'A5 chamar de novo não duplica lead nem negócio');

-- ---------------------------------------------------------------------------
-- B. Funil, etapa e responsável configurados
-- ---------------------------------------------------------------------------
insert into workspace_inbox_settings (workspace_id, pipeline_id, stage_id, owner_id) values
  ('aaaa0000-0000-0000-0000-00000000a0a0','a0000000-0000-0000-0000-0000000f0002','a0000000-0000-0000-0000-00000e020002','a1000000-0000-0000-0000-0000000000a1');
select pg_temp.new_conv('c0000000-0000-0000-0000-000000000002','aaaa0000-0000-0000-0000-00000000a0a0','a0000000-0000-0000-0000-00000000c001','5511911110002','João Config');
create temp table r2 as select public.route_new_conversation('c0000000-0000-0000-0000-000000000002', null, 'João Config', '+5511911110002') as r;
select pg_temp.check((select d.pipeline_id = 'a0000000-0000-0000-0000-0000000f0002' and d.stage_id = 'a0000000-0000-0000-0000-00000e020002' from deals d, r2 where d.id = (r2.r->>'deal_id')::uuid), 'B1 respeita o funil e a etapa configurados');

-- Só o funil configurado (sem etapa): primeira etapa aberta dele.
update workspace_inbox_settings set stage_id = null where workspace_id = 'aaaa0000-0000-0000-0000-00000000a0a0';
select pg_temp.new_conv('c0000000-0000-0000-0000-000000000003','aaaa0000-0000-0000-0000-00000000a0a0','a0000000-0000-0000-0000-00000000c001','5511911110003','Ana Sem Etapa');
create temp table r3 as select public.route_new_conversation('c0000000-0000-0000-0000-000000000003', null, 'Ana Sem Etapa', '+5511911110003') as r;
select pg_temp.check((select d.stage_id = 'a0000000-0000-0000-0000-00000e020001' from deals d, r3 where d.id = (r3.r->>'deal_id')::uuid), 'B2 sem etapa configurada: primeira etapa aberta do funil escolhido');

-- Responsável Membro que participa do funil 1.
update workspace_inbox_settings set pipeline_id = 'a0000000-0000-0000-0000-0000000f0001', owner_id = 'a2000000-0000-0000-0000-0000000000a2' where workspace_id = 'aaaa0000-0000-0000-0000-00000000a0a0';
select pg_temp.new_conv('c0000000-0000-0000-0000-000000000004','aaaa0000-0000-0000-0000-00000000a0a0','a0000000-0000-0000-0000-00000000c001','5511911110004','Caio do Membro');
create temp table r4 as select public.route_new_conversation('c0000000-0000-0000-0000-000000000004', null, 'Caio do Membro', '+5511911110004') as r;
select pg_temp.check((select d.owner_id = 'a2000000-0000-0000-0000-0000000000a2' and l.owner_id = 'a2000000-0000-0000-0000-0000000000a2' from deals d, leads l, r4 where d.id = (r4.r->>'deal_id')::uuid and l.id = (r4.r->>'lead_id')::uuid), 'B3 responsável configurado vira dono do lead e do negócio');

-- O Membro responsável enxerga a conversa, o lead e o negócio (RLS); o outro Membro não.
set local role authenticated; set local request.jwt.claims = '{"sub":"a2000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select pg_temp.check((select count(*) = 1 from conversations where id = 'c0000000-0000-0000-0000-000000000004') and (select count(*) = 1 from deals where title = 'Caio do Membro') and (select count(*) = 0 from conversations where id = 'c0000000-0000-0000-0000-000000000001'), 'B4 Membro responsável vê a conversa dele e não vê a do admin');
reset role;
set local role authenticated; set local request.jwt.claims = '{"sub":"a3000000-0000-0000-0000-0000000000a3","role":"authenticated"}';
select pg_temp.check((select count(*) = 0 from conversations) and (select count(*) = 0 from deals), 'B5 outro Membro não vê nada disso');
reset role;

-- Validações da configuração
\echo '--- B6 a B9: cada um deve dar ERROR (mensagem em português)'
update workspace_inbox_settings set pipeline_id = 'f0000000-0000-0000-0000-0000000f0001' where workspace_id = 'aaaa0000-0000-0000-0000-00000000a0a0';
update workspace_inbox_settings set stage_id = 'a0000000-0000-0000-0000-00000e020001' where workspace_id = 'aaaa0000-0000-0000-0000-00000000a0a0';
update workspace_inbox_settings set stage_id = 'a0000000-0000-0000-0000-00000e010001' where workspace_id = 'aaaa0000-0000-0000-0000-00000000a0a0';
update workspace_inbox_settings set owner_id = 'a3000000-0000-0000-0000-0000000000a3' where workspace_id = 'aaaa0000-0000-0000-0000-00000000a0a0';
select pg_temp.check((select pipeline_id = 'a0000000-0000-0000-0000-0000000f0001' and stage_id is null and owner_id = 'a2000000-0000-0000-0000-0000000000a2' from workspace_inbox_settings where workspace_id = 'aaaa0000-0000-0000-0000-00000000a0a0'), 'B6-B9 funil de outro workspace, etapa de outro funil, etapa fechada e responsável sem acesso foram recusados');

-- Responsável configurado perdeu o acesso ao funil depois: cai para quem conectou o canal.
delete from pipeline_members where user_id = 'a2000000-0000-0000-0000-0000000000a2';
select pg_temp.new_conv('c0000000-0000-0000-0000-000000000005','aaaa0000-0000-0000-0000-00000000a0a0','a0000000-0000-0000-0000-00000000c001','5511911110005','Dora Sem Dono');
create temp table r5 as select public.route_new_conversation('c0000000-0000-0000-0000-000000000005', null, 'Dora Sem Dono', '+5511911110005') as r;
select pg_temp.check((select d.owner_id = 'a1000000-0000-0000-0000-0000000000a1' from deals d, r5 where d.id = (r5.r->>'deal_id')::uuid), 'B10 responsável sem acesso ao funil: usa quem conectou o canal');

-- Funil configurado foi apagado: volta para o funil mais antigo.
update workspace_inbox_settings set pipeline_id = 'a0000000-0000-0000-0000-0000000f0002', owner_id = null where workspace_id = 'aaaa0000-0000-0000-0000-00000000a0a0';
delete from deals where pipeline_id = 'a0000000-0000-0000-0000-0000000f0002';
delete from pipelines where id = 'a0000000-0000-0000-0000-0000000f0002';
select pg_temp.check((select pipeline_id is null from workspace_inbox_settings where workspace_id = 'aaaa0000-0000-0000-0000-00000000a0a0'), 'B11 apagar o funil configurado limpa a configuração');
select pg_temp.new_conv('c0000000-0000-0000-0000-000000000006','aaaa0000-0000-0000-0000-00000000a0a0','a0000000-0000-0000-0000-00000000c001','5511911110006','Eva Funil Apagado');
create temp table r6 as select public.route_new_conversation('c0000000-0000-0000-0000-000000000006', null, 'Eva Funil Apagado', '+5511911110006') as r;
select pg_temp.check((select d.pipeline_id = 'a0000000-0000-0000-0000-0000000f0001' from deals d, r6 where d.id = (r6.r->>'deal_id')::uuid), 'B12 depois disso, a conversa nova vai para o funil mais antigo');

-- ---------------------------------------------------------------------------
-- C. Lead que já existe
-- ---------------------------------------------------------------------------
-- Lead com negócio ABERTO: liga a conversa ao negócio existente, sem criar outro.
select pg_temp.new_conv('c0000000-0000-0000-0000-000000000007','aaaa0000-0000-0000-0000-00000000a0a0','a0000000-0000-0000-0000-00000000c001','5511911119999','Maria de novo');
create temp table r7 as select public.route_new_conversation('c0000000-0000-0000-0000-000000000007', (select (r->>'lead_id')::uuid from r1), 'Maria de novo', '+5511911119999') as r;
select pg_temp.check((select r7.r->>'status' = 'routed' and not (r7.r->>'created_lead')::boolean and not (r7.r->>'created_deal')::boolean and r7.r->>'deal_id' = r1.r->>'deal_id' from r7, r1), 'C1 lead com negócio aberto: reaproveita lead e negócio');

-- Lead só com negócio GANHO: cria negócio novo para o mesmo lead.
update deals set stage_id = 'a0000000-0000-0000-0000-00000e010001' where id = (select (r->>'deal_id')::uuid from r1);
select pg_temp.new_conv('c0000000-0000-0000-0000-000000000008','aaaa0000-0000-0000-0000-00000000a0a0','a0000000-0000-0000-0000-00000000c001','5511911118888','Maria cliente');
create temp table r8 as select public.route_new_conversation('c0000000-0000-0000-0000-000000000008', (select (r->>'lead_id')::uuid from r1), 'Maria cliente', '+5511911118888') as r;
select pg_temp.check((select not (r8.r->>'created_lead')::boolean and (r8.r->>'created_deal')::boolean and r8.r->>'lead_id' = r1.r->>'lead_id' and r8.r->>'deal_id' <> r1.r->>'deal_id' from r8, r1), 'C2 lead só com negócio ganho: mesmo lead, negócio novo');

-- Lead de OUTRO workspace informado por engano: é ignorado e cria um novo aqui.
insert into leads (id, workspace_id, owner_id, name) values ('f0000000-0000-0000-0000-0000001ead01','ffff0000-0000-0000-0000-00000000f0f0','f1000000-0000-0000-0000-0000000000f1','Lead do F');
select pg_temp.new_conv('c0000000-0000-0000-0000-000000000009','aaaa0000-0000-0000-0000-00000000a0a0','a0000000-0000-0000-0000-00000000c001','5511911117777','Zé Cruzado');
create temp table r9 as select public.route_new_conversation('c0000000-0000-0000-0000-000000000009', 'f0000000-0000-0000-0000-0000001ead01', 'Zé Cruzado', '+5511911117777') as r;
select pg_temp.check((select (r9.r->>'created_lead')::boolean and r9.r->>'lead_id' <> 'f0000000-0000-0000-0000-0000001ead01' from r9)
  and (select l.workspace_id = 'aaaa0000-0000-0000-0000-00000000a0a0' from leads l, r9 where l.id = (r9.r->>'lead_id')::uuid), 'C3 lead de outro workspace nunca é usado');

-- Sem nome: usa o telefone.
select pg_temp.new_conv('c0000000-0000-0000-0000-00000000000a','aaaa0000-0000-0000-0000-00000000a0a0','a0000000-0000-0000-0000-00000000c001','5511911116666', null);
create temp table ra as select public.route_new_conversation('c0000000-0000-0000-0000-00000000000a', null, '   ', '+5511911116666') as r;
select pg_temp.check((select l.name = '+5511911116666' from leads l, ra where l.id = (ra.r->>'lead_id')::uuid), 'C4 contato sem nome: o lead leva o telefone como nome');

-- ---------------------------------------------------------------------------
-- D. Desligado, e conversa inexistente
-- ---------------------------------------------------------------------------
update workspace_inbox_settings set auto_lead_enabled = false where workspace_id = 'aaaa0000-0000-0000-0000-00000000a0a0';
select pg_temp.new_conv('c0000000-0000-0000-0000-00000000000b','aaaa0000-0000-0000-0000-00000000a0a0','a0000000-0000-0000-0000-00000000c001','5511911115555','Sem Lead');
create temp table rd1 as select public.route_new_conversation('c0000000-0000-0000-0000-00000000000b', null, 'Sem Lead', '+5511911115555') as r;
select pg_temp.check((select r->>'status' = 'disabled' from rd1)
  and (select lead_id is null and deal_id is null from conversations where id = 'c0000000-0000-0000-0000-00000000000b'), 'D1 desligado nas configurações: conversa fica sem lead');
select pg_temp.check((select (public.route_new_conversation('00000000-0000-0000-0000-00000000dead'))->>'status' = 'not_found'), 'D2 conversa que não existe: not_found');

-- ---------------------------------------------------------------------------
-- E. Plano Free
-- ---------------------------------------------------------------------------
insert into leads (workspace_id, owner_id, name)
select 'ffff0000-0000-0000-0000-00000000f0f0','f1000000-0000-0000-0000-0000000000f1','Lead ' || g from generate_series(1, 48) g;
select pg_temp.new_conv('c0000000-0000-0000-0000-0000000000f1','ffff0000-0000-0000-0000-00000000f0f0','f0000000-0000-0000-0000-00000000c001','5511922220001','Lead 50');
create temp table rf1 as select public.route_new_conversation('c0000000-0000-0000-0000-0000000000f1', null, 'Lead 50', '+5511922220001') as r;
select pg_temp.check((select r->>'status' = 'routed' from rf1)
  and (select count(*) = 50 from leads where workspace_id = 'ffff0000-0000-0000-0000-00000000f0f0'), 'E1 Free: o lead nº 50 ainda entra');
select pg_temp.new_conv('c0000000-0000-0000-0000-0000000000f2','ffff0000-0000-0000-0000-00000000f0f0','f0000000-0000-0000-0000-00000000c001','5511922220002','Lead 51');
create temp table rf2 as select public.route_new_conversation('c0000000-0000-0000-0000-0000000000f2', null, 'Lead 51', '+5511922220002') as r;
select pg_temp.check((select r->>'status' = 'lead_limit' from rf2)
  and (select count(*) = 50 from leads where workspace_id = 'ffff0000-0000-0000-0000-00000000f0f0')
  and (select lead_id is null and deal_id is null from conversations where id = 'c0000000-0000-0000-0000-0000000000f2')
  and (select count(*) = 1 from deals where workspace_id = 'ffff0000-0000-0000-0000-00000000f0f0'), 'E2 Free no limite: status lead_limit, nada criado, conversa preservada');

\echo '--- E3: deve dar ERROR (PF004, segundo canal conectado no Free)'
insert into channel_connections (id, workspace_id, provider, status) values ('f0000000-0000-0000-0000-00000000c002','ffff0000-0000-0000-0000-00000000f0f0','instagram','connected');
select pg_temp.check((select count(*) = 1 from channel_connections where workspace_id = 'ffff0000-0000-0000-0000-00000000f0f0'), 'E3 Free: segundo canal conectado é recusado pelo banco');
insert into channel_connections (id, workspace_id, provider, status) values ('f0000000-0000-0000-0000-00000000c003','ffff0000-0000-0000-0000-00000000f0f0','instagram','disconnected');
\echo '--- E4: deve dar ERROR (PF004 ao tentar ligar o segundo canal)'
update channel_connections set status = 'connected' where id = 'f0000000-0000-0000-0000-00000000c003';
select pg_temp.check((select status = 'disconnected' from channel_connections where id = 'f0000000-0000-0000-0000-00000000c003'), 'E4 Free: ligar um segundo canal já cadastrado também é recusado');
update channel_connections set status = 'disconnected' where id = 'f0000000-0000-0000-0000-00000000c001';
update channel_connections set status = 'connected' where id = 'f0000000-0000-0000-0000-00000000c003';
select pg_temp.check((select status = 'connected' from channel_connections where id = 'f0000000-0000-0000-0000-00000000c003'), 'E5 Free: depois de desconectar o primeiro, o outro conecta');
update channel_connections set account_name = 'x' where id = 'f0000000-0000-0000-0000-00000000c003';
select pg_temp.check((select account_name = 'x' and status = 'connected' from channel_connections where id = 'f0000000-0000-0000-0000-00000000c003'), 'E6 atualizar um canal já conectado continua permitido');
insert into channel_connections (id, workspace_id, provider, status) values ('a0000000-0000-0000-0000-00000000c002','aaaa0000-0000-0000-0000-00000000a0a0','instagram','connected');
select pg_temp.check((select count(*) = 2 from channel_connections where workspace_id = 'aaaa0000-0000-0000-0000-00000000a0a0' and status = 'connected'), 'E7 Pro: dois canais conectados');

-- ---------------------------------------------------------------------------
-- F. Canal WAHA: unicidade
-- ---------------------------------------------------------------------------
\echo '--- F1 a F3: cada um deve dar ERROR (duplicate key)'
insert into channel_connections (workspace_id, provider, status) values ('aaaa0000-0000-0000-0000-00000000a0a0','whatsapp_waha','disconnected');
update channel_connections set external_config = '{"sessionName":"pf_teste_a","phone":"5511900000009"}' where id = 'f0000000-0000-0000-0000-00000000c001';
update channel_connections set status = 'disconnected' where id = 'f0000000-0000-0000-0000-00000000c003';
update channel_connections set status = 'connected', external_config = '{"sessionName":"pf_teste_f","phone":"5511900000001"}' where id = 'f0000000-0000-0000-0000-00000000c001';
select pg_temp.check((select count(*) = 1 from channel_connections where workspace_id = 'aaaa0000-0000-0000-0000-00000000a0a0' and provider = 'whatsapp_waha')
  and (select external_config->>'sessionName' = 'pf_teste_f' and status = 'disconnected' from channel_connections where id = 'f0000000-0000-0000-0000-00000000c001'),
  'F1-F3 um canal WAHA por workspace, sessão única, mesmo número não conecta em dois workspaces');

-- ---------------------------------------------------------------------------
-- G. Permissões
-- ---------------------------------------------------------------------------
set local role authenticated; set local request.jwt.claims = '{"sub":"a1000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
\echo '--- G1: deve dar ERROR (permission denied for function route_new_conversation)'
select public.route_new_conversation('c0000000-0000-0000-0000-00000000000b');
select pg_temp.check((select count(*) = 1 from workspace_inbox_settings), 'G2 Admin lê a configuração do próprio workspace');
update workspace_inbox_settings set auto_lead_enabled = true where workspace_id = 'aaaa0000-0000-0000-0000-00000000a0a0';
select pg_temp.check((select auto_lead_enabled from workspace_inbox_settings where workspace_id = 'aaaa0000-0000-0000-0000-00000000a0a0'), 'G3 Admin altera a configuração');
reset role;
set local role authenticated; set local request.jwt.claims = '{"sub":"a2000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select pg_temp.check((select count(*) = 0 from workspace_inbox_settings), 'G4 Membro não lê a configuração');
update workspace_inbox_settings set auto_lead_enabled = false;
reset role;
select pg_temp.check((select auto_lead_enabled from workspace_inbox_settings where workspace_id = 'aaaa0000-0000-0000-0000-00000000a0a0'), 'G5 Membro não altera a configuração');
set local role authenticated; set local request.jwt.claims = '{"sub":"f1000000-0000-0000-0000-0000000000f1","role":"authenticated"}';
select pg_temp.check((select count(*) = 0 from workspace_inbox_settings), 'G6 Admin de outro workspace não lê a configuração');
\echo '--- G7: deve dar ERROR (row-level security) ao gravar configuração de outro workspace'
insert into workspace_inbox_settings (workspace_id) values ('aaaa0000-0000-0000-0000-00000000a0a0') on conflict (workspace_id) do update set auto_lead_enabled = false;
reset role;
select pg_temp.check((select auto_lead_enabled from workspace_inbox_settings where workspace_id = 'aaaa0000-0000-0000-0000-00000000a0a0'), 'G7 configuração do workspace A continua como o Admin dele deixou');
set local role anon; set local request.jwt.claims = '{"role":"anon"}';
\echo '--- G8: deve dar ERROR (permission denied) para anônimo'
select count(*) from workspace_inbox_settings;
reset role;

-- ---------------------------------------------------------------------------
-- H. Achados da revisão independente
-- ---------------------------------------------------------------------------
-- H1/H2: as funções de apoio não respondem a usuário logado (revelariam dados de outro workspace).
set local role authenticated; set local request.jwt.claims = '{"sub":"f1000000-0000-0000-0000-0000000000f1","role":"authenticated"}';
\echo '--- H1 e H2: cada um deve dar ERROR (permission denied for function)'
select public.inbox_target_pipeline('aaaa0000-0000-0000-0000-00000000a0a0', null);
select public.user_can_own_deals_in('aaaa0000-0000-0000-0000-00000000a0a0', 'a1000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-0000000f0001');
\echo '--- H3: deve dar ERROR (permission denied for function patch_channel_config)'
select public.patch_channel_config('a0000000-0000-0000-0000-00000000c001', '{"phone":"5511900000099"}');
reset role;

-- H4: a tela (admin logado) continua conseguindo salvar, com as funções de apoio fechadas.
insert into pipelines (id, workspace_id, name) values ('a0000000-0000-0000-0000-0000000f0004','aaaa0000-0000-0000-0000-00000000a0a0','Funil 4');
insert into pipeline_stages (id, pipeline_id, name, order_index, status_kind) values
  ('a0000000-0000-0000-0000-00000e040001','a0000000-0000-0000-0000-0000000f0004','Entrada 4',0,'open'),
  ('a0000000-0000-0000-0000-00000e040002','a0000000-0000-0000-0000-0000000f0004','Qualificado 4',1,'open');
set local role authenticated; set local request.jwt.claims = '{"sub":"a1000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
update workspace_inbox_settings
  set pipeline_id = 'a0000000-0000-0000-0000-0000000f0004', stage_id = 'a0000000-0000-0000-0000-00000e040002', owner_id = 'a1000000-0000-0000-0000-0000000000a1', auto_lead_enabled = true
  where workspace_id = 'aaaa0000-0000-0000-0000-00000000a0a0';
reset role;
select pg_temp.check((select pipeline_id = 'a0000000-0000-0000-0000-0000000f0004' and stage_id = 'a0000000-0000-0000-0000-00000e040002' and owner_id = 'a1000000-0000-0000-0000-0000000000a1'
  from workspace_inbox_settings where workspace_id = 'aaaa0000-0000-0000-0000-00000000a0a0'), 'H4 Admin salva funil, etapa e responsável pela tela');

-- H5: gravação parcial do canal não apaga as outras chaves.
select public.patch_channel_config('a0000000-0000-0000-0000-00000000c001', '{"lastSyncAt":"2026-12-08T10:00:00.000Z"}');
select pg_temp.check((select external_config->>'lastSyncAt' = '2026-12-08T10:00:00.000Z' and external_config->>'phone' = '5511900000001' and external_config->>'sessionName' = 'pf_teste_a'
  from channel_connections where id = 'a0000000-0000-0000-0000-00000000c001'), 'H5 patch_channel_config troca só a chave informada');

-- H6: conversa roteada cujo lead foi apagado não volta para o funil sozinha.
select pg_temp.new_conv('c0000000-0000-0000-0000-0000000000f6','aaaa0000-0000-0000-0000-00000000a0a0','a0000000-0000-0000-0000-00000000c001','5511911110606','Apagado de Propósito');
create temp table rh6 as select public.route_new_conversation('c0000000-0000-0000-0000-0000000000f6', null, 'Apagado de Propósito', '+5511911110606') as r;
select pg_temp.check((select r->>'status' = 'routed' from rh6) and (select routed_at is not null from conversations where id = 'c0000000-0000-0000-0000-0000000000f6'), 'H6a conversa roteada fica marcada (routed_at)');
delete from deals where id = (select (r->>'deal_id')::uuid from rh6);
delete from leads where id = (select (r->>'lead_id')::uuid from rh6);
select pg_temp.check((select lead_id is null and deal_id is null from conversations where id = 'c0000000-0000-0000-0000-0000000000f6'), 'H6b apagar o lead e o negócio solta a conversa');
create temp table rh6b as select public.route_new_conversation('c0000000-0000-0000-0000-0000000000f6', null, 'Apagado de Propósito', '+5511911110606') as r;
select pg_temp.check((select r->>'status' = 'already_routed' from rh6b) and (select count(*) = 0 from leads where workspace_id = 'aaaa0000-0000-0000-0000-00000000a0a0' and name = 'Apagado de Propósito'),
  'H6c mensagem nova não recria o lead apagado');

-- H7: funil escolhido em "Novas conversas" pode ser excluído; a configuração volta ao padrão.
insert into pipelines (id, workspace_id, name) values ('a0000000-0000-0000-0000-0000000f0003','aaaa0000-0000-0000-0000-00000000a0a0','Funil 3');
insert into pipeline_stages (id, pipeline_id, name, order_index, status_kind) values ('a0000000-0000-0000-0000-00000e030001','a0000000-0000-0000-0000-0000000f0003','Entrada 3',0,'open');
update workspace_inbox_settings set pipeline_id = 'a0000000-0000-0000-0000-0000000f0003', stage_id = 'a0000000-0000-0000-0000-00000e030001', owner_id = 'a1000000-0000-0000-0000-0000000000a1'
  where workspace_id = 'aaaa0000-0000-0000-0000-00000000a0a0';
delete from pipelines where id = 'a0000000-0000-0000-0000-0000000f0003';
select pg_temp.check((select count(*) = 0 from pipelines where id = 'a0000000-0000-0000-0000-0000000f0003')
  and (select pipeline_id is null and stage_id is null and owner_id = 'a1000000-0000-0000-0000-0000000000a1' from workspace_inbox_settings where workspace_id = 'aaaa0000-0000-0000-0000-00000000a0a0'),
  'H7 excluir o funil escolhido funciona e a configuração volta ao funil padrão');

-- H8: só a etapa escolhida é apagada: fica o funil, a etapa volta à primeira.
update workspace_inbox_settings set pipeline_id = 'a0000000-0000-0000-0000-0000000f0004', stage_id = 'a0000000-0000-0000-0000-00000e040002'
  where workspace_id = 'aaaa0000-0000-0000-0000-00000000a0a0';
delete from pipeline_stages where id = 'a0000000-0000-0000-0000-00000e040002';
select pg_temp.check((select pipeline_id = 'a0000000-0000-0000-0000-0000000f0004' and stage_id is null from workspace_inbox_settings where workspace_id = 'aaaa0000-0000-0000-0000-00000000a0a0'),
  'H8 excluir a etapa escolhida mantém o funil e volta à primeira etapa');

-- H9: responsável (membro só do funil 4) perde o lugar quando o funil 4 some e o padrão vira o funil 1.
insert into pipeline_members (pipeline_id, user_id, workspace_id) values ('a0000000-0000-0000-0000-0000000f0004','a3000000-0000-0000-0000-0000000000a3','aaaa0000-0000-0000-0000-00000000a0a0');
update workspace_inbox_settings set owner_id = 'a3000000-0000-0000-0000-0000000000a3' where workspace_id = 'aaaa0000-0000-0000-0000-00000000a0a0';
select pg_temp.check((select owner_id = 'a3000000-0000-0000-0000-0000000000a3' from workspace_inbox_settings where workspace_id = 'aaaa0000-0000-0000-0000-00000000a0a0'), 'H9a membro do funil escolhido pode ser o responsável');
delete from pipelines where id = 'a0000000-0000-0000-0000-0000000f0004';
select pg_temp.check((select pipeline_id is null and owner_id is null from workspace_inbox_settings where workspace_id = 'aaaa0000-0000-0000-0000-00000000a0a0'),
  'H9b responsável sem acesso ao funil que passou a valer volta ao padrão');

-- H10: a tela continua barrada quando escolhe errado (a tolerância vale só para exclusões).
\echo '--- H10: deve dar ERROR (A etapa escolhida precisa ser uma etapa aberta do funil escolhido.)'
update workspace_inbox_settings set pipeline_id = 'a0000000-0000-0000-0000-0000000f0001', stage_id = 'a0000000-0000-0000-0000-00000e010001' where workspace_id = 'aaaa0000-0000-0000-0000-00000000a0a0';
select pg_temp.check((select pipeline_id is null and stage_id is null from workspace_inbox_settings where workspace_id = 'aaaa0000-0000-0000-0000-00000000a0a0'), 'H10 etapa de ganho continua recusada pela tela');

rollback;
