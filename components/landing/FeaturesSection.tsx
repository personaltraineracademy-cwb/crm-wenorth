import { Kanban, Users, BarChart3, CalendarDays, MessageSquare, Plug } from 'lucide-react'

// Cada item descreve algo que já existe no aplicativo (app/(app)): funil, leads,
// painel, calendário, caixa de conversas e configurações de equipe/API.
const features = [
  {
    icon: Kanban,
    title: 'Funil de vendas em Kanban',
    description:
      'Arraste cada negócio entre as etapas e veja em que ponto cada venda está. Crie mais de um funil e ajuste etapas e cores ao seu processo.',
  },
  {
    icon: Users,
    title: 'Leads e contatos',
    description:
      'Cadastre leads com empresa, cargo e telefone, busque e filtre por status ou responsável, use etiquetas e campos personalizados e importe ou exporte sua base em CSV.',
  },
  {
    icon: BarChart3,
    title: 'Painel de resultados',
    description:
      'Acompanhe leads, negócios abertos, valor em andamento e taxa de conversão, filtre por período e defina metas para o time.',
  },
  {
    icon: CalendarDays,
    title: 'Atividades e calendário',
    description:
      'Registre ligações, e-mails, reuniões e notas em cada negócio, agende com data e lembrete e veja tudo no calendário.',
  },
  {
    icon: MessageSquare,
    title: 'Caixa de conversas',
    description:
      'Conecte o WhatsApp e o Instagram da empresa, responda as mensagens dentro do CRM e vincule cada conversa a um lead.',
  },
  {
    icon: Plug,
    title: 'Equipe, empresas e API',
    description:
      'Convide pessoas por e-mail como Admin ou Membro, mantenha cada empresa em um workspace separado e integre outros sistemas por API e webhooks.',
  },
]

export function FeaturesSection() {
  return (
    <section id="features" className="relative scroll-mt-16 bg-bunker py-20 sm:py-28">
      {/* Brilho de fundo */}
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_70%_40%_at_50%_50%,rgba(76,195,151,0.05),transparent_70%)]" />

      <div className="relative mx-auto max-w-6xl px-4 sm:px-6">
        {/* Cabeçalho da seção */}
        <div className="landing-fade-up mb-12 text-center sm:mb-16">
          <p className="mb-3 text-xs font-semibold uppercase tracking-[0.2em] text-brand-light">
            Funcionalidades
          </p>
          <h2 className="text-[clamp(1.8rem,4vw,3rem)] font-extrabold leading-tight tracking-tight text-white">
            Tudo que seu time precisa.{' '}
            <span className="text-white/60">Nada que não precisa.</span>
          </h2>
          <p className="mx-auto mt-4 max-w-lg text-base text-white/70">
            Feito para quem vende e quer mais organização, com menos burocracia.
          </p>
        </div>

        {/* Cartões */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {features.map((feature, i) => {
            const Icon = feature.icon
            return (
              <div
                key={feature.title}
                className="landing-fade-up group relative overflow-hidden rounded-2xl border border-white/[0.08] bg-white/[0.025] p-6 transition-all duration-300 hover:border-white/[0.14] hover:bg-white/[0.04]"
                style={{ animationDelay: `${i * 80}ms` }}
              >
                <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-brand-light/30 to-transparent opacity-0 transition-opacity duration-300 group-hover:opacity-100" />

                <div className="mb-4 inline-flex rounded-xl bg-brand-light/10 p-2.5 ring-1 ring-brand-light/20">
                  <Icon className="h-5 w-5 text-brand-light" aria-hidden="true" />
                </div>

                <h3 className="mb-2 text-base font-semibold text-white">{feature.title}</h3>
                <p className="text-sm leading-relaxed text-white/70">{feature.description}</p>
              </div>
            )
          })}
        </div>
      </div>
    </section>
  )
}
