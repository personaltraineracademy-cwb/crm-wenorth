import Link from 'next/link'
import { notFound } from 'next/navigation'
import { CodeBlock } from '@/components/docs/CodeBlock'
import { DOC_PAGES } from '@/lib/docs/content-map'
import { DEFAULT_PAGE_LIMIT, MAX_PAGE, MAX_PAGE_LIMIT } from '@/lib/api/pagination'
import { INBOUND_RATE_LIMIT, TOKEN_RATE_LIMIT } from '@/lib/api/rate-limit'
import { ALL_SCOPES, SCOPE_LABELS } from '@/lib/api/scopes'
import { ALL_WEBHOOK_EVENTS, WEBHOOK_EVENT_LABELS } from '@/lib/webhooks/events'
import { AUTO_DISABLE_AFTER_FAILURES } from '@/lib/webhooks/dispatcher'

export async function generateStaticParams() {
  return Object.keys(DOC_PAGES).map((slug) => ({ slug }))
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const page = DOC_PAGES[slug]
  if (!page) return {}
  return { title: page.title, description: page.description }
}

export default async function DocPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const page = DOC_PAGES[slug]
  if (!page) notFound()

  return (
    <div className="max-w-3xl">
      <h1 className="mb-2 text-2xl font-bold text-foreground">{page.title}</h1>
      <p className="mb-8 text-sm text-muted-foreground">{page.description}</p>
      <DocContent slug={slug} />
    </div>
  )
}

function DocContent({ slug }: { slug: string }) {
  switch (slug) {
    case 'authentication': return <AuthDoc />
    case 'api-tokens': return <ApiTokensDoc />
    case 'scopes': return <ScopesDoc />
    case 'pagination': return <PaginationDoc />
    case 'filtering': return <FilteringDoc />
    case 'errors': return <ErrorsDoc />
    case 'rate-limits': return <RateLimitsDoc />
    case 'webhooks': return <WebhooksDoc />
    case 'inbound-leads': return <InboundLeadsDoc />
    case 'examples': return <ExamplesDoc />
    default: return null
  }
}

// ── Peças ────────────────────────────────────────────────────────────────────

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-8">
      <h2 className="mb-3 text-base font-semibold text-foreground">{title}</h2>
      {children}
    </section>
  )
}

function P({ children }: { children: React.ReactNode }) {
  return <p className="mb-3 text-sm leading-relaxed text-muted-foreground">{children}</p>
}

function C({ children }: { children: React.ReactNode }) {
  return <code className="rounded bg-muted/20 px-1 py-0.5 font-mono text-xs">{children}</code>
}

function Bullets({ items }: { items: React.ReactNode[] }) {
  return (
    <ul className="mb-3 list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
      {items.map((item, i) => <li key={i}>{item}</li>)}
    </ul>
  )
}

/** Tabela que rola na horizontal em telas estreitas. */
function Table({ head, rows, codeColumns = [0] }: { head: string[]; rows: React.ReactNode[][]; codeColumns?: number[] }) {
  return (
    <div className="mb-3 overflow-x-auto rounded-xl border border-border/30">
      <table className="w-full min-w-[28rem] text-sm">
        <thead>
          <tr className="border-b border-border/30 bg-muted/5">
            {head.map((h) => <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-muted-foreground">{h}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} className={i > 0 ? 'border-t border-border/20' : ''}>
              {row.map((cell, j) => (
                <td key={j} className="px-4 py-3 align-top text-xs text-muted-foreground">
                  {codeColumns.includes(j) && typeof cell === 'string'
                    ? <code className="font-mono text-xs text-brand-light">{cell}</code>
                    : cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// ── Páginas ──────────────────────────────────────────────────────────────────

function AuthDoc() {
  return (
    <>
      <Section title="Token Bearer">
        <P>Toda requisição precisa do cabeçalho <C>Authorization</C> com um token válido. Cada token pertence a um workspace e só enxerga os dados dele.</P>
        <CodeBlock language="bash" code={`curl https://seu-app.com/api/v1/account \\
  -H "Authorization: Bearer pf_sua_chave_aqui"`} />
      </Section>
      <Section title="Formato do token">
        <P>Os tokens começam com <C>pf_</C>, seguidos de 43 caracteres. No banco fica só o hash SHA-256: o token aparece uma única vez, na criação. Guarde-o num cofre de segredos ou numa variável de ambiente.</P>
      </Section>
      <Section title="Quando o token é recusado (401)">
        <Bullets items={[
          'Cabeçalho ausente ou mal formado.',
          'Token revogado ou excluído.',
          'Token vencido (a validade termina no fim do dia escolhido, no fuso do workspace).',
          'Quem criou o token saiu do workspace ou deixou de ser administrador.',
        ]} />
        <CodeBlock language="json" code={`// 401
{ "error": { "code": "UNAUTHORIZED", "message": "Token inválido, vencido, revogado ou ausente." } }

// 403
{ "error": { "code": "SCOPE_INSUFFICIENT", "message": "Este token não tem permissão para esta operação. Escopo necessário: contacts:read." } }`} />
      </Section>
    </>
  )
}

function ApiTokensDoc() {
  return (
    <>
      <Section title="Quem pode criar">
        <P>Só administradores do workspace criam, veem, revogam e excluem tokens, em <strong>Configurações → Desenvolvedores → Tokens de API</strong>. Membros veem a tela como “restrita a administradores”.</P>
      </Section>
      <Section title="Criando um token">
        <Bullets items={[
          'Dê um nome que identifique a integração.',
          'Marque só os escopos de que ela precisa.',
          'Validade opcional: o token vale até 23:59:59 do dia escolhido, no fuso do workspace. Não é possível escolher um dia que já passou.',
          'Copie o token na hora: ele não será mostrado de novo.',
        ]} />
      </Section>
      <Section title="Revogar ou excluir">
        <P>Revogar mantém o registro na lista (com a data) e o token para de funcionar na hora. Excluir apaga o registro. Nos dois casos, as chamadas passam a receber <C>401 UNAUTHORIZED</C>.</P>
      </Section>
      <Section title="Boas práticas">
        <Bullets items={[
          'Um token por integração.',
          'Só os escopos necessários.',
          'Validade para tokens temporários.',
          'Token em variável de ambiente, nunca no código ou no navegador.',
          'Revogue na hora um token que vazou.',
        ]} />
      </Section>
    </>
  )
}

function ScopesDoc() {
  return (
    <>
      <P>Cada rota exige um escopo; a <Link href="/developers/reference" className="text-brand-light hover:underline">referência</Link> mostra qual. A captura de leads (<C>POST /inbound/leads</C>) exige <C>contacts:write</C> e <C>deals:write</C>. Notas usam os escopos de negócios; etiquetas, os de contatos; campos personalizados, o escopo da entidade (contato, empresa ou negócio).</P>
      <Table head={['Escopo', 'Permite']} rows={ALL_SCOPES.map((s) => [s, SCOPE_LABELS[s]])} />
    </>
  )
}

function PaginationDoc() {
  return (
    <>
      <Section title="Parâmetros">
        <Table
          head={['Parâmetro', 'Padrão', 'Descrição']}
          rows={[
            ['page', '1', `Número da página, de 1 a ${MAX_PAGE.toLocaleString('pt-BR')}.`],
            ['limit', String(DEFAULT_PAGE_LIMIT), `Itens por página, de 1 a ${MAX_PAGE_LIMIT}.`],
          ]}
        />
        <P>Valores que não são números inteiros, ou fora da faixa, respondem <C>400 VALIDATION_ERROR</C>. Uma página depois da última devolve a lista vazia, com o total.</P>
      </Section>
      <Section title="Resposta">
        <CodeBlock language="json" code={`{
  "data": [ ... ],
  "pagination": {
    "page": 1,
    "limit": 50,
    "total": 234,
    "has_more": true
  }
}`} />
        <P>Para ler tudo, peça a próxima página enquanto <C>has_more</C> for <C>true</C>.</P>
      </Section>
    </>
  )
}

function FilteringDoc() {
  return (
    <>
      <Section title="Filtros por recurso">
        <Table
          head={['Rota', 'Filtros']}
          rows={[
            ['GET /contacts', 'query (nome), email (exato), phone (só dígitos), status, owner_id, company_id, sort'],
            ['GET /companies', 'query (nome), sort'],
            ['GET /deals', 'query (título), pipeline_id, stage_id, contact_id, company_id, owner_id, status, temperature, sort'],
            ['GET /activities', 'deal_id, completed (true ou false)'],
            ['GET /notes', 'deal_id (obrigatório)'],
            ['GET /custom-fields', 'entity_type (contact, company ou deal)'],
          ]}
        />
        <P>Ids precisam ser UUID; valores fora da lista aceita respondem 400 com os valores válidos. A busca aceita até 100 caracteres e não diferencia maiúsculas.</P>
      </Section>
      <Section title="Ordenação">
        <P>Use <C>sort=campo</C> para crescente e <C>sort=-campo</C> para decrescente. Os campos aceitos de cada rota estão na <Link href="/developers/reference" className="text-brand-light hover:underline">referência</Link>. O padrão é <C>-created_at</C>.</P>
        <CodeBlock language="bash" code={`# Contatos novos de um responsável, por nome
GET /api/v1/contacts?status=new&owner_id=UUID&sort=name

# Negócios ganhos de um funil, do fechamento mais recente para o mais antigo
GET /api/v1/deals?pipeline_id=UUID&status=won&sort=-closed_at`} />
      </Section>
    </>
  )
}

function ErrorsDoc() {
  return (
    <>
      <Section title="Formato">
        <P>Todo erro tem o mesmo corpo. Em erros de validação, <C>details</C> lista cada campo com problema.</P>
        <CodeBlock language="json" code={`{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Dados inválidos. Confira os campos em details.",
    "details": [
      { "field": "email", "message": "E-mail inválido." }
    ]
  }
}`} />
      </Section>
      <Section title="Códigos">
        <Table
          head={['HTTP', 'Código', 'Quando acontece']}
          codeColumns={[1]}
          rows={[
            ['400', 'VALIDATION_ERROR', 'JSON inválido, campo com formato errado, campo desconhecido ou parâmetro fora da faixa.'],
            ['401', 'UNAUTHORIZED', 'Token ausente, inválido, vencido ou revogado.'],
            ['402', 'PLAN_LIMIT', 'Limite do plano atingido (por exemplo, leads no plano Free).'],
            ['403', 'SCOPE_INSUFFICIENT', 'O token não tem o escopo exigido.'],
            ['404', 'NOT_FOUND', 'O registro não existe neste workspace (ou o id não é um UUID).'],
            ['409', 'CONFLICT', 'Registro repetido (ex.: etiqueta com o mesmo nome) ou em uso (ex.: funil com negócios).'],
            ['413', 'PAYLOAD_TOO_LARGE', 'Corpo maior que 100 KB.'],
            ['422', 'UNPROCESSABLE', 'Um id informado não existe neste workspace, ou uma regra recusou o valor (ex.: etapa de outro funil).'],
            ['429', 'RATE_LIMITED', 'Muitas requisições. Espere os segundos do cabeçalho Retry-After.'],
            ['500', 'INTERNAL_ERROR', 'Erro inesperado. Tente de novo; se continuar, fale com o suporte.'],
          ]}
        />
      </Section>
    </>
  )
}

function RateLimitsDoc() {
  const perSecond = TOKEN_RATE_LIMIT.limit
  return (
    <>
      <Section title="Limites">
        <Table
          head={['Onde', 'Limite']}
          codeColumns={[]}
          rows={[
            ['API com token', `${perSecond} requisições por segundo, por token`],
            ['Webhook de entrada', `${INBOUND_RATE_LIMIT.limit} requisições por minuto por chave e IP, e ${INBOUND_RATE_LIMIT.limit * 10} por minuto por chave`],
          ]}
        />
        <P>Acima do limite, a resposta é <C>429 RATE_LIMITED</C> com o cabeçalho <C>Retry-After</C> (em segundos).</P>
      </Section>
      <Section title="Tentar de novo">
        <CodeBlock language="javascript" code={`async function fetchComRetry(url, options, tentativas = 3) {
  for (let i = 0; i < tentativas; i++) {
    const res = await fetch(url, options)
    if (res.status !== 429) return res
    const espera = Number(res.headers.get('Retry-After') ?? 1)
    await new Promise((r) => setTimeout(r, espera * 1000))
  }
  throw new Error('Limite de requisições excedido')
}`} />
      </Section>
    </>
  )
}

function WebhooksDoc() {
  return (
    <>
      <Section title="Configuração">
        <P>Um administrador cria o webhook em <strong>Configurações → Desenvolvedores → Webhooks de saída</strong> (ou pela API, com <C>webhooks:write</C>). O segredo de assinatura aparece uma única vez, na criação.</P>
        <Bullets items={[
          'A URL precisa ser https e apontar para um endereço público. Endereços internos (localhost, 10.x, 192.168.x, 169.254.x etc.) são recusados no cadastro e em cada envio.',
          'Redirecionamentos não são seguidos: responda direto na URL cadastrada.',
          'Tempo limite de 10 segundos por envio. Responda 2xx logo e processe depois.',
          'Falhou? Nova tentativa depois de 5 s e de 30 s. Respostas 4xx (exceto 408 e 429) não são repetidas.',
          `Depois de ${AUTO_DISABLE_AFTER_FAILURES} envios seguidos com falha, o webhook é desativado e a tela mostra o motivo. Reative quando corrigir.`,
          'O botão “Testar” envia o evento test com as mesmas regras.',
        ]} />
      </Section>
      <Section title="O que chega">
        <CodeBlock language="http" code={`POST https://seu-sistema.com/webhook
Content-Type: application/json
X-CRM-Event: deal.won
X-CRM-Delivery-ID: 3b6e1f0a-...
X-CRM-Signature: sha256=5d41402abc4b2a76b9719d911017c592...

{
  "id": "3b6e1f0a-...",
  "event": "deal.won",
  "created_at": "2026-12-08T14:03:12.000Z",
  "data": { "id": "uuid-do-negocio" }
}`} />
      </Section>
      <Section title="Conferindo a assinatura">
        <P>A assinatura é o HMAC-SHA256 do corpo exato recebido, com o segredo do webhook. Compare em tempo constante.</P>
        <CodeBlock language="javascript" code={`import { createHmac, timingSafeEqual } from 'crypto'

function assinaturaValida(corpoBruto, assinatura, segredo) {
  const esperada = 'sha256=' + createHmac('sha256', segredo).update(corpoBruto).digest('hex')
  const a = Buffer.from(esperada)
  const b = Buffer.from(assinatura ?? '')
  return a.length === b.length && timingSafeEqual(a, b)
}

app.post('/webhook', express.raw({ type: 'application/json' }), (req, res) => {
  if (!assinaturaValida(req.body, req.get('X-CRM-Signature'), process.env.WENORTH_WEBHOOK_SECRET)) {
    return res.status(401).send('assinatura inválida')
  }
  const { event, data } = JSON.parse(req.body.toString('utf8'))
  res.sendStatus(200)
  // processe o evento depois de responder
})`} />
      </Section>
      <Section title="Eventos">
        <Table head={['Evento', 'Quando']} rows={ALL_WEBHOOK_EVENTS.map((e) => [e, WEBHOOK_EVENT_LABELS[e]])} />
        <P>Mudanças feitas pela tela e pela API disparam os mesmos eventos.</P>
      </Section>
    </>
  )
}

function InboundLeadsDoc() {
  return (
    <>
      <Section title="Com token: POST /inbound/leads">
        <P>Exige os escopos <C>contacts:write</C> e <C>deals:write</C>. Informe e-mail ou telefone.</P>
        <CodeBlock language="bash" code={`curl -X POST https://seu-app.com/api/v1/inbound/leads \\
  -H "Authorization: Bearer pf_sua_chave" \\
  -H "Content-Type: application/json" \\
  -d '{
    "name": "João Silva",
    "email": "joao@empresa.com",
    "phone": "(11) 99999-9999",
    "company_name": "Empresa LTDA",
    "pipeline_id": "UUID-DO-FUNIL",
    "estimated_value": "1.500,00",
    "source": "Formulário do site",
    "tags": ["site", "orgânico"]
  }'`} />
        <Bullets items={[
          <>Sem <C>stage_id</C>, o negócio entra na primeira etapa aberta do funil. A etapa precisa ser do funil informado.</>,
          <>Sem <C>owner_id</C>, o responsável é o dono do workspace. O responsável precisa ser membro.</>,
          'Etiquetas que não existem são criadas; as que já existem (sem diferenciar maiúsculas) são reaproveitadas.',
          'No plano Free, um lead novo além do limite responde 402.',
        ]} />
      </Section>
      <Section title="Sem duplicar">
        <P>O contato é procurado pelo <strong>e-mail</strong> (sem diferenciar maiúsculas) e, se não houver, pelo <strong>telefone</strong> (só os dígitos). Achando, completa os campos vazios. Se já existe um negócio aberto desse contato no funil, ele é reaproveitado. Enviar o mesmo lead duas vezes não cria duplicados.</P>
        <P>A resposta é <C>201</C> quando cria contato e negócio novos e <C>200</C> nos outros casos:</P>
        <CodeBlock language="json" code={`{
  "data": {
    "action": "contact_existing_deal_created",
    "contact_id": "uuid",
    "deal_id": "uuid",
    "company_id": "uuid",
    "dedup_info": { "contact_was_existing": true, "deal_was_existing": false, "matched_by": "email" }
  }
}`} />
        <Table
          head={['action', 'Significado']}
          rows={[
            ['contact_created_deal_created', 'Contato e negócio novos.'],
            ['contact_updated_deal_created', 'Contato existente completado; negócio novo.'],
            ['contact_existing_deal_created', 'Contato existente sem mudanças; negócio novo.'],
            ['contact_updated_deal_existing', 'Contato completado; negócio aberto já existia.'],
            ['contact_existing_deal_existing', 'Nada mudou: contato e negócio já existiam.'],
          ]}
        />
      </Section>
      <Section title="Sem token: webhook de entrada (qualquer formulário)">
        <P>Um administrador cria a URL em <strong>Configurações → Desenvolvedores → Webhooks de entrada</strong>, escolhendo funil, etapa inicial, responsável e etiquetas. A chave na URL autentica: trate-a como senha e gere uma nova se vazar. Todo envio a um webhook ativo é guardado por inteiro e aparece em “Últimos envios”.</P>
        <CodeBlock language="bash" code={`curl -X POST https://seu-app.com/api/v1/inbound/webhooks/SUA_CHAVE \\
  -H "Content-Type: application/json" \\
  -d '{ "nome": "João Silva", "email": "joao@empresa.com", "mensagem": "Quero uma proposta", "utm_source": "google" }'`} />
        <P>Formulário HTML, sem JavaScript:</P>
        <CodeBlock language="html" code={`<form action="https://seu-app.com/api/v1/inbound/webhooks/SUA_CHAVE" method="POST">
  <input name="nome" required>
  <input name="email" type="email">
  <input name="telefone">
  <input type="hidden" name="_redirect" value="https://seusite.com/obrigado">
  <button type="submit">Enviar</button>
</form>`} />
        <Table
          head={['Formato aceito', 'Observação']}
          rows={[
            ['application/json', 'Objeto, ou lista com um objeto.'],
            ['application/x-www-form-urlencoded', 'Formulário HTML comum; campos como a[b] e a[] são lidos.'],
            ['multipart/form-data', 'Só os campos de texto. Arquivos não são guardados; só o nome fica registrado.'],
            ['text/plain', 'Com JSON ou com campos urlencoded dentro.'],
          ]}
        />
        <P>Também são reconhecidos, sem configuração, os envios do Meta Lead Ads (<C>field_data</C>), Typeform, Elementor/WordPress, Tally e Google Forms (por Apps Script, com <C>{`{ "Pergunta": "Resposta" }`}</C> ou <C>responses</C>). Objetos dentro de objetos viram chaves com ponto (<C>contato.nome</C>) e listas viram “a, b”.</P>
      </Section>
      <Section title="O que acontece com cada envio">
        <Bullets items={[
          <>O WeNorth CRM reconhece pelo nome do campo (sem diferenciar maiúsculas, acentos, espaços, “_” ou “-”): nome, e-mail, telefone/celular/whatsapp, empresa, cargo, valor, produto e mensagem/observações. Nome e sobrenome separados se juntam. O mapeamento do webhook (“Campos”) vale mais que o reconhecimento automático e também pode apontar para um campo personalizado.</>,
          <>Com e-mail ou telefone: o contato é procurado, completado ou criado, e o negócio é criado ou reaproveitado, como no endpoint com token.</>,
          <>Só com nome: o contato e o negócio são criados (sem e-mail nem telefone não há como reconhecer a mesma pessoa de novo).</>,
          <>Sem nome, mas com e-mail ou telefone: o nome do contato passa a ser o e-mail ou o telefone.</>,
          <>Sem nome, e-mail nem telefone: nenhum lead é criado; o envio fica guardado com o status “sem contato” e a resposta é <C>202</C>.</>,
          <>Todas as respostas vão para uma nota do negócio (“Respostas do formulário …”), junto com UTMs (<C>utm_source</C>, <C>utm_medium</C>, <C>utm_campaign</C>, <C>utm_term</C>, <C>utm_content</C>), <C>gclid</C>, <C>fbclid</C>, página e origem, vindos do corpo ou da URL do webhook.</>,
          <>Funil, etapa e responsável configurados no webhook valem mais que os do corpo. A origem (source) é o nome do webhook, e as etiquetas padrão são somadas às recebidas.</>,
          <>No plano Free, o lead novo além do limite não é criado: o envio fica guardado com o status “limite do plano” e a resposta é <C>402</C>.</>,
          <>O mesmo corpo recebido de novo em até 10 minutos (reenvio automático da ferramenta) não é guardado outra vez: a resposta repete o resultado anterior com <C>200</C>.</>,
          <>Os últimos 500 envios de cada webhook são mantidos.</>,
        ]} />
        <CodeBlock language="json" code={`{ "ok": true, "status": "lead_criado", "submission_id": "uuid", "contact_id": "uuid", "deal_id": "uuid" }`} />
        <Table
          head={['HTTP', 'status', 'Quando']}
          rows={[
            ['201', 'lead_criado', 'Contato e negócio novos.'],
            ['200', 'lead_existente', 'O contato já existia (ou reenvio do mesmo corpo).'],
            ['202', 'sem_contato', 'Guardado, mas sem nome, e-mail nem telefone.'],
            ['402', 'limite_do_plano', 'Limite de leads do plano; guardado sem criar lead.'],
            ['400 / 413', 'erro', 'Corpo ilegível ou maior que 100 KB; também guardado.'],
            ['404', '—', 'Chave inválida ou webhook desativado; nada é guardado.'],
          ]}
        />
      </Section>
      <Section title="Navegador e redirecionamento">
        <Bullets items={[
          <>Um <C>fetch</C> feito do navegador, de qualquer site, funciona: o servidor responde ao pré-voo (<C>OPTIONS</C>) e envia <C>Access-Control-Allow-Origin: *</C>. Nenhum cookie é usado.</>,
          <>Em formulário HTML (urlencoded ou multipart, com <C>Accept: text/html</C>), se o corpo ou a URL tiver <C>_redirect</C> com endereço http ou https (ou um caminho do seu site, como <C>/obrigado</C>), a resposta é <C>303</C> para ele. Sem <C>_redirect</C>, aparece uma página simples “Recebemos suas respostas”. O que foi enviado nunca é repetido na página.</>,
          <>O campo <C>_redirect</C> não é guardado como resposta.</>,
        ]} />
      </Section>
    </>
  )
}

function ExamplesDoc() {
  return (
    <>
      <Section title="JavaScript: criar contato">
        <CodeBlock language="javascript" code={`const res = await fetch('https://seu-app.com/api/v1/contacts', {
  method: 'POST',
  headers: {
    Authorization: \`Bearer \${process.env.WENORTH_TOKEN}\`,
    'Content-Type': 'application/json',
  },
  body: JSON.stringify({
    name: 'João Silva',
    email: 'joao@empresa.com',
    phone: '11999999999',
    status: 'new',
  }),
})

const body = await res.json()
if (!res.ok) throw new Error(\`\${body.error.code}: \${body.error.message}\`)
console.log('Contato criado:', body.data.id)`} />
      </Section>
      <Section title="JavaScript: criar e mover negócio">
        <CodeBlock language="javascript" code={`const headers = {
  Authorization: \`Bearer \${process.env.WENORTH_TOKEN}\`,
  'Content-Type': 'application/json',
}

// pipeline_id é obrigatório; sem stage_id, entra na primeira etapa aberta
const { data: deal } = await fetch('https://seu-app.com/api/v1/deals', {
  method: 'POST',
  headers,
  body: JSON.stringify({ title: 'Plano anual', pipeline_id: FUNIL_ID, contact_id: CONTATO_ID, value: 1500 }),
}).then((r) => r.json())

// Mover para a etapa de ganho: o status vira "won" e closed_at é preenchido
await fetch(\`https://seu-app.com/api/v1/deals/\${deal.id}\`, {
  method: 'PATCH',
  headers,
  body: JSON.stringify({ stage_id: ETAPA_GANHO_ID }),
})`} />
      </Section>
      <Section title="Python: listar todos os negócios abertos">
        <CodeBlock language="python" code={`import os
import requests

headers = {'Authorization': f"Bearer {os.environ['WENORTH_TOKEN']}"}
page, deals = 1, []
while True:
    resp = requests.get(
        'https://seu-app.com/api/v1/deals',
        params={'pipeline_id': 'UUID', 'status': 'open', 'page': page, 'limit': 250},
        headers=headers,
        timeout=30,
    )
    resp.raise_for_status()
    body = resp.json()
    deals += body['data']
    if not body['pagination']['has_more']:
        break
    page += 1

print(f'{len(deals)} negócios abertos')`} />
      </Section>
    </>
  )
}
