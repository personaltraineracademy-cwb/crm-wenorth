# Gemini/Antigravity: PipeFlow CRM

Bem-vindo ao contexto de desenvolvimento do Gemini para o PipeFlow CRM. Este arquivo serve como o ponto de entrada principal para interações com este projeto.

## Referências de Contexto
- @./AGENTS.md: Fonte neutra de padrões, stack e arquitetura.
- @./docs/ai/compatibility-map.md: Mapa de equivalência entre Claude Code e Gemini.

## Regras de Operação
1. **Preservar Claude Code**: Não altere nada na pasta `.claude/` ou no arquivo `CLAUDE.md`. Eles são necessários para a coexistência de ferramentas.
2. **Preservar o Produto**: Não altere código da aplicação, configurações de build ou banco de dados sem uma solicitação explícita do usuário.
3. **Padrões Técnicos**: Siga as regras definidas no `AGENTS.md` e na pasta `.agents/rules/`.
4. **Workflows**: Utilize os workflows em `.agents/workflows/` para tarefas recorrentes (ex: revisões, auditorias).
5. **Roteamento de Agentes**: Consulte a regra `07-agent-routing.md` para saber quando acionar workflows ou skills.
6. **Aprovação Obrigatória**: Siga estritamente a política descrita em `08-approval-required.md` antes de qualquer ação crítica.
7. **Validação Pós-Edição**: Sempre utilize o workflow `post-edit-validation.md` antes de finalizar tarefas de alteração de código.

## Arquivos e Pastas Protegidos
- O manifesto completo e detalhado de arquivos protegidos encontra-se na regra `06-protected-files.md`.
- Arquivos essenciais que NUNCA devem ser editados sem permissão incluem: `.claude/**`, `CLAUDE.md`, `.env*`, `supabase/migrations/` e `package-lock.json`.

## Definição de Pronto (DoD)
Para cada tarefa realizada:
1. Explique as alterações feitas.
2. Garanta que o código segue os padrões do `AGENTS.md`.
3. Verifique se não houve regressão visual ou de segurança (especialmente RLS).
4. Siga as etapas descritas em `.agents/workflows/post-edit-validation.md`.
5. Forneça instruções para validação manual ou execução de testes.

## Limitações de Compatibilidade
- Alguns recursos automáticos do Claude Code (como hooks automáticos) foram convertidos em workflows manuais ou regras textuais.
- Sempre valide se os comandos sugeridos são seguros antes de executá-los.

---
*Este arquivo é o ponto de entrada oficial para Gemini/Antigravity.*
