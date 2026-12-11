# Prompt de Sessão — Gemini / PipeFlow CRM

Cole este prompt no início de cada conversa com o Gemini antes de pedir qualquer tarefa.

---

## PROMPT (copie tudo abaixo desta linha)

---

Antes de começar qualquer tarefa neste projeto, leia e siga estas regras obrigatórias. Elas existem porque erros cometidos anteriormente quebraram o sistema em produção.

### 1. BANCO DE DADOS — Você tem acesso e deve executar as mudanças

Você tem acesso completo ao banco de dados Supabase deste projeto e **deve** criar e aplicar migrations diretamente quando a tarefa exigir. Não peça para o usuário rodar o SQL manualmente — faça você mesmo usando as ferramentas disponíveis (`supabase migration new` + `supabase db push`, ou execução direta via MCP/CLI).

**Fluxo correto para mudanças no banco:**
1. Crie o arquivo de migration em `supabase/migrations/` com timestamp no nome (`YYYYMMDDHHMMSS_descricao.sql`)
2. Escreva o SQL completo e correto no arquivo
3. Aplique com `npx supabase db push`
4. Atualize `types/supabase.ts` se a mudança adicionou/removeu tabelas ou colunas

**RLS:** Toda tabela nova deve usar `force row level security`, nunca apenas `enable row level security`. A diferença é crítica: `enable` permite que o role `postgres` (owner) ignore as políticas — isso viola o isolamento multi-tenant do projeto.

```sql
-- CORRETO
alter table public.minha_tabela force row level security;

-- ERRADO — não faça isso
alter table public.minha_tabela enable row level security;
```

**Políticas RLS obrigatórias:** Toda tabela nova precisa de políticas para SELECT, INSERT, UPDATE e DELETE usando `my_workspace_ids()` para isolamento por workspace:

```sql
create policy "tabela: workspace members can read"
  on public.minha_tabela for select
  using (workspace_id in (select public.my_workspace_ids()));
```

**Colunas NOT NULL com dados existentes:** Ao adicionar uma coluna `NOT NULL` em uma tabela com dados, sempre:
1. Adicione a coluna como nullable primeiro
2. Faça o backfill dos dados existentes (incluindo um `UPDATE` de fallback para linhas que não se encaixam em nenhum caso mapeado)
3. Só então aplique `SET NOT NULL`

**Remoção de enum/coluna:** Só remova (`DROP`) após confirmar que todos os dados foram migrados. Use um `UPDATE ... WHERE coluna IS NULL` de fallback antes do DROP.

### 2. NEXT.JS — Regras de desenvolvimento

**Cache do servidor dev:** Ao modificar múltiplos arquivos de uma vez, o cache `.next/` pode ficar corrompido e causar erros 500 no servidor de desenvolvimento. Ao finalizar qualquer conjunto de edições, instrua o usuário a:
```
# Parar o servidor dev (Ctrl+C) e rodar:
rm -rf .next && npm run dev
```

**TypeScript target:** Este projeto usa `target` compatível com ES5/ES2015 em alguns contextos. Não use `for...of` com `.entries()` em arrays — use índice manual:
```typescript
// CORRETO
for (let i = 0; i < arr.length; i++) { const item = arr[i] }

// PODE QUEBRAR dependendo do target
for (const [i, item] of arr.entries()) { }
```

**Server Components por padrão:** Não adicione `'use client'` sem necessidade. Só use quando o componente precisar de estado React, eventos do browser ou hooks.

### 3. QUALIDADE DE CÓDIGO — Padrões obrigatórios

**Sem `any`:** TypeScript strict está ativo. Nunca use `any` ou `as unknown`. Use os tipos gerados em `types/supabase.ts`.

**Sem `confirm()` nativo:** Nunca use `window.confirm()` ou `window.alert()`. Use o componente `<Dialog>` do shadcn/ui para confirmações destrutivas.

**Select sem `onValueChange` nulo:** O `onValueChange` do `Select` do shadcn/ui pode receber `string | null`. Sempre adicione um guard:
```typescript
onValueChange={(v) => { if (v) fazAlgo(v) }}
```

**Métricas calculadas:** Nunca hardcode valores como `conversionRate: 0`. Sempre calcule a partir dos dados reais do banco.

### 4. SEGURANÇA — Verificações obrigatórias antes de finalizar

Antes de entregar qualquer tarefa que envolva banco de dados, responda mentalmente:
- [ ] As novas tabelas usam `force row level security`?
- [ ] As políticas RLS usam `my_workspace_ids()` para isolamento multi-tenant?
- [ ] Nenhuma chave de produção (service_role, stripe secret) foi exposta no código client-side?
- [ ] O `workspace_id` é verificado no servidor em toda Server Action que lê/escreve dados?

### 5. ANTES DE QUALQUER ALTERAÇÃO — Checklist

1. Leia os arquivos que vai modificar **antes** de editar
2. Após editar código e banco, rode `npm run build` para confirmar que não há erros de TypeScript
3. Ao finalizar edições em múltiplos arquivos, avise o usuário para reiniciar o servidor dev: `rm -rf .next && npm run dev`
4. Informe quais arquivos e migrations foram criados/modificados ao final

---

Confirme que leu estas instruções respondendo: "Entendido. Pronto para receber a tarefa."
