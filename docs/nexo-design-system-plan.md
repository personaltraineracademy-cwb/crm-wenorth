# Nexo Design System para o PipeFlow CRM

Este plano usa o PDF de referência apenas como estrutura de documentação e organização. Cores, tipografia, sensação visual e iconografia seguem a identidade Nexo.

## Sequência de aplicação

1. **Fundação e showcase**
   - Tokens, paleta, tipografia, grid, spacing e componentes base em uma rota interna.
   - Objetivo: criar a fonte da verdade antes de redesenhar telas isoladas.

2. **Leads e Empresas**
   - Aplicar tabela, filtros, segmented control, bulk actions, empty states e modais.
   - Objetivo: tela densa, operacional e consistente.

3. **Pipeline Kanban**
   - Aplicar colunas, cards, estados de drag, contadores, valores e detalhe rápido.
   - Objetivo: preservar usabilidade comercial e deixar os deals mais legíveis.

4. **Detalhes de lead/negócio**
   - Aplicar header, tabs, cards de dados, timeline e formulários.
   - Objetivo: conectar contato, empresa, negócio e histórico sem excesso visual.

5. **Modais, formulários e estados**
   - Padronizar dialogs, sheets, loaders, skeletons, toasts e validações.
   - Objetivo: reduzir inconsistência e bugs visuais em fluxos críticos.

6. **Revisão final**
   - Rodar build, revisar principais rotas e remover classes antigas conflitantes.

## Regras estruturais herdadas do PDF de referência

- Componentes precisam ser vistos em matriz, com tamanhos, estados e variações.
- Tabelas têm sistema próprio: header, rows, filtros, componentes de coluna e ações.
- Navegação é documentada como sistema: sidebar, topbar, tabs, paginação e breadcrumbs.
- Grid e spacing precisam aparecer visualmente, não apenas como tokens no código.
- UI kits em contexto fecham a entrega: componentes isolados mais aplicação real.

## Regras Nexo que prevalecem

- Dark mode absoluto.
- `#0B0D11` como fundo principal.
- `#222A31` para superfícies.
- `#D9FF6A` como acento controlado.
- Sem roxo/azul como cor de marca.
- Sem sombras pesadas; usar bordas e luminosidade.
