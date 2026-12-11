# Roteamento de Agentes e Especialidades

O Gemini/Antigravity não possui orquestração nativa para invocar sub-agentes automáticos de forma isolada. Para manter o foco, utilize o seguinte mapa mental antes de iniciar tarefas complexas.

## 1. Regras (Rules) - `.agents/rules/`
Leia **sempre** as regras ao iniciar a sessão ou ao mudar de contexto. Elas são a base técnica e ética do projeto.

## 2. Workflows (Procedimentos) - `.agents/workflows/`
Siga estes passos enumerados quando o usuário pedir:
- `code-review.md`: Para revisar PRs, alterações extensas ou refatorações.
- `supabase-security-audit.md`: Quando o usuário pedir análise de segurança no banco, ou antes de deploys críticos.
- `post-edit-validation.md`: **Sempre** após concluir modificações de código (para simular verificação de hooks).

## 3. Skills (Especialidades textuais) - `.agents/skills/`
Consulte estas diretrizes quando a tarefa exigir conhecimento específico de domínio:
- `frontend-design`: Ao criar ou alterar UI, componentes shadcn, ou páginas responsivas.
- `stripe-integration`: Ao lidar com webhooks, planos de assinatura ou checkout.
- `supabase-postgres`: Ao criar tabelas, ajustar RLS, ou otimizar consultas.
