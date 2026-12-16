import type { Metadata } from 'next'

const TITLE = 'WeNorth CRM — funil de vendas, leads e conversas em um só lugar'
const DESCRIPTION =
  'CRM para pequenas e médias empresas: funil de vendas em Kanban, cadastro de leads, calendário de atividades, painel de resultados e caixa de conversas do WhatsApp e do Instagram. Plano gratuito para começar.'

// "absolute" evita o sufixo "· WeNorth CRM" na página inicial; o modelo (template) é repetido aqui
// porque o título absoluto deste layout apaga o do layout raiz, e as páginas internas
// (privacidade, exclusão de dados) precisam do mesmo sufixo das demais telas.
export const metadata: Metadata = {
  title: { absolute: TITLE, template: '%s · WeNorth CRM' },
  description: DESCRIPTION,
  openGraph: {
    title: TITLE,
    description: DESCRIPTION,
    type: 'website',
    siteName: 'WeNorth CRM',
    locale: 'pt_BR',
  },
}

export default function LandingLayout({ children }: { children: React.ReactNode }) {
  // O site público fica sempre escuro, mesmo para quem usa o tema claro no CRM.
  return <div className="force-dark min-h-screen bg-background text-foreground">{children}</div>
}
