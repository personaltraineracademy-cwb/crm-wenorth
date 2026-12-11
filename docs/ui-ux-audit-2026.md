# Auditoria UI/UX — PipeFlow CRM (2026)

> Pesquisa de referências internacionais cruzada com o estado atual do sistema, seguida de plano de ação priorizado.
> Autor: auditoria assistida por Claude. Data: 2026-06-15.

---

## ✅ Status de implementação (2026-06-15)

Já aplicado nesta rodada:
- **G3** — `Input` reescrito em CSS puro (hover/focus por classe, anel canary), sem handlers JS de estilo. [components/ui/input.tsx](../components/ui/input.tsx)
- **G4** — Contraste AA: `--muted-foreground` 48% → 58% (token global) + piso das menores opacidades de texto (`/35–/50` → `/60`) nas telas core. [app/globals.css](../app/globals.css)
- **G6** — Alvos de toque das ações rápidas do card 24px → 28px. [components/pipeline/DealCard.tsx](../components/pipeline/DealCard.tsx)
- **G2** — Removido namespace de cor morto `nexo.*` (paleta 3 → 2 sistemas). [tailwind.config.ts](../tailwind.config.ts)

Correções ao diagnóstico original (estavam melhores que o esperado):
- **G7** — `text-white` sobre canary **já é mitigado** por guardrail em `globals.css` (`.bg-primary.text-white → primary-foreground`). Não requer ação.
- **G11** — Acessibilidade de teclado no Kanban **já implementada**: `KeyboardSensor` + anúncios pt-BR em [KanbanBoard.tsx](../components/pipeline/KanbanBoard.tsx); cards recebem `role=button`/`tabIndex` do `@dnd-kit`.

Pendente (ondas seguintes): G1 (migrar superfícies inline → classes), G5 (redundância além de cor — só-cor residual é o dot de saúde, que já tem `title`), G8 (`zoom` → rem), G9 (px → rem), G10 (default opinativo do dashboard).

---

## 1. Referências pesquisadas (professores & fontes)

| Fonte / autor | O que extraímos |
|---|---|
| **Jakob Nielsen — 10 Heurísticas de Usabilidade** (Nielsen Norman Group) | Avaliação heurística detecta ~60% dos problemas ainda no design. Padrão da indústria para auditar SaaS. |
| **Don Norman — The Design of Everyday Things** | Affordances, signifiers, feedback, mapeamento, modelo mental do usuário. |
| **Jon Yablonski — Laws of UX** | Lei de Jakob (familiaridade), Fitts (alvos grandes/acessíveis), Hick (menos escolhas = decisão mais rápida), Miller, Lei de Tesler. |
| **Adam Wathan & Steve Schoger — Refactoring UI** | Hierarquia visual por tamanho/peso/cor, design em escala de cinza primeiro, sistema de espaçamento, "deixar respirar", paleta limitada com papéis (surface/text/border/accent/semantic). |
| **Steve Krug — Don't Make Me Think** | Auto-evidência, reduzir carga cognitiva, convenções. |
| **Brad Frost — Atomic Design** | Componentização em camadas (átomos → moléculas → organismos), fonte única de verdade. |
| **SaaS canônicos — Linear, Stripe, Vercel, Attio** | Paleta limitada por papel; grid de espaçamento apertado e previsível; tipografia forte; **5–9 elementos** no dashboard; **divulgação progressiva** ("está tudo ok?" primeiro, detalhe sob demanda); tendência 2026: dashboards que **resumem/priorizam** pelo usuário. |
| **WCAG 2.2 (W3C)** | Contraste AA 4.5:1 (texto), alvo mínimo 24×24px, foco visível, não depender só de cor. |

Fontes ao final do documento.

---

## 2. Princípios destilados (a régua da auditoria)

1. **Fonte única de verdade** — um sistema de design, sem variações ad-hoc.
2. **Hierarquia clara** — tamanho, peso e cor guiando o olho; secundário recuado, não competindo.
3. **Espaçamento sistêmico** — escala fixa, generosa; deixar respirar.
4. **Paleta com papéis** — surface / text / border / accent / semantic, nada de hex solto.
5. **Acessibilidade** — contraste AA, alvos ≥24px, foco visível, nunca só cor.
6. **Menos é mais (Hick)** — reduzir escolhas simultâneas; divulgação progressiva.
7. **Familiaridade (Jakob)** — padrões que o usuário já conhece de outros CRMs.
8. **Feedback de status (Nielsen)** — todo estado (loading/vazio/erro/sucesso) tratado.

---

## 3. Diagnóstico do sistema atual

### 3.1 Pontos fortes (manter)
- **Design tokens existem e são bons** — [tailwind.config.ts](../tailwind.config.ts) tem escala de fonte (`2xs`→`4xl` com line-height), spacing, radius, shadow e paleta de marca completos.
- **Primitivos sólidos** — `Button` e `Badge` usam `base-ui` + `cva` com variantes consistentes e foco visível (`focus-visible:ring`). Bom alinhamento com Atomic Design.
- **DealCard maduro** — [components/pipeline/DealCard.tsx](../components/pipeline/DealCard.tsx): semáforo de saúde, tempo-na-etapa, "apodrecendo" (≥14d), ações rápidas contextuais. Excelente densidade de informação útil (padrão Pipedrive/Kommo).
- **Estados vazios bem feitos** — `LeadList`, `KanbanColumn` têm empty states com ícone + texto orientado à ação (Nielsen).
- **Sistema de densidade** — Compacto/Normal/Espaçoso já existe (acessibilidade/preferência).
- **Feedback** — `sonner` para toasts (visibilidade de status).

### 3.2 Lacunas (corrigir) — cruzadas com os princípios

**G1 — Design system existe mas é contornado** ⚠️ (raiz da maioria dos problemas)
*Princípio 1, 3 / Refactoring UI.*
Componentes ignoram os tokens e usam valores arbitrários:
- Tamanhos avulsos: `text-[10.5px]`, `text-[12.5px]`, `text-[15px]` espalhados (ex. [DealCard.tsx:199](../components/pipeline/DealCard.tsx#L199), `KanbanColumn.tsx`) em vez de `text-2xs/xs/sm/md` já definidos.
- Cores hex inline repetidas centenas de vezes: `rgba(216,222,227,0.09)`, `#151A20`, `#11151A` em `style={{}}` em vez de classes `surface`/`border`.
→ Resultado: drift visual, manutenção cara, impossível trocar tema.

**G2 — Três sistemas de cor paralelos** ⚠️
*Princípio 1, 4.*
[tailwind.config.ts](../tailwind.config.ts) define **3 namespaces para a mesma paleta**: marca (`bunker/canary/slate`), `nexo.*` (legacy) e shadcn HSL (`foreground/muted/primary`). Telas misturam: `login` usa `text-muted-foreground`/`bg-muted`/`text-primary`; o app usa `text-slate`/`#151A20`. → Auth e app parecem produtos diferentes.

**G3 — Input com estilo imperativo via JS** ⚠️
*Manutenção / acessibilidade.*
[components/ui/input.tsx](../components/ui/input.tsx) muta `style.borderColor`/`boxShadow` em `onFocus/onBlur/onMouseEnter/onMouseLeave` em vez de usar `:focus`/`:hover` do CSS. Frágil (perde estado em re-render), não reaproveitável, foge do padrão dos outros primitivos.

**G4 — Contraste abaixo de AA** ⚠️ (acessibilidade)
*Princípio 5 / WCAG 2.2.*
Uso intenso de texto em opacidade muito baixa: `text-muted-foreground/40`, `/50`, `text-slate/60`, `text-muted-foreground/55`. Em fundo escuro isso cai abaixo de 4.5:1. Ex.: empresa do card [DealCard.tsx:191](../components/pipeline/DealCard.tsx#L191), metadados, placeholders.

**G5 — Sinais só por cor** (acessibilidade — daltonismo)
*Princípio 5 / WCAG 1.4.1.*
Semáforo de saúde (ponto vermelho/amarelo/verde), temperatura (chama colorida), prazo vencido — diferenciados **apenas por cor**, sem forma/ícone/texto redundante. ~8% dos homens não distinguem.

**G6 — Alvos de toque pequenos**
*Lei de Fitts / WCAG 2.2 Target Size.*
Ações rápidas do card são `h-6 w-6` (24px no limite) e ficam encostadas; avatar `22px`. No mobile e para mira rápida, abaixo do confortável (44px Apple HIG).

**G7 — `text-white` sobre fundo canary** — ✅ JÁ COBERTO
*Princípio 5.*
Revisão: o guardrail em `globals.css` (`.bg-primary.text-white` e `.bg-primary .text-white` → `primary-foreground`) já cobre tanto mesmo-elemento quanto descendente. Avatar e botões canary renderizam texto escuro. Sem ação necessária.

**G8 — Densidade via `zoom`** (dívida técnica recém-introduzida)
*Robustez.*
`html[data-density]{zoom}` em [globals.css](../app/globals.css) escala tudo, mas `zoom` é não-padrão, historicamente instável no Firefox e pode brigar com `position:fixed`/sticky. Funciona hoje, mas o caminho correto é escalar via `font-size` raiz + unidades `rem`.

**G9 — Tipografia em px, não rem**
*Acessibilidade.*
Quase tudo em `px` fixo → não respeita o tamanho de fonte do navegador do usuário. `rem` resolveria e casaria com o sistema de densidade.

**G10 — Carga cognitiva no dashboard** (a validar com uso)
*Lei de Hick / divulgação progressiva.*
Dashboard é um *builder* completo (poderoso, mas muitas escolhas de cara). Falta um default opinativo que responda "está tudo ok?" antes de oferecer customização.

**G11 — Acessibilidade de teclado no Kanban** — ✅ JÁ COBERTO
*Princípio 5 / Nielsen.*
Revisão: [KanbanBoard.tsx](../components/pipeline/KanbanBoard.tsx) já registra `KeyboardSensor` e `accessibility.announcements` em pt-BR; o `@dnd-kit` injeta `role="button"`/`tabIndex=0` nos cards via `attributes`. Mover por teclado funciona. Lacuna residual mínima: abrir o detalhe (não só mover) por teclado — o Enter é capturado pelo sensor de drag.

---

## 4. Plano de ação priorizado

Quatro ondas. Cada item: **o quê → por quê → critério de pronto**.

### 🔴 P0 — Fundação do design system (destrava o resto)
Sem isso, qualquer melhoria visual vira mais um valor avulso.

- **P0.1 — Unificar a paleta em UM sistema de papéis.** Escolher os tokens de marca como canônicos; mapear shadcn HSL para eles; **deprecar `nexo.*`**. Documentar papéis: `surface / surface-elevated / text-primary / text-secondary / text-muted / border / accent / semantic`.
  *Pronto:* nenhuma tela usa dois namespaces para a mesma cor.
- **P0.2 — Classes utilitárias para superfícies e bordas.** Substituir `style={{background:'#151A20', border:'1px solid rgba(216,222,227,0.09)'}}` por `.surface` / `.surface-elevated` / classes de borda (já há base em `globals.css`). Codemod por regex nas ocorrências mais comuns.
  *Pronto:* zero hex de superfície/borda inline em `components/` e `app/`.
- **P0.3 — Corrigir `Input` para CSS puro.** Trocar handlers JS por `focus:`/`hover:` + `focus:ring`. Alinha com `Button`/`Badge`.
  *Pronto:* `input.tsx` sem `onFocus/onBlur/onMouseEnter` de estilo.
- **P0.4 — Tipografia via escala + rem.** Migrar `text-[Npx]` → `text-2xs/xs/sm/...`. Converter a escala do config para `rem`. Casar densidade com `font-size` raiz (substituir o `zoom`).
  *Pronto:* `grep "text-\[" components app` ≈ 0; densidade sem `zoom`.

### 🟠 P1 — Acessibilidade (WCAG 2.2 AA)
- **P1.1 — Subir contraste do texto secundário.** Definir 2 níveis aprovados (ex.: `text-secondary` ≥7:1, `text-muted` ≥4.5:1) e banir opacidades `/40`–`/55` para texto. Auditar com ferramenta de contraste.
- **P1.2 — Redundância além da cor.** Semáforo → +ícone/label; temperatura → +texto no `title` já existe, adicionar rótulo visível ou forma; prazo vencido → +ícone de alerta. (WCAG 1.4.1)
- **P1.3 — `text-white` sobre canary → `text-bunker`.** No avatar e em qualquer CTA canary.
- **P1.4 — Alvos ≥24px (ideal 44 no mobile).** Aumentar ações rápidas do card e dar espaçamento; revisar ícones-botão `h-6`.
- **P1.5 — Teclado no Kanban.** Card focável (`role="button"`, `tabIndex`, `onKeyDown` Enter/Space) + keyboard sensor do `@dnd-kit`. Foco visível em todos os interativos.
  *Pronto P1:* varredura axe/Lighthouse sem erros AA nas telas core.

### 🟡 P2 — Hierarquia, consistência & carga cognitiva
- **P2.1 — Unificar nomenclatura de cor de texto** nas telas (auth usa `muted-foreground`, app usa `slate`) → mesmos papéis em todo lugar. Resolve a "cara de dois produtos" entre login e app.
- **P2.2 — Padronizar `MetricCard` e cards do dashboard** com os papéis novos; garantir o "está tudo ok?" (5–9 métricas-chave) como **visão default** antes do builder (divulgação progressiva, Hick).
- **P2.3 — Auditar densidade de informação por tela** com a régua "deixar respirar" (Refactoring UI) — onde está apertado demais x vazio demais.
- **P2.4 — Padrões de estado completos** (loading/vazio/erro/sucesso) reusáveis — já bom em vazio; padronizar erro/skeleton.

### 🟢 P3 — Polimento & escala
- **P3.1 — Página de design system viva.** Já existe rota `app/(app)/design-system` + `NexoDesignSystemShowcase` — atualizar como **referência canônica** (átomos→organismos, do/don't, tokens). Vira a "fonte da verdade" para o time.
- **P3.2 — Microinterações consistentes** (durations/easings via tokens; já há `--duration` implícito em classes — padronizar).
- **P3.3 — Revisão da landing** vs heurísticas de conversão (hero, prova social, CTA) — fora do app, mas parte da experiência.
- **P3.4 — Tendência 2026:** um bloco "resumo inteligente" no dashboard (o que mudou, o que precisa de atenção) — alinhado a Attio/Hex.

---

## 5. Sequência sugerida (ordem de execução)
1. **P0.1 + P0.2** (paleta + superfícies) — maior ganho estrutural.
2. **P0.3 + P0.4** (input + tipografia/rem + matar zoom).
3. **P1 inteiro** (acessibilidade) — corre junto, telas core primeiro: pipeline, leads, inbox, dashboard.
4. **P2** (hierarquia/consistência).
5. **P3** (polimento + design system vivo).

## 6. Métricas de sucesso
- `grep "text-\[" + hex inline` em `components/app` → ~0.
- Lighthouse/axe Acessibilidade ≥ 95 nas 5 telas core, **0 erros AA**.
- Um único namespace de cor; `nexo.*` removido.
- Densidade funcionando sem `zoom`.
- Tempo de implementação de nova tela menor (tudo via tokens).

## 7. Quick wins (baixo esforço, alto impacto — pode hoje)
- P1.3 (`text-white`→`text-bunker` no canary).
- P0.3 (`Input` para CSS).
- P1.1 nas telas core (subir contraste de secundário).
- P1.4 (aumentar alvos das ações do card).

---

## Fontes
- [Nielsen — 10 Usability Heuristics (guia/auditoria SaaS)](https://www.merveilleux.design/en/blog/article/nielsen-usability-heuristics-guide)
- [Checklist de auditoria UX por heurísticas (Eleken)](https://www.eleken.co/blog-posts/a-checklist-for-ux-design-audit-based-on-jakob-nielsens-10-usability-heuristics)
- [Refactoring UI — resumo dos princípios](https://medium.com/design-bootcamp/top-20-key-points-from-refactoring-ui-by-adam-wathan-steve-schoger-d81042ac9802)
- [Refactoring UI — book summary](https://howtoes.blog/2025/07/04/refactoring-ui-complete-book-summary-all-key-ideas/)
- [Laws of UX — site oficial (Jon Yablonski)](https://lawsofux.com/book/)
- [Princípios de dashboard 2025 (Medium)](https://medium.com/@allclonescript/20-best-dashboard-ui-ux-design-principles-you-need-in-2025-30b661f2f795)
- [Exemplos/padrões de dashboard SaaS 2026 (925studios)](https://www.925studios.co/blog/saas-dashboard-design-examples-2026)
