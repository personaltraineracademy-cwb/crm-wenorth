export const metadata = { title: 'Novidades da API' }

const ENTRIES = [
  {
    date: '2026-12-08',
    version: 'v1.1',
    changes: [
      'Erros padronizados: 402 (limite do plano), 409 (conflito), 413 (corpo grande demais) e 422 (id de outro workspace ou regra recusada); mensagens em português, sem texto do banco',
      'Paginação com page, limit (máximo 250), total e has_more; page ou limit inválidos respondem 400',
      'Negócios: a etapa define o status; closed_at exposto; mudanças pela API geram histórico e webhooks como na tela',
      'Contatos criados pela API sem owner_id ficam com o dono do workspace',
      'Tokens vencidos ou revogados, ou de quem deixou de ser administrador, são recusados (401)',
      'Webhooks de saída só para endereços https públicos, sem seguir redirecionamentos, com novas tentativas e desativação após falhas seguidas',
      'Webhooks de entrada com limite de corpo (100 KB), limite de requisições e etiquetas sem duplicar',
      'OpenAPI gerado a partir da mesma fonte desta documentação',
    ],
  },
  {
    date: '2026-05-18',
    version: 'v1.0',
    changes: [
      'Lançamento da API pública v1',
      'Endpoints para contatos, empresas, negócios, funis e etapas',
      'Atividades, modelos de playbook, campos personalizados, notas e etiquetas',
      'Autenticação por token Bearer com escopos',
      'Limite de 7 requisições por segundo por token',
      'Endpoint de captura de leads com deduplicação automática',
      'Webhooks de entrada com chave na URL (sem token)',
      'Webhooks de saída com assinatura HMAC-SHA256',
      '14 eventos: contact.*, company.*, deal.*, note.added, activity.*',
      'Interface de gerenciamento em Configurações → Desenvolvedores',
      'Documentação em /developers',
    ],
  },
]

export default function ChangelogPage() {
  return (
    <div className="max-w-3xl">
      <h1 className="mb-2 text-2xl font-bold text-foreground">Novidades da API</h1>
      <p className="mb-8 text-sm text-muted-foreground">
        Histórico de versões e mudanças da API pública do WeNorth CRM.
      </p>

      <div className="space-y-8">
        {ENTRIES.map((entry) => (
          <div key={entry.version} className="flex flex-col gap-2 sm:flex-row sm:gap-6">
            <div className="sm:w-32 sm:flex-shrink-0">
              <p className="text-xs font-semibold text-foreground">{entry.version}</p>
              <p className="text-xs text-muted-foreground">{entry.date.split('-').reverse().join('/')}</p>
            </div>
            <div className="flex-1 rounded-xl border border-border/30 p-5">
              <ul className="space-y-2">
                {entry.changes.map((change, i) => (
                  <li key={i} className="flex items-start gap-2 text-sm text-muted-foreground">
                    <span className="mt-1.5 h-1.5 w-1.5 flex-shrink-0 rounded-full bg-primary/60" />
                    {change}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
