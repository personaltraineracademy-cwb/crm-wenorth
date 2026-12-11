-- Conferência do banco ANTES de aplicar as migrações 20261208000001 a 000004.
-- Só leitura: não altera nada. Rode no SQL Editor do Supabase do projeto real
-- e guarde o resultado. Cada bloco diz o que o número significa.

-- 1. Tabelas sem proteção por linha (RLS). Qualquer linha aqui significa que
--    os dados dessa tabela podem ser lidos e alterados por quem tiver a chave
--    pública do projeto (a chave "anon", que vai no navegador).
--    Depois das migrações, esta consulta deve voltar vazia.
select c.relname as tabela_sem_rls
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity
order by 1;

-- 2. Funis em que a etapa marcada como "ganho" ou "perda" tem nome estranho.
--    Uma migração antiga (20260520000003) podia trocar esses papéis. Revise
--    cada linha na tela de configuração do funil.
select p.workspace_id, p.name as funil, s.name as etapa, s.status_kind as papel
from public.pipeline_stages s
join public.pipelines p on p.id = s.pipeline_id
where (s.status_kind = 'won'  and s.name !~* '(ganh|fechad|vend|won)')
   or (s.status_kind = 'lost' and s.name !~* '(perd|lost|descart|cancel)')
   or (s.status_kind = 'open' and s.name ~* '(ganho|perdido)')
order by 1, 2, s.order_index;

-- 3. Funis sem etapa de ganho ou sem etapa de perda (não dá para fechar negócio).
select p.workspace_id, p.name as funil,
       count(*) filter (where s.status_kind = 'won')  as etapas_ganho,
       count(*) filter (where s.status_kind = 'lost') as etapas_perda
from public.pipelines p
left join public.pipeline_stages s on s.pipeline_id = p.id
group by 1, 2
having count(*) filter (where s.status_kind = 'won') <> 1
    or count(*) filter (where s.status_kind = 'lost') <> 1
order by 1, 2;

-- 4. Negócios cujo status não bate com a etapa. A migração 000002 alinha todos
--    pela etapa; este número mostra quantos vão mudar.
select d.status as status_atual, s.status_kind as papel_da_etapa, count(*) as negocios
from public.deals d
join public.pipeline_stages s on s.id = d.stage_id
where d.status is distinct from s.status_kind
group by 1, 2
order by 3 desc;

-- 5. Dados que as novas travas não aceitam. A migração conserta o que consegue
--    e avisa (WARNING) sobre o que sobrar; o ideal é tudo zero.
select 'negócio com funil/etapa de outra empresa' as problema, count(*) as linhas
from public.deals d
join public.pipeline_stages s on s.id = d.stage_id
join public.pipelines p on p.id = s.pipeline_id
where p.workspace_id <> d.workspace_id
union all
select 'negócio com valor negativo', count(*) from public.deals where value < 0
union all
select 'lead com valor estimado negativo', count(*) from public.leads where estimated_value < 0
union all
select 'negócio cujo dono não é mais da empresa', count(*)
from public.deals d
where not exists (
  select 1 from public.workspace_members m
  where m.workspace_id = d.workspace_id and m.user_id = d.owner_id)
union all
select 'lead cujo dono não é mais da empresa', count(*)
from public.leads l
where not exists (
  select 1 from public.workspace_members m
  where m.workspace_id = l.workspace_id and m.user_id = l.owner_id)
union all
select 'empresa (workspace) sem nenhum funil', count(*)
from public.workspaces w
where not exists (select 1 from public.pipelines p where p.workspace_id = w.id)
union all
select 'etiquetas repetidas (mesmo nome)', count(*)
from (
  select 1 from public.tags
  group by workspace_id, lower(btrim(name)) having count(*) > 1
) x;

-- 6. Limites do plano Free já estourados (o banco passa a recusar o 51º lead
--    e a 3ª pessoa; quem já passou continua com o que tem, só não cria mais).
select w.id, w.name, w.plan,
       (select count(*) from public.leads l where l.workspace_id = w.id) as leads,
       (select count(*) from public.workspace_members m where m.workspace_id = w.id) as pessoas
from public.workspaces w
where w.plan = 'free'
  and ((select count(*) from public.leads l where l.workspace_id = w.id) > 50
    or (select count(*) from public.workspace_members m where m.workspace_id = w.id) > 2)
order by leads desc;
