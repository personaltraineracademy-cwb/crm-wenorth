<div align="center">

<img src="app/icon.svg" width="72" alt="Logo WeNorth" />

# WeNorth CRM

**Organize suas vendas. Sem complicação.**

Funil de vendas em Kanban, cadastro de leads, caixa de conversas do WhatsApp,<br/>
painel de resultados e Meta Ads, tudo num só lugar.

![Next.js](https://img.shields.io/badge/Next.js-14-000000?logo=nextdotjs&logoColor=white)
![React](https://img.shields.io/badge/React-18-149eca?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-Postgres%20%2B%20Auth-3ecf8e?logo=supabase&logoColor=white)
![Tailwind](https://img.shields.io/badge/Tailwind-CSS-06b6d4?logo=tailwindcss&logoColor=white)
![Stripe](https://img.shields.io/badge/Stripe-pagamentos-635bff?logo=stripe&logoColor=white)

<img src="docs/imagens/funil.png" alt="Funil de vendas do WeNorth CRM" width="100%" />

<sub>Todas as imagens usam um workspace de demonstração com nomes inventados.</sub>

</div>

---

## Sumário

- [O que é](#o-que-é)
- [Tour pelas telas](#tour-pelas-telas)
- [Como funciona por dentro](#como-funciona-por-dentro)
- [Planos](#planos)
- [Login mestre](#login-mestre)
- [Rodar no seu computador](#rodar-no-seu-computador)
- [Variáveis de configuração](#variáveis-de-configuração)
- [Publicar numa VM (produção atual)](#publicar-numa-vm-produção-atual)
- [Publicar na Vercel](#publicar-na-vercel)
- [Banco de dados](#banco-de-dados)
- [Integrações](#integrações)
- [Pastas do projeto](#pastas-do-projeto)
- [Testes e qualidade](#testes-e-qualidade)

---

## O que é

O WeNorth CRM é um sistema de vendas na web para pequenas e médias empresas, autônomos e times comerciais. Cada empresa tem o seu **workspace** separado, com equipe, funis e conversas próprias.

| | O que você faz |
|---|---|
| 🗂️ **Funil em Kanban** | Arrasta os negócios entre as etapas: Novo Lead → Contato → Proposta → Negociação → Ganho ou Perdido |
| 👤 **Leads e empresas** | Cadastro completo, busca, filtros e uma linha do tempo com tudo o que aconteceu |
| 💬 **Caixa de entrada** | Conversas do WhatsApp num lugar só. Conversa nova vira lead e negócio sozinha |
| 📊 **Painel** | Três abas: **Comercial** (vendas, faturamento, conversão), **Atendimento** (tempo de resposta, quem está esperando) e **Meta Ads** (investimento, leads e retorno) |
| 📅 **Calendário** | Tarefas e atividades da equipe por dia, semana ou mês |
| 🧾 **Formulários** | Um endereço que recebe qualquer formulário (site, Typeform, Google, Meta) e cria o lead |
| 👥 **Equipe** | Convite por link, papéis de Admin e Membro, e acesso por funil |
| 💳 **Plano pago** | Assinatura Pro pelo Stripe, com troca e cancelamento pelo próprio cliente |

---

## Tour pelas telas

### Site e entrada

<table>
<tr>
<td width="50%"><img src="docs/imagens/site.png" alt="Página inicial" /></td>
<td width="50%"><img src="docs/imagens/login.png" alt="Tela de entrada" /></td>
</tr>
<tr>
<td align="center"><b>Página inicial</b>: apresentação, funcionalidades e preços</td>
<td align="center"><b>Entrada</b>: login, cadastro e recuperação de senha</td>
</tr>
</table>

### Painel de resultados

<table>
<tr>
<td width="50%"><img src="docs/imagens/painel-comercial.png" alt="Painel comercial" /></td>
<td width="50%"><img src="docs/imagens/painel-atendimento.png" alt="Painel de atendimento" /></td>
</tr>
<tr>
<td align="center"><b>Comercial</b>: oportunidades, vendas, faturamento, ticket médio, conversão, ciclo de venda, metas e resultado por vendedor</td>
<td align="center"><b>Atendimento</b>: tempo da primeira resposta, respostas no prazo e quem está esperando agora</td>
</tr>
</table>

<img src="docs/imagens/painel-meta-ads.png" alt="Aba Meta Ads do painel" width="100%" />

<p align="center"><b>Meta Ads</b>: com a conta conectada, mostra investimento, cliques, leads, custo por lead e o retorno real em vendas do CRM, campanha por campanha</p>

### Funil, leads e conversas

<table>
<tr>
<td width="50%"><img src="docs/imagens/leads.png" alt="Lista de leads" /></td>
<td width="50%"><img src="docs/imagens/lead-detalhe.png" alt="Detalhe do lead" /></td>
</tr>
<tr>
<td align="center"><b>Leads</b>: lista com busca, filtros e empresas</td>
<td align="center"><b>Ficha do lead</b>: dados, responsável, linha do tempo e mensagens</td>
</tr>
<tr>
<td width="50%"><img src="docs/imagens/conversas.png" alt="Caixa de entrada" /></td>
<td width="50%"><img src="docs/imagens/canais.png" alt="Canais de mensagens" /></td>
</tr>
<tr>
<td align="center"><b>Caixa de entrada</b>: todas as conversas, com aviso de não lidas</td>
<td align="center"><b>Canais</b>: WhatsApp por QR code. Instagram e WhatsApp oficial aparecem como "Em breve"</td>
</tr>
</table>

### Configurações e celular

<table>
<tr>
<td width="38%"><img src="docs/imagens/meta-ads-conexao.png" alt="Conectar Meta Ads" /></td>
<td width="38%"><img src="docs/imagens/formularios.png" alt="Desenvolvedores e formulários" /></td>
<td width="24%"><img src="docs/imagens/celular-funil.png" alt="Funil no celular" /></td>
</tr>
<tr>
<td align="center"><b>Meta Ads</b>: conexão por token, com o passo a passo na tela</td>
<td align="center"><b>Desenvolvedores</b>: chaves de API, webhooks e formulários de entrada</td>
<td align="center"><b>Celular</b>: tudo funciona na tela pequena</td>
</tr>
</table>

---

## Como funciona por dentro

```mermaid
flowchart LR
    U["👤 Navegador<br/>(equipe de vendas)"] --> N["⚡ Next.js 14<br/>telas + Server Actions"]
    N <--> S[("🗄️ Supabase<br/>Postgres + login<br/>+ arquivos")]
    W["📱 WhatsApp<br/>(WAHA, por QR code)"] -- "mensagens novas" --> N
    N -- "envia respostas" --> W
    F["🧾 Formulários<br/>site · Typeform · Google · Meta"] -- "webhook" --> N
    M["📣 Meta Ads<br/>Graph API"] -- "campanhas e resultados" --> N
    P["💳 Stripe"] -- "assinatura Pro" --> N
    S -- "e-mails de conta<br/>(senha, confirmação)" --> R["✉️ Resend<br/>(SMTP do Supabase)"]
    R --> U
    C["⏰ Agendador<br/>(pg_cron)"] -- "lembretes e sincronizações" --> N
```

**Regras que o código segue**

- 🔒 **Cada empresa só vê os próprios dados.** O isolamento é feito no banco (Row Level Security do Postgres), não na tela.
- 🔑 **Segredos ficam guardados cifrados.** O token do Meta Ads é cifrado (AES-256-GCM) e nem um administrador consegue lê-lo de volta.
- ✍️ **Escritas passam por Server Actions** com validação (zod) antes de chegar ao banco.

### O caminho de um contato novo

```mermaid
sequenceDiagram
    participant C as Cliente
    participant W as WhatsApp
    participant CRM as WeNorth CRM
    participant V as Vendedor
    C->>W: "Oi, queria saber os valores"
    W->>CRM: aviso de mensagem nova
    CRM->>CRM: cria o lead e o negócio no funil escolhido
    CRM->>V: conversa aparece na caixa de entrada
    V->>CRM: responde pelo CRM
    CRM->>W: envia a resposta
    V->>CRM: move o negócio até "Ganho"
    CRM->>CRM: painel atualiza vendas e faturamento
```

---

## Planos

| | **Free** | **Pro** |
|---|:---:|:---:|
| Preço | Grátis | R$ 49/mês |
| Pessoas na equipe | até 2 | sem limite |
| Leads | até 50 | sem limite |
| Canais de mensagem | 1 | sem limite |
| Funil, painel e calendário | ✅ | ✅ |

O pagamento usa o Stripe Checkout, e o cliente troca ou cancela o plano pelo portal do Stripe.

---

## Login mestre

É o login da equipe do CRM para acompanhar as contas dos clientes. Quem tem esse acesso cai em **`/master`** depois de entrar; para qualquer outro login a página não existe (404).

| No painel mestre | Dentro da conta de um cliente |
|---|---|
| Todas as contas: dono, plano, última atividade, leads, negócios, equipe e WhatsApp | Vê e faz tudo o que o administrador da conta faz |
| Busca, ordenação e contas de teste separadas | Faixa fixa no topo com o nome da conta e o botão de voltar |
| Últimos acessos: quem entrou, em qual conta e por quanto tempo | O que ele escreve sai com o nome dele; o que ele cria fica com o dono da conta |
| **Ficha da conta** (clique no nome): o que precisa de atenção, uso do plano, movimento de 12 semanas, vendas, equipe, canais e linha do tempo | |
| **Troca de plano** pela ficha: libera o Pro com motivo e prazo, muda o prazo ou volta para o Grátis | |

**Regras, todas garantidas pelo banco:**

- **Uma conta por vez.** Fora dela o mestre só vê a lista e a ficha, que trazem totais e dados da conta, nunca o nome, o telefone ou as mensagens dos leads do cliente. A entrada vale 12 horas e só no navegador que entrou: com o mesmo login em dois aparelhos ou em duas abas, uma tela antiga nunca grava na conta errada. Toda gravação leva junto a conta da tela, e o servidor recusa se ela não for a que está aberta. Para duas pessoas trabalharem ao mesmo tempo, crie um login mestre para cada uma.
- **Não faz parte da equipe do cliente:** não ocupa vaga do plano nem aparece na lista de membros.
- **Só olhar não muda nada:** abrir uma conversa não zera as não lidas nem envia os tiques azuis.
- **O registro de acessos não pode ser editado nem apagado pelo app.**
- **O plano tem duas fontes que não se atropelam:** a assinatura do Stripe e o Pro liberado pela equipe. Vale o Pro se qualquer uma garantir. Cancelar a assinatura não derruba o que a equipe liberou, e conta com assinatura paga só muda pelo Stripe.
- **O Pro liberado com prazo acaba sozinho** no fim do último dia (horário de Brasília). Voltar para o Grátis não apaga nada: a conta só deixa de aceitar o que passa do limite. Toda troca fica registrada com autor, motivo e data.
- **Ninguém vira mestre pelo app.** Só com SQL direto no banco:

```sql
-- dar o acesso (o usuário precisa existir)
insert into public.platform_admins (user_id) select id from auth.users where email = 'pessoa@empresa.com';
-- tirar o acesso (vale na hora, mesmo com uma conta aberta)
delete from public.platform_admins where user_id = (select id from auth.users where email = 'pessoa@empresa.com');
-- fechar no registro a conta que estava aberta (senão aparece como "ainda dentro" até vencer)
update public.platform_access_sessions set ended_at = now() where ended_at is null and admin_email = 'pessoa@empresa.com';
```

---

## Rodar no seu computador

**Você vai precisar de:** Node.js 22, npm, Docker (para o Supabase local) e a [CLI do Supabase](https://supabase.com/docs/guides/cli).

```bash
# 1. Baixar o código e instalar as dependências
git clone https://github.com/personaltraineracademy-cwb/crm-wenorth.git
cd crm-wenorth
npm install
```

```bash
# 2. Criar o arquivo de configuração a partir do modelo
cp .env.local.example .env.local
```

```bash
# 3. Subir um Supabase local e aplicar as migrações do banco
npx supabase init      # cria supabase/config.toml (as migrações já estão em supabase/migrations)
npx supabase start     # sobe o banco local e aplica as migrações
```

Copie a `API URL`, a `anon key` e a `service_role key` que o `supabase start` mostrar para o `.env.local`.

```bash
# 4. Ligar o app
npm run dev
```

Abra **http://localhost:3000**, crie uma conta e siga a tela de boas-vindas para criar o seu workspace.

| Comando | Para que serve |
|---|---|
| `npm run dev` | liga o app em modo de desenvolvimento |
| `npm run build` | gera a versão de produção |
| `npm run start` | liga a versão de produção |
| `npm run lint` | confere o padrão do código |
| `npm run test:unit` | roda os testes automáticos |

---

## Variáveis de configuração

Ficam no `.env.local`, que **nunca** vai para o git. O modelo completo, comentado, está em [`.env.local.example`](.env.local.example).

| Grupo | Variáveis | Obrigatório? |
|---|---|:---:|
| 🗄️ Supabase | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | ✅ |
| 🌐 App | `CRON_SECRET` e `NEXT_PUBLIC_APP_URL` (na Vercel, opcional: sem ele vale o domínio de produção) | ✅ |
| 💳 Stripe | `STRIPE_SECRET_KEY`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRO_PRICE_ID` | para cobrar |
| 📱 WhatsApp por QR code | `WAHA_API_URL`, `WAHA_API_KEY`, `WAHA_WEBHOOK_HMAC_KEY` | para o WhatsApp |
| 📣 Meta Ads | `META_ADS_TOKEN_KEY` (32 bytes em base64: `openssl rand -base64 32`) | para o Meta Ads |
| 🚦 Limite de acessos | `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | opcional (sem ele, o limite vale por servidor) |
| 📸 Instagram / WhatsApp oficial | `INSTAGRAM_*`, `WHATSAPP_CLOUD_*` | ainda "Em breve" |

---

## Publicar numa VM (produção atual)

A produção roda numa VM própria com Docker, atrás do Caddy que já publica os outros sites da máquina. O `Dockerfile` gera o pacote enxuto do Next (`output: 'standalone'`, ligado só quando `NEXT_OUTPUT_STANDALONE=1`; na Vercel nada muda).

1. **Arquivo de ambiente** de produção, fora do Git, com as variáveis da tabela acima. `NEXT_PUBLIC_APP_URL` = endereço final (entra no código do navegador na hora do build) e `WAHA_API_URL=http://wenorth-waha:3000`.
2. **Imagem:** `docker build --no-cache-filter build --secret id=env,src=.env.producao -t wenorth-crm .` (as variáveis não ficam gravadas na imagem). O `--no-cache-filter build` refaz sempre o `npm run build`: sem ele, se só o arquivo de ambiente mudou (um endereço novo, por exemplo), o Docker reaproveita a montagem anterior com os valores antigos.
3. **Na VM**, um `docker compose` com dois serviços:
   - `app` (contêiner `wenorth-app`), com a imagem acima e o mesmo arquivo de ambiente;
   - `waha` (contêiner `wenorth-waha`, imagem `devlikeapro/waha:gows-2026.11.1`), só na rede interna, sem porta aberta, com `WAHA_API_KEY` e `WHATSAPP_HOOK_HMAC_KEY` iguais às do app e `WHATSAPP_HOOK_URL=http://wenorth-app:3000/api/webhooks/waha`. A pasta `dados/sessions` guarda o WhatsApp conectado: faça backup dela.
4. **Caddy:** um site `SEU-ENDERECO { reverse_proxy wenorth-app:3000 }`, com o app na mesma rede do Caddy. O certificado HTTPS sai sozinho.
5. **Supabase:** Site URL, Redirect URLs e Vault como no passo 4 da Vercel, logo abaixo (`app_base_url` = endereço, `vercel_cron_secret` = o `CRON_SECRET` da produção).

Na VM não há os limites da Vercel (4,5 MB e 300 s), mas o app continua dentro deles.

## Publicar na Vercel

O repositório já vem preparado: Node 22 (`package.json`) e funções em Montreal, `yul1`, perto do banco (`vercel.json`). Nada muda nos comandos de build.

1. **Plano:** use o **Pro**. Os termos da Vercel só permitem o Hobby para uso pessoal e não comercial, e o Hobby pode ser pausado ao passar da cota.
2. **Importar** o repositório na Vercel (o Next.js é detectado sozinho).
3. **Variáveis** (Settings → Environment Variables → Production): as da tabela acima. Use o **mesmo** `META_ADS_TOKEN_KEY` de antes, senão o token do Meta Ads já guardado não abre. `NEXT_PUBLIC_APP_URL` só se usar domínio próprio, e depois de mudá-lo faça um novo deploy.
4. **Depois do primeiro deploy**, com o endereço do site em mãos:
   - Supabase → Authentication → URL Configuration: **Site URL** = endereço do site e, em **Redirect URLs**, `https://SEU-ENDERECO/**`. Os links dos e-mails usam o Site URL.
   - Supabase → Authentication → Emails → Templates: cole os modelos em português de `supabase/templates` (Confirm signup = `confirmation.html`, Reset password = `recovery.html`, Change email address = `email_change.html`, Magic link = `magic_link.html`). Com eles o link abre em qualquer aparelho.
   - E-mails de conta (confirmar cadastro, recuperar senha, trocar e-mail) saem pelo Supabase Auth com o **Resend como SMTP**: Authentication → SMTP Settings com host `smtp.resend.com`, porta `465`, usuário `resend`, senha = chave da API do Resend e remetente num domínio verificado no Resend (ex.: `nao-responda@seudominio.com.br`). O app não usa a chave do Resend: ela fica só no Supabase. Deixe *Confirm email* ligado (Authentication → Sign In / Providers → Email). Sem SMTP próprio, o Supabase só entrega para quem é da equipe do projeto e no máximo 2 e-mails por hora.
   - Tarefas automáticas (lembretes, WhatsApp, Meta Ads): quem dispara é o `pg_cron` do Supabase. Grave no Vault o endereço e o mesmo `CRON_SECRET`:
     ```sql
     select vault.create_secret('https://SEU-ENDERECO', 'app_base_url');
     select vault.create_secret('<o mesmo CRON_SECRET da Vercel>', 'vercel_cron_secret');
     ```
   - Stripe: webhook para `https://SEU-ENDERECO/api/webhooks/stripe`.
   - WhatsApp por QR code: o WAHA precisa de um endereço público com HTTPS (`WAHA_API_URL`) e de saber para onde mandar as mensagens: `WHATSAPP_HOOK_URL=https://SEU-ENDERECO/api/webhooks/waha`, configurado no próprio WAHA.

**Limites que o app já respeita** (a Vercel recusa requisições e respostas acima de ~4,5 MB e encerra funções após 300 s):

| O quê | Como fica |
|---|---|
| Anexos do WhatsApp | até 25 MB; o arquivo vai do navegador direto para o Storage |
| Abrir mídia acima de 4 MB | link temporário do Storage (vídeo avança normalmente) |
| Exportar leads | em partes de 5.000, até 50.000 por arquivo |
| Importar leads | até 500 por arquivo de no máximo 5 MB |

---

## Banco de dados

O banco é um **Postgres no Supabase**. Toda a estrutura está em [`supabase/migrations/`](supabase/migrations): são 60 arquivos SQL aplicados em ordem.

```mermaid
erDiagram
    WORKSPACES ||--o{ WORKSPACE_MEMBERS : "tem"
    WORKSPACES ||--o{ PIPELINES : "tem"
    PIPELINES ||--o{ PIPELINE_STAGES : "etapas"
    PIPELINE_STAGES ||--o{ DEALS : "negócios"
    WORKSPACES ||--o{ LEADS : "tem"
    LEADS ||--o{ DEALS : "gera"
    LEADS ||--o{ ACTIVITIES : "linha do tempo"
    DEALS ||--o{ DEAL_ACTIVITIES : "tarefas"
    WORKSPACES ||--o{ CHANNEL_CONNECTIONS : "canais"
    CHANNEL_CONNECTIONS ||--o{ CONVERSATIONS : "conversas"
    CONVERSATIONS ||--o{ MESSAGES : "mensagens"
    WORKSPACES ||--o{ META_ADS_INSIGHTS_DAILY : "resultados Meta"
```

- **Isolamento:** toda tabela tem regras de acesso (RLS). Quem não é membro do workspace não lê nem escreve nada dele. A única exceção é o [login mestre](#login-mestre), na conta em que ele entrou.
- **Agendamentos:** o `pg_cron` dispara lembretes de atividades, a sincronização do WhatsApp e a do Meta Ads (de hora em hora).
- **Tempo real:** conversas e mensagens chegam na tela sem recarregar (Supabase Realtime).

---

## Integrações

<details>
<summary><b>📱 WhatsApp por QR code (WAHA)</b></summary>

<br/>

O WhatsApp do cliente é conectado lendo um QR code, como no WhatsApp Web, através de um servidor [WAHA](https://waha.devlike.pro/) próprio. A pasta [`infra/waha`](infra/waha) tem tudo para subir esse servidor e explica cada passo.

- Conversa nova cria o lead e o negócio no funil e na etapa que você escolher em **Configurações → Canais**.
- Os avisos do WAHA chegam assinados (HMAC). Aviso sem assinatura válida é recusado.

</details>

<details>
<summary><b>📣 Meta Ads</b></summary>

<br/>

1. No Gerenciador de Negócios da Meta, crie um **usuário do sistema** e dê a ele acesso às contas de anúncio.
2. Gere um token com a permissão `ads_read`.
3. Cole o token em **Configurações → Meta Ads** e escolha as contas.

O CRM busca os resultados por campanha e dia (investimento, impressões, cliques, leads, conversas e compras). Ele liga cada campanha às vendas do CRM pelo `utm_campaign`, e é assim que o painel mostra o **retorno real** de cada campanha. Use nos anúncios `utm_campaign={{campaign.id}}`.

</details>

<details>
<summary><b>🧾 Formulários e webhooks</b></summary>

<br/>

Em **Configurações → Desenvolvedores** você cria um endereço de entrada. Ele aceita **qualquer** formulário (JSON ou formulário comum, do Typeform, do Google Forms e dos Lead Ads da Meta), guarda todas as respostas e cria o lead.

**De onde a pessoa veio.** Mande junto com as respostas, com estes nomes:

| O que é | Nomes aceitos |
|---|---|
| Página do cadastro | `page_url` (ou `url` / `pagina`, só se for um endereço `http…`) |
| UTMs | `utm_source`, `utm_medium`, `utm_campaign`, `utm_term`, `utm_content`, `utm_placement` (ou `placement`), `utm_track` |
| Cliques de anúncio | `gclid`, `gbraid`, `wbraid` (Google) e `fbclid` (Meta) |
| Outros dados do anúncio | qualquer outro `utm_*`, `campaign_id`, `adset_name`, `ad_name`, `site_source_name` etc. (até 30, guardados à parte) |

**Histórico de cadastros.** Cada envio fica guardado para sempre, com data e hora, página, todas as UTMs e **todas as respostas**. Se a mesma pessoa (mesmo e-mail ou telefone) se cadastrar de novo, o lead não se repete: o novo cadastro entra no histórico. Na ficha do lead, a aba **Histórico** mostra um cartão por cadastro, e a aba **Contato** mostra a origem do cadastro mais recente que trouxe página ou UTM.

**Pontuação do lead (0 a 100).** Fica no topo da aba Contato, com a explicação de cada ponto:

- Perfil, até 40: e-mail, telefone ou WhatsApp, empresa e cargo, 10 cada.
- Interesse, até 60: primeiro cadastro 20, cada cadastro a mais 10 (até 20), veio de anúncio 10, cadastro nos últimos 7 dias 10. O interesse cai pela metade a cada 90 dias sem cadastro novo.
- Frio até 39, morno de 40 a 69, quente a partir de 70.

Também dá para criar chaves de API e webhooks de saída, para avisar outros sistemas quando algo muda no CRM.

</details>

<details>
<summary><b>💳 Stripe</b></summary>

<br/>

O upgrade para o Pro usa o Stripe Checkout. Um webhook do Stripe liga e desliga o plano sozinho, e o cliente administra a assinatura no portal do Stripe.

</details>

---

## Pastas do projeto

```text
crm-wenorth/
├── app/
│   ├── (landing)/      → site público: início, preços, privacidade
│   ├── (auth)/         → entrar, cadastro, senha, convite, boas-vindas
│   ├── (app)/          → o CRM: dashboard, inbox, leads, pipeline, calendar, settings
│   ├── (platform)/     → painel do login mestre
│   ├── (developers)/   → documentação da API
│   └── api/            → webhooks (WhatsApp, Stripe, formulários), cron e API pública
├── components/         → peças de tela por área (pipeline, dashboard, inbox, settings…)
├── lib/                → regras de negócio, Supabase, WAHA, Meta Ads, Stripe
├── supabase/migrations → estrutura do banco (SQL)
├── infra/waha          → servidor do WhatsApp por QR code
├── tests/unit          → testes automáticos
├── types/              → tipos do banco
└── docs/               → documentação e as imagens deste README
```

---

## Testes e qualidade

```bash
npm run test:unit      # testes automáticos (cálculos do painel, Meta Ads, formulários…)
npx tsc --noEmit       # confere os tipos do TypeScript
npm run lint           # confere o padrão do código
```

- TypeScript em modo estrito.
- Os testes cobrem as contas do painel, a leitura de formulários de qualquer formato, a cifra do token da Meta e os cálculos de atendimento.

---

<div align="center">

Feito com 💚 pela **WeNorth**

</div>
