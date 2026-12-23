'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { CheckCircle2, LogIn, MinusCircle, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { EmptyState, PANEL_DIVIDER, PANEL_STYLE } from '@/components/dashboard/dashboard-ui'
import { foldAccents } from '@/lib/utils/search'
import {
  SORT_OPTIONS,
  filterAccounts,
  sortAccounts,
  splitByKind,
  type AccountFacts,
  type SortKey,
} from './accounts-view'
import { PlanBadge } from './account/ui'
import { useEnterAccount } from './useEnterAccount'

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

const VIEW_KEY = 'master-accounts-view'

export function AccountsPanel({ accounts }: { accounts: AccountItem[] }) {
  const [tab, setTab] = useState<Tab>('clients')
  const [term, setTerm] = useState('')
  const [sort, setSort] = useState<SortKey>('activity')
  const { enter, enteringId } = useEnterAccount()

  // Aba, busca e ordem voltam como estavam ao sair de uma ficha (só nesta aba do navegador).
  const restored = useRef(false)
  useEffect(() => {
    if (restored.current) {
      sessionStorage.setItem(VIEW_KEY, JSON.stringify([tab, term, sort]))
      return
    }
    restored.current = true
    try {
      const saved: unknown = JSON.parse(sessionStorage.getItem(VIEW_KEY) ?? 'null')
      if (!Array.isArray(saved)) return
      if (saved[0] === 'tests') setTab('tests')
      if (typeof saved[1] === 'string') setTerm(saved[1])
      const option = SORT_OPTIONS.find((o) => o.value === saved[2])
      if (option) setSort(option.value)
    } catch {
      // Guardado ilegível: fica a visão padrão.
    }
  }, [tab, term, sort])

  const groups = splitByKind(accounts)
  const inTab = tab === 'clients' ? groups.clients : groups.tests
  const visible = sortAccounts(filterAccounts(inTab, term, foldAccents), sort)
  const entering = accounts.find((a) => a.id === enteringId)

  const enterButton = (account: AccountItem, className?: string) => (
    <Button
      type="button"
      size="sm"
      className={className}
      onClick={() => enter(account.id)}
      loading={enteringId === account.id}
      disabled={enteringId !== null}
      aria-label={`Entrar na conta ${account.name}`}
    >
      {enteringId !== account.id && <LogIn aria-hidden />}
      {enteringId === account.id ? 'Entrando…' : 'Entrar'}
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
          {entering ? `Entrando na conta ${entering.name}…` : term.trim() ? `${visible.length} ${visible.length === 1 ? 'conta encontrada' : 'contas encontradas'}` : ''}
        </p>

        <TabsContent value={tab} className="mt-0">
          {visible.length === 0 ? (
            term.trim() ? (
              <div className="flex flex-col items-center pb-6 [overflow-wrap:anywhere]">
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
                            <AccountLink account={account} className="max-w-[200px] truncate" />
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
                        <h3 className="text-[15px]">
                          <AccountLink account={account} className="break-words" />
                        </h3>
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

/** O nome abre a ficha da conta; o botão ao lado é que entra nela. */
function AccountLink({ account, className }: { account: AccountItem; className: string }) {
  return (
    <Link
      href={`/master/contas/${account.id}`}
      // Sem carregar antes: seria uma ficha inteira do banco para cada nome na tela.
      prefetch={false}
      title={`Ver a ficha de ${account.name}`}
      className={`inline-block py-0.5 font-semibold text-heading underline decoration-slate/40 underline-offset-4 hover:text-brand-light hover:decoration-brand-light ${className}`}
    >
      {account.name}
    </Link>
  )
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
