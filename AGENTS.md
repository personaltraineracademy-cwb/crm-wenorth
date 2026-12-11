# Contexto do Projeto: PipeFlow CRM

O PipeFlow CRM é um Micro-SaaS projetado para ajudar pequenas empresas e empreendedores a organizar seus processos de vendas, gerenciar leads e acompanhar negócios através de um pipeline visual.

## Visão Geral
- **Objetivo**: Simplicidade e foco em ação (vendas).
- **Modelo de Negócio**: Freemium (Plano Free e Plano Pro via Stripe).
- **Arquitetura**: Multi-tenant com isolamento de dados via Supabase RLS.

## Stack Técnica (Normalizada)
- **Frontend**: Next.js 14 (App Router), React 18, Tailwind CSS, shadcn/ui.
- **Backend**: Next.js Server Actions e API Routes.
- **Banco de Dados**: Supabase (PostgreSQL).
- **Autenticação**: Supabase Auth.
- **Pagamentos**: Stripe Checkout e Webhooks.
- **E-mail**: Resend.
- **Integrações**: @dnd-kit (Kanban), Recharts (Gráficos).

## Estrutura de Pastas
- `app/`: Rotas da aplicação (auth, app, landing, api).
- `components/`: Componentes React e biblioteca shadcn/ui (`ui/`).
- `lib/`: Clientes de terceiros (supabase, stripe, resend) e utilitários.
- `supabase/`: Migrations e configurações de banco.
- `types/`: Definições de tipos TypeScript.
- `docs/`: Documentação técnica e de produto.

## Convenções de Código
- **TypeScript Strict**: Proibido o uso de `any`.
- **Server Components**: Usar por padrão; `"use client"` apenas quando necessário.
- **Server Actions**: Preferencial para mutações.
- **Naming**: PascalCase para componentes, camelCase para funções/variáveis, kebab-case para rotas.
- **Segurança**: RLS (Row Level Security) é a única fonte de verdade para isolamento de dados. Nunca confiar apenas no filtro de frontend.

## Design System
- **Base**: shadcn/ui.
- **Cores**: Azul/Índigo profissional.
- **Tipografia**: Inter.
- **Densidade**: Interface compacta e funcional.

## Comandos Úteis
- `npm run dev`: Servidor de desenvolvimento.
- `npm run build`: Build de produção.
- `npm run lint`: Verificação de tipos e linting.

## Arquivos Protegidos
- `.claude/` e `CLAUDE.md`: Configurações do Claude Code.
- `.env*`: Variáveis de ambiente e segredos.
- `supabase/migrations/`: Integridade do banco de dados.

---
*Este arquivo é uma camada de contexto neutra para agentes de IA.*
