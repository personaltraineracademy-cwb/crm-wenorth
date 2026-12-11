# Workflow: Validação Pós-Edição (Simulação de Hooks)

Este workflow substitui a execução invisível e automática de hooks (como pre-commit ou pós-edição) do Claude Code, trazendo o controle para um checklist manual.

## Objetivo
Garantir que as alterações feitas pela IA não quebraram a aplicação, forçando a verificação de lints, tipos e builds antes de declarar a tarefa como "pronta".

## Quando Usar
**Sempre** que o agente finalizar uma modificação em arquivos do projeto (código fonte, configurações, estilos) e estiver prestes a responder ao usuário que "a tarefa foi concluída".

## Passos do Checklist (Mental ou Explicito)

### 1. Revisão de Conflitos
- [ ] As modificações tocaram em arquivos listados em `06-protected-files.md`? (Se sim, justifique e avise o usuário).
- [ ] Foram deixados artefatos de "merge conflict" ou logs de debug soltos?

### 2. Validação Estática (Recomendação ao Usuário)
*Se seguro, rode (se o usuário permitir) ou peça para o usuário rodar:*
- [ ] Linter: `npm run lint`
- [ ] Tipagem: Testar o TS (se houver script configurado como `typecheck`).
- [ ] Build: `npm run build` (para garantir que a árvore de componentes Server/Client não foi quebrada).

### 3. Checklist Visual e de Segurança
- [ ] Novas rotas estão protegidas adequadamente por Auth?
- [ ] Novos componentes UI respeitam o Design System e são responsivos?

## Resultado
Apresente ao usuário: "As edições foram finalizadas. Recomendo rodar `npm run lint` ou `npm run build` para garantir a integridade da aplicação."
