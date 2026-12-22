'use client'

import { useState, useTransition } from 'react'
import { CheckCircle2, LogIn, MinusCircle, Search } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { EmptyState, PANEL_DIVIDER, PANEL_STYLE } from '@/components/dashboard/dashboard-ui'
import { enterAccount } from '@/lib/actions/platform'
import { foldAccents } from '@/lib/utils/search'
import { announceWorkspaceChange } from '@/lib/workspace-broadcast'
import {
  SORT_OPTIONS,
  filterAccounts,
  sortAccounts,
  splitByKind,
  type AccountFacts,
  type SortKey,
} from './accounts-view'

/** Uma conta com os textos de data e valor já prontos (feitos no servidor). */
export interface AccountItem extends AccountFacts {
  id: string
  members: number
  open_deals: number
  whatsapp_connected: boolean
  lastActivity: { relative: string; full: string } | null
  createdText: string
  leadsText: string
  leads30dText: string
  openValueText: string
}

type Tab = 'clients' | 'tests'

export function AccountsPanel({ accounts }: { accounts: AccountItem[] }) {
  const [tab, setTab] = useState<Tab>('clients')
  const [term, setTerm] = useState('')
  const [sort, setSort] = useState<SortKey>('activity')
  const [enteringId, setEnteringId] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  const groups = splitByKind(accounts)
  const inTab = tab === 'clients' ? groups.clients : groups.tests
  const visible = sortAccounts(filterAccounts(inTab, term, foldAccents), sort)
  const entering = pending ? accounts.find((a) => a.id === enteringId) : undefined

  function enter(id: string) {
    if (pending) return
    setEnteringId(id)
    startTransition(async () => {
      try {
        const result = await enterAccount(id)
        if (result?.error) {
          toast.error(result.error)
          return
        }
        announceWorkspaceChange(id)
      } catch {
        toast.error('Não foi possível falar com o servidor. Confira a conexão e tente de novo.')
      }
    })
  }

  const enterButton = (account: AccountItem, className?: string) => (
    <Button
      type="button"
      size="sm"
      className={className}
      onClick={() => enter(account.id)}
      loading={pending && enteringId === account.id}
      disabled={pending}
      aria-label={`Entrar na conta ${account.name}`}
    >
      {!(pending && enteringId === account.id) && <LogIn aria-hidden />}
      {pending && enteringId === account.id ? 'Entrando…' : 'Entrar'}
    </Button>
  )

  return (
    <section aria-labelledby="accounts-title" className="overflow-hidden rounded-[20px]" style={PANEL_STYLE}>
      <Tabs value={tab} onValueChange={(value) => setTab(value as Tab)}>
        <div className="flex flex-col gap-3 px-4 py-4 sm:px-5 xl:flex-row xl:items-center" style={{ borderBottom: PANEL_DIVIDER }}>
          <h2 id="accounts-title" className="text-[14px] font-semibold text-heading xl:mr-1">
            Contas
          </h2>
          <TabsList className="w-full sm:w-fit" aria-label="Tipo de conta">
            <TabsTrigger value="clients" className="flex-1 tabular-nums sm:flex-none">
              Clientes ({groups.clients.length})
            </TabsTrigger>
            <TabsTrigger value="tests" className="flex-1 tabular-nums sm:flex-none">
              Contas de teste ({groups.tests.length})
            </TabsTrigger>
          </TabsList>
          <div className="flex flex-col gap-2 sm:flex-row xl:ml-auto">
            <div className="relative sm:flex-1 xl:w-80 xl:flex-none">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate" aria-hidden />
              <Input
                type="search"
                value={term}
                onChange={(event) => setTerm(event.target.value)}
                placeholder="Buscar por conta, dono ou e-mail"
                aria-label="Buscar por conta, dono ou e-mail"
                className="pl-10"
              />
            </div>
            <Select items={SORT_OPTIONS} value={sort} onValueChange={(value) => setSort((value as SortKey | null) ?? 'activity')}>
              <SelectTrigger className="w-full sm:w-[190px]" aria-label="Ordenar por">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SORT_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <p className="sr-only" aria-live="polite">
          {entering ? `Entrando na conta ${entering.name}…` : term.trim() ? `${visible.length} contas encontradas` : ''}
        </p>

        <TabsContent value={tab} className="mt-0">
          {visible.length === 0 ? (
            term.trim() ? (
              <div className="flex flex-col items-center pb-6">
                <EmptyState>Nenhuma conta encontrada para “{term.trim()}” nesta aba.</EmptyState>
                <Button type="button" variant="secondary" size="sm" onClick={() => setTerm('')}>
                  Limpar busca
                </Button>
              </div>
            ) : (
              <EmptyState>
                {tab === 'clients' ? 'Nenhuma conta de cliente ainda.' : 'Nenhuma conta de teste.'}
              </EmptyState>
            )
          ) : (
            <>
              {/* Telas largas: tabela. */}
              <div className="hidden xl:block">
                <Table aria-label="Contas">
                  <TableHeader>
                    <TableRow>
                      {['Conta', 'Dono', 'Última atividade'].map((label) => (
                        <TableHead key={label} className="px-3">
                          {label}
                        </TableHead>
                      ))}
                      <TableHead className="px-3 text-right">Leads</TableHead>
                      <TableHead className="px-3 text-right">Negócios abertos</TableHead>
                      <TableHead className="px-3 text-right">Equipe</TableHead>
                      <TableHead className="px-3">WhatsApp</TableHead>
                      <TableHead className="px-3">
                        <span className="sr-only">Ação</span>
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {visible.map((account) => (
                      <TableRow key={account.id}>
                        <TableCell className="px-3">
                          <div className="flex items-center gap-2">
                            <span className="max-w-[200px] truncate font-semibold text-heading" title={account.name}>
                              {account.name}
                            </span>
                            <PlanBadge plan={account.plan} />
                          </div>
                          <p className="mt-0.5 text-xs tabular-nums text-slate">Criada em {account.createdText}</p>
                        </TableCell>
                        <TableCell className="px-3">
                          <Owner account={account} className="max-w-[210px] truncate" />
                        </TableCell>
                        <TableCell className="px-3">
                          <LastActivity value={account.lastActivity} />
                        </TableCell>
                        <TableCell className="px-3 text-right tabular-nums">
                          <p className="font-medium text-heading">{account.leadsText}</p>
                          <p className="whitespace-nowrap text-xs text-slate">+{account.leads30dText} em 30 dias</p>
                        </TableCell>
                        <TableCell className="px-3 text-right tabular-nums">
                          <p className="font-medium text-heading">{account.open_deals}</p>
                          <p className="whitespace-nowrap text-xs text-slate">{account.openValueText}</p>
                        </TableCell>
                        <TableCell className="px-3 text-right tabular-nums">{account.members}</TableCell>
                        <TableCell className="px-3">
                          <WhatsApp connected={account.whatsapp_connected} />
                        </TableCell>
                        <TableCell className="px-3 text-right">{enterButton(account)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              {/* Celular e telas médias: cartões. */}
              <ul className="grid grid-cols-1 gap-3 p-3 md:grid-cols-2 xl:hidden">
                {visible.map((account) => (
                  <li key={account.id} className="flex min-w-0 flex-col gap-3 rounded-2xl border border-line/10 bg-bunker/40 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="break-words text-[15px] font-semibold text-heading">{account.name}</h3>
                        <p className="mt-0.5 text-xs tabular-nums text-slate">Criada em {account.createdText}</p>
                      </div>
                      <PlanBadge plan={account.plan} />
                    </div>
                    <Owner account={account} className="break-all" />
                    <dl className="grid grid-cols-2 gap-x-3 gap-y-2.5 text-sm tabular-nums">
                      <Fact label="Última atividade">
                        <LastActivity value={account.lastActivity} />
                      </Fact>
                      <Fact label="WhatsApp">
                        <WhatsApp connected={account.whatsapp_connected} />
                      </Fact>
                      <Fact label="Leads">
                        {account.leadsText} <span className="text-xs text-slate">(+{account.leads30dText} em 30 dias)</span>
                      </Fact>
                      <Fact label="Negócios abertos">
                        {account.open_deals} <span className="text-xs text-slate">({account.openValueText})</span>
                      </Fact>
                      <Fact label="Pessoas na equipe">{account.members}</Fact>
                    </dl>
                    {enterButton(account, 'mt-auto w-full')}
                  </li>
                ))}
              </ul>
            </>
          )}
        </TabsContent>
      </Tabs>
    </section>
  )
}

function PlanBadge({ plan }: { plan: string }) {
  return <Badge variant={plan === 'pro' ? 'default' : 'secondary'}>{plan === 'pro' ? 'Pro' : 'Grátis'}</Badge>
}

function Owner({ account, className }: { account: AccountItem; className: string }) {
  const { owner_name: name, owner_email: email } = account
  if (!name && !email) return <p className="text-sm text-slate">Sem dono</p>
  return (
    <div className="min-w-0">
      <p className={`text-sm text-geyser ${className}`} title={name || email || undefined}>
        {name || email}
      </p>
      {name && email && (
        <p className={`text-xs text-slate ${className}`} title={email}>
          {email}
        </p>
      )}
    </div>
  )
}

/** Tempo relativo; passar o mouse ou tocar mostra a data completa. */
function LastActivity({ value }: { value: AccountItem['lastActivity'] }) {
  const [showFull, setShowFull] = useState(false)
  if (!value) return <span className="text-slate">Sem atividade</span>
  return (
    <button
      type="button"
      onClick={() => setShowFull((current) => !current)}
      aria-pressed={showFull}
      title={value.full}
      className="rounded-md py-1 text-left tabular-nums text-geyser underline decoration-slate/50 decoration-dotted underline-offset-4"
    >
      {showFull ? value.full : value.relative}
      {!showFull && <span className="sr-only"> ({value.full})</span>}
    </button>
  )
}

function WhatsApp({ connected }: { connected: boolean }) {
  const Icon = connected ? CheckCircle2 : MinusCircle
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap text-sm ${connected ? 'text-brand-light' : 'text-slate'}`}>
      <Icon className="h-4 w-4 flex-shrink-0" aria-hidden />
      {connected ? 'Conectado' : 'Não conectado'}
    </span>
  )
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-slate">{label}</dt>
      <dd className="text-geyser">{children}</dd>
    </div>
  )
}
