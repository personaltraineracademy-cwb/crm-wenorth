# Workflow: Supabase Security Audit

Este workflow adapta o comando `/supabase-security-audit` do Claude Code para um procedimento manual e sistemático no Gemini.

## Objetivo
Realizar uma auditoria de segurança completa no Supabase, focando em políticas RLS, permissões e exposição de chaves.

## Quando Usar
- Antes de realizar deploys em produção.
- Após alterações significativas no esquema de banco de dados ou políticas RLS.
- Periodicamente para garantir a integridade dos dados.

## Passos da Auditoria

### 1. Revisão de Políticas RLS
- Liste todas as tabelas: `npx supabase db list` (ou verifique em `supabase/migrations/`).
- Verifique se o RLS está habilitado para cada tabela: `ALTER TABLE public.table_name ENABLE ROW LEVEL SECURITY;`.
- Valide as políticas de SELECT, INSERT, UPDATE e DELETE.
- **Regra**: Todo acesso deve ser vinculado a `auth.uid()` ou ao `workspace_id` do usuário.

### 2. Validação de Chaves e Permissões
- Verifique se chaves `service_role` estão sendo usadas apenas no servidor.
- Garanta que a chave `anon` tenha permissões mínimas.

### 3. Teste de Bypass
- Tente acessar dados de outro workspace simulando um usuário autenticado.
- Verifique se as Server Actions validam o `workspace_id` antes de executar qualquer ação.

## Validação Final
- Documente qualquer vulnerabilidade encontrada.
- Proponha correções imediatas para falhas de RLS.

---
*Nota: Este workflow é manual. Não executa scripts bash automaticamente.*
