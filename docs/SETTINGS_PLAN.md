# PipeFlow CRM — M15: Settings Completo

> Milestone dedicado a transformar a área de Configurações em um hub completo e profissional.
> Cada sub-milestone (S1–S6) é independente e entregável separadamente.
> Branch base: `feat/settings-hub`

---

## Visão Geral

| # | Sub-milestone | Rota | Backend necessário | Prioridade |
|---|---|---|---|---|
| S1 | Navegação & Layout de Settings | `/settings/*` | Nenhum | Alta |
| S2 | Perfil da Conta | `/settings/account` | `updateProfile` action | Alta |
| S3 | Info do Workspace | `/settings/workspace` (expansão) | `updateWorkspace` action + migration | Alta |
| S4 | Notificações | `/settings/notifications` | Migration + actions | Média |
| S5 | Campos Personalizados | `/settings/custom-fields` | API já existe (`/api/v1/custom-fields`) | Média |
| S6 | Tags | `/settings/tags` | API já existe (`/api/v1/tags`) | Média |
| S7 | Import / Export | `/settings/data` | Server Actions de CSV | Baixa |

---

## S1 — Navegação & Layout de Settings

**Objetivo:** Criar um layout próprio para a área de configurações com navegação lateral interna, substituindo os links soltos na sidebar global.

### Entregas

- [ ] `app/(app)/settings/layout.tsx` — layout de settings com `SettingsNav` lateral esquerda (dentro do conteúdo, não na sidebar principal)
- [ ] `components/settings/SettingsNav.tsx` — nav interna com grupos:
  - **Conta:** Perfil
  - **Workspace:** Geral, Membros, Faturamento
  - **Personalização:** Campos Personalizados, Tags
  - **Integrações:** Desenvolvedores (API tokens, webhooks)
  - **Dados:** Importar / Exportar
- [ ] Atualizar `SidebarNav.tsx` — item "Configurações" na sidebar principal vai para `/settings/account` (não mais para `/settings/workspace`)
- [ ] Loading skeleton genérico de settings em `app/(app)/settings/loading.tsx`

---

## S2 — Perfil da Conta

**Objetivo:** Usuário consegue atualizar nome, foto de perfil e senha. Primeira coisa que qualquer usuário procura em Settings.

### Backend

- [ ] `lib/actions/profile.ts` — Server Actions:
  - `getProfile()` — busca `profiles` do usuário logado
  - `updateProfile({ fullName })` — atualiza `profiles.full_name`
  - `updatePassword({ currentPassword, newPassword })` — via `supabase.auth.updateUser`
- [ ] RLS: tabela `profiles` já tem política de update (`id = auth.uid()`) — sem migration necessária

### UI

- [ ] `app/(app)/settings/account/page.tsx` — Server Component que busca o perfil real
- [ ] `app/(app)/settings/account/AccountSettingsClient.tsx` — Client Component com:
  - **Seção Informações pessoais:** campo Nome completo + botão Salvar
  - **Seção Avatar:** placeholder com iniciais (upload de imagem — fase futura com Supabase Storage)
  - **Seção Segurança:** campos Senha atual, Nova senha, Confirmar senha + botão Alterar senha
  - **Seção Zona de perigo:** exibir e-mail do usuário (read-only, vindo do `auth.users`)
- [ ] Toast de feedback: "Perfil atualizado" / "Senha alterada" / erros de validação
- [ ] Validação: nova senha ≥ 8 caracteres, confirmação deve coincidir

---

## S3 — Info do Workspace

**Objetivo:** Admin consegue renomear o workspace e configurar fuso horário e moeda padrão. Expande a página de workspace existente sem substituí-la.

### Backend

- [ ] Migration `YYYYMMDD_workspace_settings.sql`:
  ```sql
  alter table public.workspaces
    add column timezone text not null default 'America/Sao_Paulo',
    add column currency text not null default 'BRL';
  ```
- [ ] Rodar `supabase gen types typescript` → atualizar `types/supabase.ts`
- [ ] `lib/actions/workspace-settings.ts` — Server Actions:
  - `updateWorkspaceInfo({ name, timezone, currency })` — admin-only, valida workspace ativo
  - `getWorkspaceInfo()` — busca nome, slug, timezone, currency do workspace ativo

### UI

- [ ] Separar `WorkspaceSettingsClient.tsx` em dois tabs ou seções distintas:
  - **Aba "Geral"** (nova): nome do workspace, fuso horário (select com zonas BR + internacionais), moeda (BRL, USD, EUR)
  - **Aba "Membros"** (existente): convites, lista de membros, papéis — sem mudanças funcionais
- [ ] Select de timezone com as principais zonas (América do Sul, EUA, Europa)
- [ ] Select de moeda: BRL (R$), USD ($), EUR (€), GBP (£)
- [ ] Proteção de UI: apenas admins veem e interagem com a aba Geral
- [ ] Toast: "Workspace atualizado"

---

## S4 — Notificações

**Objetivo:** Usuário controla quais eventos geram e-mail de notificação.

### Backend

- [ ] Migration `YYYYMMDD_notification_preferences.sql`:
  ```sql
  create table public.notification_preferences (
    id              uuid primary key default gen_random_uuid(),
    user_id         uuid not null references auth.users(id) on delete cascade,
    workspace_id    uuid not null references public.workspaces(id) on delete cascade,
    event_type      text not null,
    email_enabled   boolean not null default true,
    created_at      timestamptz not null default now(),
    updated_at      timestamptz not null default now(),
    unique(user_id, workspace_id, event_type)
  );
  -- RLS: usuário só vê/edita suas próprias preferências
  ```
- [ ] `lib/actions/notifications.ts` — Server Actions:
  - `getNotificationPreferences()` — retorna mapa de event_type → email_enabled
  - `updateNotificationPreference({ eventType, emailEnabled })` — upsert

### Eventos suportados

| Chave | Descrição |
|---|---|
| `lead_assigned` | Um lead foi atribuído a mim |
| `deal_stage_changed` | Um negócio meu mudou de etapa |
| `deal_due_soon` | Negócio meu vence em menos de 3 dias |
| `member_invited` | Novo membro convidado para o workspace |
| `member_joined` | Convite aceito por novo membro |
| `activity_reminder` | Atividade pendente no dia |

### UI

- [ ] `app/(app)/settings/notifications/page.tsx` — Server Component
- [ ] `components/settings/NotificationPreferences.tsx` — Client Component:
  - Lista de eventos agrupados por categoria (Leads, Negócios, Workspace)
  - Toggle (Switch) por evento para "E-mail"
  - Salvar automaticamente ao toggle (debounce 400ms)
  - Estado de loading por toggle individual

---

## S5 — Campos Personalizados

**Objetivo:** UI para o backend já existente em `/api/v1/custom-fields`. Admin cria campos extras em leads e negócios.

### Backend

- [ ] Verificar e reutilizar `/api/v1/custom-fields` (CRUD já existe)
- [ ] `lib/actions/custom-fields.ts` — wrappers de Server Action:
  - `getCustomFields(entityType: 'lead' | 'deal')` — lista campos do workspace
  - `createCustomField({ label, fieldType, entityType, required, options? })` — cria campo
  - `updateCustomField(id, { label, required, options? })` — edita
  - `deleteCustomField(id)` — deleta (soft delete se houver dados)

### Tipos de campo suportados

`text`, `number`, `date`, `select` (opções configuráveis), `boolean`

### UI

- [ ] `app/(app)/settings/custom-fields/page.tsx` — Server Component
- [ ] `components/settings/CustomFieldsManager.tsx` — Client Component:
  - Tabs: "Leads" / "Negócios"
  - Tabela de campos existentes: nome, tipo, obrigatório, ações (editar/deletar)
  - Botão "Adicionar campo" → Dialog com formulário:
    - Nome do campo (label)
    - Tipo: select de tipos
    - Para tipo `select`: input de opções com add/remove
    - Toggle obrigatório
  - Drag para reordenar campos (opcional — fase futura)
  - Dialog de confirmação antes de deletar

---

## S6 — Tags

**Objetivo:** UI para gerenciar as tags usadas em leads e negócios. Reutiliza o backend `/api/v1/tags`.

### Backend

- [ ] `lib/actions/tags.ts` — wrappers de Server Action:
  - `getTags()` — lista todas as tags do workspace com contagem de uso
  - `createTag({ name, color })` — cria tag
  - `updateTag(id, { name, color })` — edita
  - `deleteTag(id)` — deleta (bloquear se em uso, ou desassociar)

### UI

- [ ] `app/(app)/settings/tags/page.tsx` — Server Component
- [ ] `components/settings/TagsManager.tsx` — Client Component:
  - Grid de tags existentes com chip colorido, nome e contagem de uso
  - Botão "Nova Tag" → Dialog: nome + seletor de 12 cores predefinidas
  - Clique na tag → editar inline ou via dialog
  - Botão deletar com confirmação (se tag em uso, exibir aviso com contagem)
  - Empty state: "Nenhuma tag criada — use tags para categorizar leads e negócios"

---

## S7 — Import / Export de Dados

**Objetivo:** Usuário pode exportar todos os leads como CSV e importar leads a partir de uma planilha.

### Backend

- [ ] `lib/actions/data.ts` — Server Actions:
  - `exportLeadsCSV()` — query todos os leads do workspace, gera string CSV e retorna
  - `importLeadsCSV(rows: ParsedRow[])` — valida e insere leads em batch (máx. 500 por vez)
    - Campos mapeados: nome*, e-mail, telefone, empresa, cargo, status
    - Valida duplicados por e-mail (skip ou atualizar — configurável)
    - Respeita limite do plano Free (50 leads)
    - Retorna `{ imported, skipped, errors[] }`

### UI

- [ ] `app/(app)/settings/data/page.tsx` — Server Component (layout da página)
- [ ] `components/settings/DataExport.tsx` — Client Component:
  - Card "Exportar Leads": botão "Baixar CSV" → chama action → `URL.createObjectURL` → download automático
  - Mostra data/hora do export e total de registros
- [ ] `components/settings/DataImport.tsx` — Client Component:
  - Card "Importar Leads": drag-and-drop ou `<input type="file">` para CSV
  - Preview da tabela com primeiras 5 linhas após upload
  - Mapeamento de colunas: select por coluna do CSV → campo do sistema
  - Botão "Importar" com barra de progresso
  - Resultado: "127 importados · 3 ignorados (duplicados) · 1 erro"
  - Download do relatório de erros como CSV

---

## Regras do Milestone

1. **Cada S-milestone pode ser implementado e testado isoladamente**
2. **Admin-only protections** — S3 (info do workspace) só para admins; S5 e S6 também
3. **Migrations sempre idempotentes** — usar `if not exists` e `add column if not exists`
4. **Sem quebrar o que existe** — workspace/membros atual não pode regredir
5. **`npm run build` sem erros** antes de avançar para o próximo sub-milestone

---

## Ordem de Execução

```
S1 (layout + nav)  →  S2 (conta)  →  S3 (workspace info)
       ↓
S4 (notificações)  →  S5 (custom fields)  →  S6 (tags)
       ↓
S7 (import/export)
```

---

> Plano principal em [PLAN.md](PLAN.md) — Branch: `feat/settings-hub`
