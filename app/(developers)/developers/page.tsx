import Link from 'next/link'
import { ArrowRight, Key, Webhook, ArrowUpRight, BookOpen } from 'lucide-react'
import { CodeBlock } from '@/components/docs/CodeBlock'

export const metadata = { title: 'Desenvolvedores' }

export default function DevelopersHomePage() {
  return (
    <div className="max-w-3xl space-y-10">
      <div>
        <h1 className="text-3xl font-bold text-foreground">WeNorth CRM API</h1>
        <p className="mt-3 text-base text-muted-foreground leading-relaxed">
          Integre o WeNorth CRM a outros sistemas pela API REST. Capture leads de landing pages,
          automatize o funil de vendas e sincronize dados com ferramentas como Zapier, Make e n8n.
        </p>
        <div className="mt-4 inline-flex max-w-full flex-wrap items-center gap-2 rounded-lg border border-border/40 bg-muted/5 px-4 py-2">
          <span className="text-xs font-medium text-muted-foreground">Endereço base</span>
          <code className="break-all text-xs font-mono text-foreground">https://seu-app.com/api/v1</code>
        </div>
      </div>

      {/* Quick start */}
      <div>
        <h2 className="mb-4 text-lg font-semibold text-foreground">Início rápido</h2>
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            1. Um administrador do workspace cria um token em{' '}
            <Link href="/settings/developers" className="text-brand-light hover:underline">
              Configurações → Desenvolvedores
            </Link>
            .
          </p>
          <p className="text-sm text-muted-foreground">2. Faça a primeira chamada (escopo account:read):</p>
          <CodeBlock
            language="bash"
            code={`curl https://seu-app.com/api/v1/account \\
  -H "Authorization: Bearer pf_sua_chave_aqui"`}
          />
          <p className="text-sm text-muted-foreground">3. Resposta esperada:</p>
          <CodeBlock
            language="json"
            code={`{
  "data": {
    "id": "7f0c2a7e-5b1d-4c3e-9a51-2d6f1e0b9c44",
    "name": "Minha Empresa",
    "slug": "minha-empresa",
    "plan": "pro",
    "timezone": "America/Sao_Paulo",
    "currency": "BRL",
    "created_at": "2026-05-18T12:00:00.000Z",
    "member_count": 3
  }
}`}
          />
        </div>
      </div>

      {/* Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {[
          {
            icon: Key,
            title: 'Autenticação',
            desc: 'Tokens Bearer com escopos por recurso.',
            href: '/developers/docs/authentication',
          },
          {
            icon: ArrowUpRight,
            title: 'Captura de leads',
            desc: 'Recebe leads de formulários sem criar duplicados.',
            href: '/developers/docs/inbound-leads',
          },
          {
            icon: Webhook,
            title: 'Webhooks de saída',
            desc: 'Receba os eventos do CRM no seu sistema.',
            href: '/developers/docs/webhooks',
          },
          {
            icon: BookOpen,
            title: 'Referência da API',
            desc: 'Todos os endpoints, parâmetros e respostas.',
            href: '/developers/reference',
          },
        ].map(({ icon: Icon, title, desc, href }) => (
          <Link
            key={href}
            href={href}
            className="group flex flex-col gap-3 rounded-xl border border-border/30 p-5 hover:border-brand-light/30 hover:bg-brand-light/5 transition-colors"
          >
            <div className="flex items-center justify-between">
              <div className="rounded-lg bg-brand-light/10 p-2">
                <Icon className="h-4 w-4 text-brand-light" />
              </div>
              <ArrowRight className="h-4 w-4 text-muted-foreground/60 group-hover:text-brand-light transition-colors" />
            </div>
            <div>
              <p className="font-semibold text-sm text-foreground">{title}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">{desc}</p>
            </div>
          </Link>
        ))}
      </div>
    </div>
  )
}
