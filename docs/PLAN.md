# PipeFlow CRM — Plano de Execução

> Estratégia: **interface primeiro, backend depois.** Cada milestone de UI usa dados mock/estáticos e é 100% navegável antes de qualquer integração real. O backend é conectado em milestones dedicados, fase por fase.

---

## Visão Geral dos Milestones

| # | Milestone | Branch | Fase |
|---|---|---|---|
| M0 | Setup & Fundação | `setup/foundation` | Setup |
| M1 | Design System & App Shell | `feat/design-system` | UI |
| M2 | Auth — Páginas e Fluxo | `feat/auth-ui` | UI |
| M3 | Leads — Interface Completa | `feat/leads-ui` | UI |
| M4 | Pipeline Kanban — Interface | `feat/pipeline-ui` | UI |
| M5 | Dashboard — Interface | `feat/dashboard-ui` | UI |
| M6 | Landing Page | `feat/landing-page` | UI |
| M7 | Supabase — Auth & Schema Base | `feat/supabase-auth` | Backend |
| M8 | Leads — Backend & Integração | `feat/leads-backend` | Backend |
| M9 | Pipeline — Backend & Persistência | `feat/pipeline-backend` | Backend |
| M10 | Dashboard — Backend & Métricas Reais | `feat/dashboard-backend` | Backend |
| M11 | Multi-empresa & Colaboração | `feat/multi-workspace` | Backend |
| M12 | Monetização Stripe | `feat/stripe-billing` | Backend |
| M13 | Polimento, QA & Deploy | `feat/deploy` | Deploy |
| M14 | Pipeline Avançado — Playbook Engine | `feat/gemini-integration` | Feature |
| M15 | Canal de Mensagens Omnicanal | `feat/messaging-inbox` | Feature |

---

## M0 — Setup & Fundação

**Branch:** `setup/foundation`
**Objetivo:** Projeto Next.js configurado, estrutura de pastas no lugar, dependências instaladas, pronto para desenvolvimento.

### Entregas

- [x] Inicializar Next.js 14 com App Router e TypeScript strict (`npx create-next-app@latest`)
- [x] Configurar Tailwind CSS v3 com tema customizado (paleta azul/índigo)
- [x] Instalar e configurar shadcn/ui (`npx shadcn@latest init`)
- [x] Adicionar componentes base do shadcn/ui: Button, Card, Badge, Avatar, Input, Select, Dialog, DropdownMenu, Separator, Skeleton, Sonner
- [x] Configurar alias `@/` no `tsconfig.json` apontando para a raiz
- [x] Criar estrutura de pastas completa conforme CLAUDE.md
- [x] Configurar ESLint + Prettier
- [x] Configurar fontes: Inter via `next/font`
- [x] Criar `.env.local.example` com todas as variáveis necessárias
- [x] Instalar dependências: `@dnd-kit/core @dnd-kit/sortable`, `recharts`, `zod`, `react-hook-form`, `@hookform/resolvers`, `date-fns`, `sonner`
- [x] Commit inicial documentando estrutura

**Commit final:** `feat: project setup — Next.js 14, Tailwind, shadcn/ui, folder structure`

---

## M1 — Design System & App Shell

**Branch:** `feat/design-system`
**Objetivo:** Layout completo da área autenticada navegável com dados mock. Qualquer página dentro do app já tem a estrutura visual correta.

### Entregas

- [x] `components/layout/Sidebar.tsx` — navegação lateral fixa com links: Dashboard, Leads, Pipeline, Settings
- [x] `components/layout/Header.tsx` — barra superior com breadcrumb, avatar do usuário e menu dropdown
- [x] `components/layout/WorkspaceSwitcher.tsx` — dropdown estático com workspaces mock para alternar
- [x] `components/layout/AppShell.tsx` — wrapper que compõe Sidebar + Header + área de conteúdo
- [x] `app/(app)/layout.tsx` — aplica AppShell em todas as rotas autenticadas
- [x] Páginas placeholder com título e empty state para: `/dashboard`, `/leads`, `/pipeline`, `/settings/workspace`, `/settings/billing`
- [x] `components/ui/empty-state.tsx` — componente reutilizável de tela vazia
- [x] Verificar responsividade básica (sidebar colapsável em telas pequenas)
- [x] Tokens de cor e CSS variables do tema no `globals.css`

**Commit final:** `feat: app shell — sidebar, header, workspace switcher, layout base`

---

## M2 — Auth: Páginas e Fluxo de Onboarding

**Branch:** `feat/auth-ui`
**Objetivo:** Fluxo completo de autenticação visível e navegável: login → registro → criar workspace → entrar no app. Sem integração real, apenas UI e rotas.

### Entregas

- [x] `app/(auth)/layout.tsx` — layout centralizado para páginas de auth (logo + card central)
- [x] `app/(auth)/login/page.tsx` — formulário: e-mail, senha, link para registro e recuperação
- [x] `app/(auth)/register/page.tsx` — formulário: nome, e-mail, senha, confirmar senha
- [x] `app/(auth)/forgot-password/page.tsx` — formulário de e-mail para reset
- [x] `app/(auth)/onboarding/page.tsx` — passo único: "Crie seu workspace" (nome da empresa)
- [x] Validação visual dos formulários com `react-hook-form` + `zod` (sem submissão real)
- [x] Navegação entre as páginas de auth funcionando
- [x] Redirecionamento mock: após "login" vai para `/dashboard`

**Commit final:** `feat: auth UI — login, register, forgot password, onboarding flow`

---

## M3 — Leads: Interface Completa

**Branch:** `feat/leads-ui`
**Objetivo:** Módulo de leads 100% funcional visualmente com dados mock. O usuário consegue explorar toda a experiência de gestão de contatos.

### Entregas

- [x] `lib/mock/leads.ts` — array de 15 leads mock com todos os campos (incluindo `estimatedValue` e `notes`)
- [x] `app/(app)/leads/page.tsx` — listagem de leads com busca e filtros visuais
- [x] `components/leads/LeadList.tsx` — tabela com empty state
- [x] `components/leads/LeadCard.tsx` — linha com nome, empresa, status badge, responsável, telefone e data
- [x] `components/leads/LeadFilters.tsx` — filtros por status e responsável + busca por nome/empresa
- [x] `components/leads/LeadForm.tsx` — Dialog com formulário completo: nome, e-mail, telefone, empresa, cargo, status, responsável, valor estimado (R$), notas
- [x] Botão "Novo Lead" abre `LeadForm` em modo criação
- [x] `app/(app)/leads/[leadId]/page.tsx` — página de detalhe do lead (grid 2 colunas)
- [x] `components/leads/LeadProfile.tsx` — painel lateral com avatar, nome, empresa, cargo e dados de contato
- [x] `components/leads/ActivityTimeline.tsx` — timeline com atividades mock (ligação, e-mail, reunião, nota) — título bold + descrição
- [x] `components/leads/ActivityForm.tsx` — formulário inline com seletor de tipo em pills, título e descrição
- [x] Navegação: clicar no LeadCard vai para a página de detalhe
- [x] Toggle dark/light mode no Header
- [x] Dark mode com tema neutro (preto/cinza puro, sem azul ou roxo nos fundos)
- [x] Status badges em pill (rounded-full) com cores semânticas

**Commit final:** `feat: leads UI — list, filters, lead detail, activity timeline (mock data)` + polish commits

---

## M4 — Pipeline Kanban: Interface

**Branch:** `feat/pipeline-kanban-ui`
**Objetivo:** Pipeline Kanban com drag-and-drop totalmente funcional no frontend usando estado local. Visual idêntico ao produto final.

### Entregas

- [x] `lib/mock/deals.ts` — array de negócios mock distribuídos nas 6 etapas
- [x] `app/(app)/pipeline/page.tsx` — página do Kanban
- [x] `components/pipeline/KanbanBoard.tsx` — container com DndContext do @dnd-kit, gerencia estado local
- [x] `components/pipeline/KanbanColumn.tsx` — coluna com título, contador de cards e valor total da coluna
- [x] `components/pipeline/DealCard.tsx` — card com título, valor (R$), lead vinculado, responsável, prazo e badge de etapa
- [x] Drag-and-drop entre colunas funcionando com reordenação visual imediata (estado local)
- [x] `components/pipeline/DealForm.tsx` — Dialog para criar/editar negócio: título, valor, lead, responsável, prazo
- [x] Botão "Novo Negócio" por coluna abre DealForm pré-preenchendo a etapa
- [x] Scroll horizontal quando colunas excedem a largura da tela
- [x] Indicador visual da coluna de destino durante o drag

**Commit final:** `feat: Pipeline Kanban UI (M2.4) — board completo com drag-and-drop`

---

## M5 — Dashboard: Interface

**Branch:** `feat/dashboard-ui`
**Objetivo:** Dashboard com métricas, gráfico de funil e lista de negócios com prazo próximo usando dados mock visualmente representativos.

### Entregas

- [x] `app/(app)/dashboard/page.tsx` — página principal do dashboard
- [x] `components/dashboard/MetricCard.tsx` — card reutilizável com ícone, título, valor e variação percentual
- [x] 4 MetricCards mock: Total de Leads, Negócios Abertos, Valor do Pipeline, Taxa de Conversão
- [x] `components/dashboard/FunnelChart.tsx` — gráfico de funil (Recharts BarChart horizontal) com dados mock por etapa
- [x] `components/dashboard/DealsList.tsx` — tabela de negócios com prazo próximo: título, lead, valor, prazo e etapa
- [x] Layout em grid responsivo: cards no topo, gráfico e lista lado a lado

**Commit final:** `feat: dashboard UI — metric cards, funnel chart, upcoming deals (mock data)`

---

## M6 — Landing Page

**Branch:** `feat/landing-page`
**Objetivo:** Página pública de apresentação do PipeFlow CRM, otimizada para conversão, sem autenticação necessária.

### Entregas

- [x] `app/(landing)/page.tsx` — página raiz pública
- [x] `app/(landing)/layout.tsx` — layout sem sidebar (apenas navbar e footer)
- [x] `components/landing/Navbar.tsx` — logo, links de navegação, botões Login e Comece Grátis
- [x] `components/landing/HeroSection.tsx` — headline, subheadline, CTA primário e screenshot/mockup do app
- [x] `components/landing/FeaturesSection.tsx` — grid com 6 funcionalidades-chave e ícones
- [x] `components/landing/PricingSection.tsx` — cards Free vs Pro com lista de benefícios e CTAs
- [x] `components/landing/CtaSection.tsx` — banner de conversão final com botão de registro
- [x] `components/landing/Footer.tsx` — links e copyright
- [x] SEO: `metadata` com título, descrição e og:image no `layout.tsx`
- [x] Navegação: botões da landing apontam para `/login` e `/register`

**Commit final:** `feat: landing page — hero, features, pricing, CTA`

---

## M7 — Supabase: Auth & Schema Base

**Branch:** `feat/supabase-auth`
**Objetivo:** Autenticação real funcionando. Usuário consegue criar conta, fazer login e criar um workspace — tudo persistido no Supabase.

### Entregas

- [x] Criar projeto no Supabase e configurar variáveis de ambiente
- [x] `lib/supabase/client.ts` — Supabase client para componentes Client
- [x] `lib/supabase/server.ts` — Supabase client para Server Components e Server Actions
- [x] `lib/supabase/middleware.ts` — helper para refresh de sessão no middleware
- [x] `middleware.ts` na raiz — proteger rotas `(app)` e redirecionar para `/login` se não autenticado
- [x] Migration: tabela `profiles` (id, full_name, avatar_url) com trigger `on_auth_user_created`
- [x] Migration: tabela `workspaces` (id, name, slug, plan, owner_id, stripe_customer_id)
- [x] Migration: tabela `workspace_members` (workspace_id, user_id, role: admin|member)
- [x] Migration: tabelas `leads`, `deals`, `activities`, `workspace_invites` com índices
- [x] RLS em todas as tabelas: 27 policies — cada workspace isolado via `my_workspace_ids()`
- [x] Gerar `types/supabase.ts` via Supabase CLI (Row/Insert/Update + aliases de conveniência)
- [x] Server Actions: `signIn`, `signUp`, `signOut`, `resetPassword`
- [x] Server Action: `createWorkspace` — chamada no onboarding pós-registro
- [x] Redirecionar para `/onboarding` após registro se não tiver workspace
- [x] WorkspaceSwitcher wired: busca workspaces reais do usuário logado

**Commit final:** `feat: supabase auth — signin, signup, workspace creation, RLS policies`

---

## M8 — Leads: Backend & Integração

**Branch:** `feat/leads-data`
**Objetivo:** Módulo de leads integrado ao Supabase. CRUD real, filtros com queries, timeline de atividades persistida.

### Entregas

- [x] Migration: tabela `leads` (id, workspace_id, owner_id, name, email, phone, company, position, status, created_at)
- [x] Migration: tabela `activities` (id, lead_id, workspace_id, author_id, type, description, occurred_at)
- [x] RLS em `leads`: acesso apenas dentro do workspace ativo
- [x] RLS em `activities`: acesso apenas dentro do workspace ativo
- [x] Server Action: `createLead`, `updateLead`, `deleteLead`
- [x] Server Action: `createActivity`
- [x] `app/(app)/leads/page.tsx` — substituir mock por query Supabase com filtros server-side
- [x] `app/(app)/leads/[leadId]/page.tsx` — buscar lead e activities reais do banco
- [x] Ao criar lead, cria automaticamente um deal vinculado na etapa `new_lead`

**Commit final:** `feat: leads, pipeline e dashboard com dados reais do Supabase (M8–M10)`

---

## M9 — Pipeline: Backend & Persistência

**Branch:** `feat/leads-data`
**Objetivo:** Negócios persistidos no banco, drag-and-drop salva a etapa em tempo real.

### Entregas

- [x] Migration: tabela `deals` (id, workspace_id, lead_id, owner_id, title, value, stage, due_date, created_at)
- [x] RLS em `deals`: acesso apenas dentro do workspace ativo
- [x] Server Action: `createDeal`, `updateDeal`, `deleteDeal`
- [x] Server Action: `moveDeal(dealId, newStage)` — chamada no drop do Kanban
- [x] `app/(app)/pipeline/page.tsx` — buscar deals reais agrupados por etapa
- [x] KanbanBoard: chamar `moveDeal` ao soltar o card na nova coluna (optimistic update + rollback)
- [x] `router.refresh()` após criar/editar/excluir deal para sincronizar estado do board

**Commit final:** `feat: leads, pipeline e dashboard com dados reais do Supabase (M8–M10)`

---

## M10 — Dashboard: Backend & Métricas Reais

**Branch:** `feat/leads-data`
**Objetivo:** Dashboard exibindo dados reais do workspace. Métricas calculadas no servidor.

### Entregas

- [x] `lib/actions/dashboard.ts` — queries: contagem de leads, deals abertos, soma do pipeline, taxa de conversão
- [x] Query: deals com prazo nos próximos 14 dias
- [x] `app/(app)/dashboard/page.tsx` — Server Component que busca todos os dados em paralelo
- [x] MetricCards exibindo valores reais
- [x] Funil de vendas exibindo contagem real por etapa
- [x] Lista de negócios reais com prazo próximo

**Commit final:** `feat: leads, pipeline e dashboard com dados reais do Supabase (M8–M10)`

---

## M11 — Multi-empresa & Colaboração

**Branch:** `feat/collaboration` → merged PR #11
**Objetivo:** Sistema de convites por e-mail funcionando, papéis Admin/Membro aplicados, alternância de workspace operacional.

### Entregas

- [x] Migration: tabela `workspace_invites` (id, workspace_id, email, role, token, accepted_at, expires_at)
- [x] RLS em `workspace_invites`: apenas admins do workspace podem criar convites
- [x] Configurar Resend: domínio `aresperformance.com.br` verificado, API key nas variáveis de ambiente
- [x] `lib/resend/invite.ts` — função `sendInviteEmail` com template HTML completo
- [x] Server Action: `inviteCollaborator(email, role)` — cria invite + envia e-mail
- [x] `app/(auth)/invite/[token]/page.tsx` — página pública de aceite de convite (novo usuário e existente)
- [x] Server Action: `acceptInvite(token, overrideUserId?)` — valida token, cria membership, seta cookies
- [x] `app/(app)/settings/workspace/page.tsx` + `WorkspaceSettingsClient.tsx` — lista membros reais, convite, alterar papel, remover membro, convites pendentes
- [x] WorkspaceSwitcher — wired: alterna entre workspaces reais, cria novo workspace
- [x] Lógica de limite Free (máx. 2 membros + convites pendentes): bloquear convite e exibir prompt de upgrade
- [x] `pf_active_workspace` cookie (30 dias) para persistência do workspace ativo
- [x] `cancelInvite` com autenticação e verificação de admin
- [x] Proteção contra remoção/rebaixamento do último admin

**Commit final:** `fix: corrige fluxo de aceite de convite e segurança do M11`

---

## M12 — Monetização Stripe

**Branch:** `feat/billing-nextjs` → merged PR #12
**Objetivo:** Fluxo de upgrade Free → Pro funcionando. Webhook ativa o plano automaticamente. Customer Portal para gerenciar assinatura.

### Entregas

- [x] Criar produtos e preços no Stripe Dashboard: Free (grátis) e Pro (R$49/mês)
- [x] Configurar variáveis de ambiente Stripe (`STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRO_PRICE_ID`)
- [x] `lib/stripe/checkout.ts` — `createCheckoutSession(workspaceId, userId)` → retorna URL do Stripe Checkout
- [x] `lib/stripe/portal.ts` — `createPortalSession(customerId)` → retorna URL do Customer Portal
- [x] `lib/stripe/webhooks.ts` — handler para eventos: `checkout.session.completed`, `customer.subscription.deleted`, `invoice.payment_failed`
- [x] `app/api/webhooks/stripe/route.ts` — Route Handler que valida assinatura HMAC e chama handler
- [x] Migration: campos `plan` (free|pro), `stripe_customer_id` e `stripe_subscription_id` em `workspaces` — já presentes desde M7
- [x] Server Action: `startUpgrade()` — cria checkout session e redireciona
- [x] Server Action: `openBillingPortal()` — cria portal session e redireciona
- [x] `app/(app)/settings/billing/page.tsx` — wired: exibe plano atual, barras de uso, botão Fazer Upgrade ou Gerenciar Assinatura
- [x] `lib/limits.ts` — `canAddLead()` e `canAddMember()` com limites Free (50 leads / 2 membros)
- [x] Webhook persiste `stripe_customer_id` no primeiro checkout completado

**Commit final:** `feat: stripe billing — webhook route handler, checkout, portal, plan limits`

---

## M13 — Polimento, QA & Deploy

**Branch:** `feat/deploy`
**Objetivo:** App estável, com feedback visual em todas as interações, erros tratados, e rodando em produção.

### Entregas

#### Polimento de UX
- [x] Loading skeletons em todas as páginas com fetch de dados (LeadList, Pipeline, Dashboard)
- [x] Toasts de feedback com `sonner`: sucesso e erro em todas as Server Actions
- [x] Validação com `zod` em todos os formulários (client-side e server-side)
- [x] Empty states reais: "Nenhum lead ainda", "Pipeline vazio", "Nenhuma atividade"
- [x] Confirmação de exclusão via Dialog antes de deletar lead, deal ou membro

#### QA
- [x] Testar fluxo completo: registro → workspace → leads → pipeline → dashboard
- [x] Testar convite de colaborador e aceite por outro usuário
- [x] Testar upgrade Free → Pro e volta para Free (cancelamento)
- [x] Testar isolamento de dados: dois workspaces diferentes não vazam dados
- [x] Verificar `npm run build` sem erros TypeScript ou ESLint

#### Deploy
- [x] Criar projeto no Vercel e vincular ao repositório GitHub
- [x] Configurar variáveis de ambiente no Vercel (Supabase, Stripe, Resend)
- [x] Rodar migrations no banco Supabase de produção (`supabase db push`)
- [x] Configurar URL de produção no Supabase Auth (redirect URLs permitidas)
- [x] Configurar webhook do Stripe apontando para URL de produção
- [x] Smoke test completo em produção
- [x] Configurar domínio customizado (se aplicável)

**Commit final:** `chore: production deploy — env config, smoke test, domain setup`

---

## M14 — Pipeline Avançado: Playbook Engine

**Branch:** `feat/gemini-integration`
**Objetivo:** Pipeline Kanban evoluído com pipelines customizados, sistema de playbooks de cadência de atividades, detalhe completo do deal com jornada visual e auditoria de segurança corrigida.

### Entregas

#### Pipelines Customizados
- [x] Migration `20260516000001_custom_pipelines.sql` — tabelas `pipelines` e `pipeline_stages`; remove enum `deal_stage`; adiciona `pipeline_id` e `stage_id` em `deals`; RLS com FORCE + `my_workspace_ids()`
- [x] `lib/actions/pipelines.ts` — Server Actions: `getPipelines`, `createPipeline`, `updatePipeline`, `deletePipeline`
- [x] `components/pipeline/PipelineSettingsModal.tsx` — modal de criação e edição de pipelines com estágios configuráveis
- [x] `components/layout/SidebarNav.tsx` — sidebar atualizada com seção de pipelines expansível
- [x] `app/(app)/pipeline/page.tsx` — pipeline page carrega pipelines e deals reais em paralelo

#### Playbook Engine (Cadências de Atividades)
- [x] Migration `20260516104000_playbook_engine.sql` — tabelas `tags`, `deal_tags`, `pipeline_stage_activities`, `deal_activities`, `deal_history`; enums; RLS completo
- [x] Migration `20260516120000_activity_improvements.sql` — novos tipos de atividade (`social`, `proposal`, `closure`), colunas `day_offset` e `order_index`
- [x] Migration `20260516130000_global_playbooks.sql` — tabelas `playbooks` e `playbook_activities` com FORCE RLS e políticas granulares com `WITH CHECK`
- [x] Migration `20260516140000_deal_activities_action_label.sql` — coluna `action_label` em deal_activities e pipeline_stage_activities
- [x] Migration `20260516150000_fix_playbooks_rls.sql` — **correção de segurança**: FORCE RLS e políticas granulares nas tabelas de playbook (idempotente)
- [x] `lib/actions/playbook.ts` — Server Actions: `getDealActivities`, `toggleDealActivity`, `createDealActivity` (com validação de ownership de deal), `updateDealActivity`, `deleteDealActivity`, `upsertStageActivityTemplate`, `instantiateStagePlaybook`
- [x] `lib/actions/playbook-templates.ts` — `getPlaybooks`, `applyPlaybookToDeal` (com validação de ownership), `seedPlaybooksIfEmpty`, `createPlaybook`
- [x] `lib/utils/playbook-constants.ts` — constantes de tipos de atividade com ícones e labels
- [x] 2 templates de cadência SDR pré-configurados (Inbound 6 dias + Follow-up Comercial 6 dias)

#### Componentes de UI
- [x] `components/pipeline/DealDetailSheet.tsx` — painel lateral completo: jornada visual por etapas, lista de atividades por dia, painel de script com ações, progresso em %
- [x] `components/pipeline/ActivityEditorModal.tsx` — modal de criação/edição de atividades individuais
- [x] `components/pipeline/PlaybookSelectorModal.tsx` — modal de seleção e aplicação de templates de cadência
- [x] `components/pipeline/KanbanBoard.tsx` — board atualizado com suporte a múltiplos pipelines e abertura do DealDetailSheet
- [x] `components/pipeline/KanbanColumn.tsx` — coluna atualizada
- [x] `components/pipeline/DealCard.tsx` — card com indicadores de atividades (total/concluídas/atrasadas)

#### Segurança & Qualidade (auditoria e correções)
- [x] Auditoria completa de código, migrations e Server Actions
- [x] `DealDetailSheet` — props tipadas com interface estrita (eliminado `any`)
- [x] `deals.ts` — cast `as unknown` eliminado; `updateDeal` valida `pipeline_id`/`stage_id` contra o workspace no servidor
- [x] `playbook-templates.ts` e `playbook.ts` — validação de ownership de `deal_id` antes de qualquer escrita (bloqueio cross-tenant)
- [x] `PlaybookSelectorModal` — import `useRouter` não utilizado removido
- [x] Build de produção com zero erros TypeScript/ESLint (`npm run build` ✅)

**Commit final:** `feat: pipeline avançado — playbook engine, deal detail sheet, pipelines customizados + security audit fixes`

---

## M15 — Canal de Mensagens Omnicanal (WhatsApp + Instagram)

**Branch:** `feat/messaging-inbox`
**Objetivo:** Inbox unificado dentro do CRM para enviar e receber mensagens de WhatsApp (Z-API) e Instagram DM. O usuário conecta seus canais com poucos cliques, responde contatos sem sair do PipeFlow, e as conversas são automaticamente vinculadas aos leads existentes.

### Contexto Técnico

| Canal | Tecnologia | Conexão |
|---|---|---|
| WhatsApp (fase 1) | Z-API (não-oficial, flat ~$6–50/mês) | QR Code scan |
| WhatsApp (fase 2) | Meta Cloud API (oficial) | OAuth Business |
| Instagram DM | Meta Graph API (`instagram_business_manage_messages`) | OAuth Instagram Business |

**Limitações importantes a considerar no design:**
- Instagram: regra das 24h (só resposta automática dentro de 24h após contato); 200 DMs/hora; App Review da Meta obrigatório para produção
- Z-API: risco de suspensão de conta (aceito para MVP); ideal para validação rápida
- Tokens Instagram expiram em 60 dias → cron de refresh obrigatório

### Schema do Banco (novas tabelas)

#### Migration: `20260522000001_messaging_channels.sql`

**`channel_connections`** — 1 linha por conta conectada ao workspace
- `id`, `workspace_id`, `provider` (instagram | whatsapp_zapi | whatsapp_cloud)
- `status` (connected | disconnected | error), `account_handle`, `account_name`, `account_avatar`
- `access_token` (criptografado, Instagram), `token_expires_at` (refresh automático)
- `external_config jsonb` — config Z-API: `{ instanceId, token }`
- `connected_by`, `connected_at`, `error_message`

**`conversations`** — 1 linha por thread de conversa (contato + canal)
- `id`, `workspace_id`, `channel_connection_id`, `lead_id` (nullable), `deal_id` (nullable)
- `assigned_to`, `provider`, `provider_thread_id` (ID externo, UNIQUE por conexão)
- `contact_handle`, `contact_name`, `contact_avatar_url`
- `status` (open | resolved | pending), `last_message_at`, `last_message_preview`, `unread_count`

**`messages`** — mensagens individuais
- `id`, `conversation_id`, `workspace_id`
- `direction` (inbound | outbound), `sender_type` (contact | agent), `sender_id`
- `provider_message_id` (UNIQUE por conversa — deduplicação de webhooks)
- `content_type` (text | image | audio | video | document), `content`, `media_url`
- `status` (sent | delivered | read | failed), `provider_timestamp`

RLS FORCE em todas as 3 tabelas via `my_workspace_ids()`. Supabase Realtime habilitado em `messages` e `conversations` para inbox ao vivo.

### Fluxo de Conexão

#### Instagram
```
"Conectar Instagram" → GET /api/channels/instagram/connect
  → redirect OAuth Meta (scope: instagram_business_manage_messages)
  → callback /api/channels/instagram/callback?code=...
    → troca code → short-lived → long-lived token (60 dias)
    → busca /me (id, username, avatar)
    → INSERT channel_connections
    → registra webhook na conta Meta
    → redirect /settings/channels com toast
```

#### WhatsApp (Z-API)
```
"Conectar WhatsApp" → POST /api/channels/whatsapp/create-instance
  → cria instância Z-API → INSERT channel_connections (status=disconnected)
  → retorna QR code URL
  → Modal exibe QR + polling de status
  → Usuário escaneia com celular
  → Z-API dispara POST /api/webhooks/whatsapp/[connectionId] com evento 'connected'
    → UPDATE channel_connections.status = 'connected'
  → Modal fecha, toast de sucesso
```

### Fluxo de Recebimento de Mensagem
```
Plataforma externa → POST /api/webhooks/{provider}/[id]
  1. Valida assinatura (HMAC SHA-256 Instagram / token Z-API)
  2. Extrai provider_thread_id, contact_handle, content, provider_message_id
  3. UPSERT conversation (channel_connection_id + provider_thread_id)
     → se novo: auto-match lead por phone ou @handle
  4. INSERT message (direction='inbound')
  5. UPDATE conversations (last_message_at, preview, unread_count++)
  6. Cria notification para assigned_to
  → Supabase Realtime notifica inbox ao vivo
```

### Auto-Matching de Lead
- **WhatsApp:** normaliza número → busca `leads.phone` ou `leads.whatsapp`
- **Instagram:** pega `contact_handle` → busca `leads.instagram`
- Se match → `conversations.lead_id` preenchido automaticamente
- Se não → conversa aparece como "Contato desconhecido" com botão "Criar Lead" / "Vincular"

### Entregas

#### M15.1 — Schema & Infraestrutura
- [x] Migration `20260522000001_messaging_channels.sql` (3 tabelas + RLS + Realtime)
- [x] `types/supabase.ts` atualizado via `supabase gen types`
- [x] `lib/actions/channels.ts` — `getChannelConnections`, `deleteChannelConnection`
- [x] `app/(app)/settings/channels/page.tsx` — lista canais, botões Conectar/Desconectar
- [x] `components/settings/ChannelCard.tsx` — card com status, ícone do canal

#### M15.2 — Conexão Instagram
- [x] `app/api/channels/instagram/connect/route.ts` — redirect OAuth Meta
- [x] `app/api/channels/instagram/callback/route.ts` — exchange code → token → INSERT
- [x] `app/api/webhooks/instagram/route.ts` — GET (hub.challenge), POST (mensagens)
- [x] Cron `lib/cron/refresh-instagram-tokens.ts` — refresh 10 dias antes de expirar

#### M15.3 — Conexão WhatsApp (Z-API)
- [x] `lib/zapi/client.ts` — wrapper Z-API (createInstance, getQR, sendMessage)
- [x] `app/api/channels/whatsapp/create-instance/route.ts` — cria instância, retorna QR
- [x] `app/api/channels/whatsapp/status/[connectionId]/route.ts` — polling de status
- [x] `app/api/webhooks/whatsapp/[connectionId]/route.ts` — recebe mensagens
- [x] `components/settings/WhatsAppConnectModal.tsx` — modal QR + polling automático

#### M15.4 — Inbox UI (Unified Inbox)
- [x] `app/(app)/inbox/page.tsx` — Server Component, carrega conversas iniciais
- [x] `components/inbox/InboxView.tsx` — Client Component com Supabase Realtime
  - Esquerda: `ConversationList.tsx` — lista com filtros (canal, status, atribuído)
  - Direita: `ChatWindow.tsx` — histórico + input de envio
- [x] `components/inbox/ConversationItem.tsx` — avatar, preview, badge não-lido
- [x] `components/inbox/MessageBubble.tsx` — bolha inbound/outbound
- [x] `components/inbox/LeadLinker.tsx` — lead vinculado / botão criar lead
- [x] `lib/actions/inbox.ts` (preencher stub existente) — `getConversations`, `sendMessage`, `markAsRead`, `assignConversation`, `resolveConversation`, `linkLeadToConversation`
- [x] Sidebar: item "Inbox" com badge de não-lidos

#### M15.5 — Integração com Leads/Deals
- [x] `components/leads/LeadMessagesPanel.tsx` — painel de conversas no detalhe do lead
- [x] Aba "Mensagens" no `DealDetailSheet.tsx` — conversas vinculadas ao deal
- [x] Botão "Enviar WhatsApp" / "Enviar DM" no LeadCard e DealCard

### Limites de Plano

| Feature | Free | Pro |
|---|---|---|
| Canais conectados | 1 | Ilimitado |
| Histórico de mensagens | 30 dias | Ilimitado |

### Variáveis de Ambiente

```
INSTAGRAM_APP_ID=
INSTAGRAM_APP_SECRET=
INSTAGRAM_WEBHOOK_VERIFY_TOKEN=
ZAPI_BASE_URL=https://api.z-api.io
ZAPI_CLIENT_TOKEN=
```

**Commit final:** `feat: inbox omnicanal — WhatsApp (Z-API) + Instagram DM, conexão OAuth, realtime inbox`

---

## Regras do Processo

1. **Um milestone por vez** — abrir PR para `main` ao concluir, nunca acumular
2. **Interface antes de integrar** — M0 a M6 devem estar aprovados visualmente antes de iniciar M7
3. **Testar antes de avançar** — rodar `npm run build` ao final de cada milestone
4. **Types sempre atualizados** — rodar `supabase gen types` após cada migration
5. **RLS é obrigatório** — nenhuma tabela vai para produção sem políticas de segurança revisadas

---

> Referências: [CLAUDE.md](../CLAUDE.md) — [PRD.md](PRD.md)
