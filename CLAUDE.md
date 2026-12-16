# PipeFlow CRM — Briefing do Projeto

> Documento de referência para o Claude Code. Contém contexto completo do produto, stack, estrutura de pastas, convenções e design.

---

## Visão Geral

O PipeFlow CRM é uma plataforma web SaaS de gestão de clientes e vendas, multi-empresa, voltada para pequenas e médias empresas, freelancers e times de vendas que precisam de uma solução acessível para organizar seu processo comercial.

---

## Problema & Solução

### Problema
Pequenas e médias empresas, freelancers e times de vendas perdem oportunidades de negócio por falta de organização no processo comercial. Leads são gerenciados em planilhas, anotações soltas ou ferramentas genéricas que não oferecem visão clara do funil de vendas. Não há registro centralizado de interações com clientes, e quando a equipe cresce, os dados ficam espalhados sem controle de acesso por empresa/time. Soluções como HubSpot e Pipedrive existem, mas são caras ou complexas demais para quem está começando.

### Solução
Construir o PipeFlow CRM — uma plataforma web SaaS de gestão de clientes e vendas, multi-empresa, com pipeline visual Kanban, gestão completa de leads e negócios, registro de interações e integração de pagamento para monetização. A solução inclui:

- CRM completo com cadastro de leads/contatos (nome, e-mail, telefone, empresa, cargo)
- Pipeline Kanban de vendas com drag-and-drop entre etapas (Novo Lead → Contato → Proposta → Negociação → Fechado Ganho/Perdido)
- Página de detalhe do lead com histórico completo de atividades (ligações, e-mails, reuniões, notas)
- Sistema multi-empresa: cada workspace isolado, com convite de colaboradores por e-mail
- Dashboard com métricas de vendas: total de leads, negócios abertos, valor do pipeline, taxa de conversão, gráfico de funil
- Monetização via planos de assinatura: Free (até 2 colaboradores, 50 leads) e Pro (ilimitado, R$49/mês)
- Landing page de apresentação do produto

---

## Funcionalidades (Requisitos Funcionais)

### Módulos principais
- Login e Autenticação
- Kanban
- Dashboards
- Multi usuário
- Multi empresa
- Permissões por usuário
- Parte premium (paga)
- Integrações (API)
- Onboarding do Usuário
- Landing Page
- Busca e Filtros

### Gestão de Leads e Contatos
- Cadastro completo: nome, e-mail, telefone, empresa, cargo, status
- Listagem com busca e filtros (por status, responsável, data)
- Página de detalhe com perfil completo e timeline de atividades

### Pipeline Kanban de Vendas
- Colunas por etapa: Novo Lead, Contato Realizado, Proposta Enviada, Negociação, Fechado Ganho, Fechado Perdido
- Cards de negócios com título, valor estimado (R$), lead vinculado, responsável e prazo
- Drag-and-drop entre etapas com persistência no banco

### Registro de Atividades
- Tipos: ligação, e-mail, reunião, nota
- Campos: autor, descrição, data
- Timeline cronológica vinculada ao lead

### Dashboard de Métricas
- Cards: total de leads, negócios abertos, valor total do pipeline, taxa de conversão
- Gráfico de funil de vendas (Recharts)
- Negócios do usuário logado com prazo próximo

### Multi-empresa e Colaboração
- Criar workspaces (cada empresa/time = 1 workspace)
- Convite de colaboradores por link (o admin copia e envia; o CRM não manda e-mail próprio)
- Papéis: Admin (tudo) e Membro (leads e negócios)
- Alternar entre workspaces via dropdown na sidebar
- Isolamento de dados via Row Level Security (RLS) no Supabase

### Monetização (Stripe)
- Plano Free: até 2 colaboradores, 50 leads
- Plano Pro: colaboradores e leads ilimitados (R$49/mês)
- Checkout integrado via Stripe Checkout
- Webhook para ativar/desativar plano automaticamente (Supabase Edge Function)
- Customer Portal do Stripe para gerenciamento de assinatura

### Landing Page
- Página pública de apresentação do PipeFlow CRM
- Seções: hero, funcionalidades, planos/preços, CTA

---

## Personas

**Dono do Negócio / Empreendedor (Admin)**
Pequeno empresário que precisa organizar seu processo de vendas. Cria o workspace, convida o time, gerencia planos e tem acesso completo a todas as funcionalidades.

**Vendedor / Colaborador (Membro)**
Profissional de vendas que usa o CRM no dia a dia. Cadastra leads, move negócios no pipeline, registra atividades. Pode participar de múltiplos workspaces.

**Freelancer / Consultor (Admin solo)**
Profissional independente que atende vários clientes. Usa workspaces separados para cada cliente/projeto. Começa no plano Free e faz upgrade conforme cresce.

---

## Stack Técnica

| Camada | Tecnologia |
|---|---|
| Frontend | Next.js 14 (App Router) + React 18 + Tailwind CSS + shadcn/ui |
| Backend/API | Next.js API Routes + Server Actions |
| Banco de Dados + Auth | Supabase (PostgreSQL + RLS + Auth) |
| Pagamento | Stripe (Checkout + Webhooks + Customer Portal) |
| E-mail | Só os de conta (confirmar cadastro, recuperar senha, trocar e-mail), pelo Supabase Auth com o Resend como SMTP (domínio wenorthclub.com.br, configurado no painel do Supabase). O app não chama o Resend: convite é por link e lembrete só no sino. |
| Drag-and-drop | @dnd-kit |
| Gráficos | Recharts |
| Linguagem | TypeScript 5 |
| Deploy | VM própria com Docker (app + WhatsApp/WAHA atrás do Caddy; veja o README) + Supabase. A Vercel continua possível. |
| Versionamento | Git + GitHub |
| Tooling | Claude Code |

---

## Estrutura de Pastas

```
pipeflow-crm/
├── app/
│   ├── (auth)/                  → login, registro, recuperação de senha
│   │   ├── login/
│   │   ├── register/
│   │   └── forgot-password/
│   ├── (app)/                   → área autenticada (requer sessão ativa)
│   │   ├── dashboard/           → métricas, funil, negócios próximos do prazo
│   │   ├── leads/               → listagem com busca e filtros
│   │   │   └── [leadId]/        → detalhe do lead + timeline de atividades
│   │   ├── pipeline/            → Kanban com drag-and-drop
│   │   └── settings/
│   │       ├── workspace/       → nome, membros, convites
│   │       └── billing/         → planos, Stripe Customer Portal
│   ├── (landing)/               → landing page pública (sem auth)
│   └── api/
│       └── webhooks/
│           └── stripe/          → ativar/desativar plano via webhook
├── components/
│   ├── ui/                      → primitivos shadcn/ui (gerados via CLI)
│   ├── leads/                   → LeadCard, LeadForm, LeadList, ActivityForm
│   ├── pipeline/                → KanbanBoard, KanbanColumn, DealCard
│   ├── dashboard/               → MetricCard, FunnelChart, DealsList
│   ├── workspace/               → InviteModal, MemberList, WorkspaceSwitcher
│   └── layout/                  → Sidebar, Header, AppShell
├── lib/
│   ├── supabase/                → client.ts, server.ts, middleware.ts
│   ├── stripe/                  → checkout.ts, portal.ts, webhooks.ts
│   └── utils/                   → cn.ts, formatters.ts, constants.ts
├── types/                       → supabase.ts (tipos do banco, gerados pelo Supabase)
├── docs/                        → PRD.md e documentação técnica
└── public/                      → assets estáticos
```

---

## Convenções de Código

- **TypeScript strict** — sem `any`, sem `as unknown`
- **Server Components por padrão** — adicionar `'use client'` apenas para interatividade real (estado, eventos, hooks)
- **Server Actions para mutations** — preferir sobre API routes para operações de escrita
- **Naming:** PascalCase para componentes, camelCase para funções/variáveis, kebab-case para rotas e arquivos de página
- **RLS no Supabase é a única barreira de isolamento multi-tenant** — nunca filtrar dados sensíveis apenas no frontend
- **Sem `any`** — usar os tipos do banco em `types/supabase.ts`
- **Imports absolutos** — configurar `@/` apontando para a raiz do projeto

---

## Design & Visual

### Referências
- **HubSpot CRM** — referência de clareza e organização, mas simplificado (sem marketing automation)
- **Pipedrive** — referência principal para o pipeline Kanban e UX orientada a ação

### Insights de Design
- **HubSpot:** ecossistema completo, integrações abundantes. Pontos fracos: complexo demais para PMEs, planos caros (US$45–800/mês). → Nosso diferencial: simplicidade e foco em vendas.
- **Pipedrive:** UX intuitiva, pipeline Kanban de referência, foco em ação (activities-driven). Pontos fracos: sem plano gratuito (US$14–99/mês). → Nosso diferencial: modelo freemium acessível.

### Diretrizes Visuais
- **Paleta:** azul/índigo profissional — shadcn/ui default theme com variáveis CSS customizadas
- **Layout:** sidebar fixa à esquerda, área de conteúdo à direita, header com workspace switcher
- **Pipeline:** colunas Kanban horizontais com scroll, drag-and-drop via @dnd-kit
- **Componentes:** shadcn/ui como base — Button, Card, Dialog, DropdownMenu, Input, Select, Badge, Avatar, Separator
- **Tipografia:** Inter (padrão Next.js/Vercel)
- **Densidade:** interface compacta e funcional, não sobrecarregada

---

## Monetização

| Plano | Limite | Preço |
|---|---|---|
| Free | Até 2 colaboradores, 50 leads | Grátis |
| Pro | Colaboradores e leads ilimitados | R$49/mês |

- Stripe Checkout para upgrade
- Stripe Customer Portal para gerenciar/cancelar assinatura
- Webhook Stripe → Supabase Edge Function para ativar/desativar plano em tempo real

---

## Processo de Desenvolvimento

- Dividir o build em milestones lógicos (etapas)
- Cada milestone deve ser um incremento entregável e funcional
- Priorizar funcionalidades core primeiro, iterar depois
- Testar cada milestone antes de avançar

### Ordem sugerida de milestones
1. Setup do projeto (Next.js + Supabase + shadcn/ui + Tailwind)
2. Autenticação e onboarding (login, registro, criação de workspace)
3. Gestão de leads (CRUD + listagem + filtros)
4. Pipeline Kanban (drag-and-drop + persistência)
5. Detalhe do lead + timeline de atividades
6. Dashboard de métricas
7. Multi-empresa (convites, papéis, workspace switcher)
8. Monetização (Stripe Checkout + webhook + Customer Portal)
9. Landing page pública
10. Polimento, testes e deploy final

---

## Comandos Úteis

```bash
npm run dev                          # inicia servidor local
npm run build                        # build de produção
npm run lint                         # lint TypeScript/ESLint

npx supabase db push                 # aplica migrations ao banco
npx supabase gen types typescript \
  --local > types/supabase.ts        # atualiza types do banco

npx shadcn@latest add <component>    # adiciona componente shadcn/ui
```

---

> PRD completo em [docs/PRD.md](docs/PRD.md)
