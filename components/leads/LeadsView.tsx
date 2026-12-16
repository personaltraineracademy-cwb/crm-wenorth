'use client'

import { useEffect, useMemo, useState, useTransition } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { Building2, Pencil, Plus, Search, Trash2, Users } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { LeadList } from './LeadList'
import { LeadFilters } from './LeadFilters'
import { LeadForm } from './LeadForm'
import type { LeadFilters as LeadFilterValues, LeadPageResult, LeadRow } from '@/lib/actions/leads'
import { createCompany, deleteCompany, findDuplicateCompanies, updateCompany, type CompanyWithStats } from '@/lib/actions/companies'
import { DuplicateWarningDialog, type DuplicateItem } from '@/components/ui/DuplicateWarningDialog'
import type { Quota } from '@/lib/limits'
import type { Company } from '@/types/supabase'

interface LeadsViewProps {
  result: LeadPageResult
  companies: CompanyWithStats[]
  quota: Quota | null
  isAdmin: boolean
  owners: { id: string; name: string }[]
  filters: LeadFilterValues
  initialTab: ViewMode
}

type ViewMode = 'leads' | 'companies'

export function LeadsView({ result, companies, quota, isAdmin, owners, filters, initialTab }: LeadsViewProps) {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const [mode, setMode] = useState<ViewMode>(initialTab)
  const [formOpen, setFormOpen] = useState(false)
  const [companyFormOpen, setCompanyFormOpen] = useState(false)
  const [editingCompany, setEditingCompany] = useState<CompanyWithStats | null>(null)
  const [deletingCompany, setDeletingCompany] = useState<CompanyWithStats | null>(null)
  const [selectedLead, setSelectedLead] = useState<LeadRow | null>(null)
  const [startWithDelete, setStartWithDelete] = useState(false)
  const [companySearch, setCompanySearch] = useState(initialTab === 'companies' ? filters.search ?? '' : '')

  const filtersActive = Boolean(
    filters.search || (filters.status && filters.status !== 'all') || filters.ownerId || filters.createdFrom || filters.createdTo
  )

  const filteredCompanies = useMemo(() => {
    const term = companySearch.trim().toLowerCase()
    if (!term) return companies
    return companies.filter((c) =>
      [c.name, c.segment, c.category, c.cnpj, c.website].some((v) => v?.toLowerCase().includes(term))
    )
  }, [companies, companySearch])

  function switchMode(next: ViewMode) {
    setMode(next)
    const params = new URLSearchParams(searchParams.toString())
    if (next === 'companies') params.set('tab', 'companies')
    else params.delete('tab')
    const qs = params.toString()
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false })
  }

  function openCreate() {
    setSelectedLead(null)
    setStartWithDelete(false)
    setFormOpen(true)
  }

  function openEdit(lead: LeadRow) {
    setSelectedLead(lead)
    setStartWithDelete(false)
    setFormOpen(true)
  }

  function openDelete(lead: LeadRow) {
    setSelectedLead(lead)
    setStartWithDelete(true)
    setFormOpen(true)
  }

  const total = result.total
  const leadsSubtitle = filtersActive
    ? `${total} ${total === 1 ? 'lead encontrado' : 'leads encontrados'} com os filtros`
    : `${total} ${total === 1 ? 'lead' : 'leads'} no total`
  const companiesSubtitle = companySearch.trim()
    ? `${filteredCompanies.length} de ${companies.length} ${companies.length === 1 ? 'empresa' : 'empresas'}`
    : `${companies.length} ${companies.length === 1 ? 'empresa' : 'empresas'} no total`

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
        <div className="min-w-0">
          <h2 className="text-[20px] font-semibold tracking-[-0.02em] text-[rgb(var(--pf-heading))]">
            {mode === 'leads' ? 'Leads' : 'Empresas'}
          </h2>
          <p className="mt-0.5 text-sm text-slate">
            {mode === 'leads' ? leadsSubtitle : companiesSubtitle}
          </p>
          {mode === 'leads' && quota && quota.limit !== null && (
            <p className={quota.remaining === 0 ? 'mt-0.5 text-xs text-danger' : 'mt-0.5 text-xs text-slate'}>
              Plano Free: {quota.used} de {quota.limit} leads usados no workspace
              {quota.remaining === 0 ? ' — limite atingido.' : '.'}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:justify-end">
          <div
            className="flex rounded-xl p-1"
            role="tablist"
            aria-label="Ver leads ou empresas"
            style={{ background: 'rgb(var(--pf-bg-soft))', border: '1px solid rgb(var(--pf-line)/0.08)' }}
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'leads'}
              onClick={() => switchMode('leads')}
              className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              style={mode === 'leads'
                ? { background: '#0e5a3c', color: '#ffffff' }
                : { color: 'rgb(var(--pf-slate))' }}
            >
              <Users className="h-3.5 w-3.5" />
              Leads
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'companies'}
              onClick={() => switchMode('companies')}
              className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              style={mode === 'companies'
                ? { background: '#0e5a3c', color: '#ffffff' }
                : { color: 'rgb(var(--pf-slate))' }}
            >
              <Building2 className="h-3.5 w-3.5" />
              Empresas
            </button>
          </div>
          <Button onClick={mode === 'leads' ? openCreate : () => { setEditingCompany(null); setCompanyFormOpen(true) }} className="shrink-0 gap-2">
            <Plus className="h-4 w-4" />
            {mode === 'leads' ? 'Novo lead' : 'Nova empresa'}
          </Button>
        </div>
      </div>

      {mode === 'leads' ? (
        <>
          <LeadFilters owners={isAdmin ? owners : []} />
          {result.error ? (
            <div role="alert" className="rounded-[20px] border border-danger/30 bg-danger/10 p-5 text-sm text-danger">
              {result.error}
            </div>
          ) : (
            <LeadList
              leads={result.leads}
              total={result.total}
              page={result.page}
              pageSize={result.pageSize}
              filtersActive={filtersActive}
              onCreate={openCreate}
              onEdit={openEdit}
              onDelete={openDelete}
            />
          )}
        </>
      ) : (
        <>
          <div
            className="flex flex-wrap items-center gap-3 rounded-[18px] p-3"
            style={{ background: 'rgb(var(--pf-surface))', border: '1px solid rgb(var(--pf-line)/0.09)' }}
          >
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate" />
              <Input
                placeholder="Buscar empresa por nome, segmento, CNPJ ou site..."
                aria-label="Buscar empresa"
                className="h-11 pl-10"
                value={companySearch}
                onChange={(event) => setCompanySearch(event.target.value)}
              />
            </div>
          </div>
          <CompanyList
            companies={filteredCompanies}
            searching={companySearch.trim() !== ''}
            onCreate={() => { setEditingCompany(null); setCompanyFormOpen(true) }}
            onEdit={(company) => { setEditingCompany(company); setCompanyFormOpen(true) }}
            onDelete={setDeletingCompany}
          />
        </>
      )}

      <LeadForm
        open={formOpen}
        onOpenChange={setFormOpen}
        lead={selectedLead}
        companies={companies}
        startWithDelete={startWithDelete}
        quota={quota}
      />
      <CompanyForm
        open={companyFormOpen}
        onOpenChange={setCompanyFormOpen}
        company={editingCompany}
        onUseExisting={(name) => {
          setMode('companies')
          setCompanySearch(name)
        }}
      />
      <DeleteCompanyDialog
        company={deletingCompany}
        isAdmin={isAdmin}
        onClose={() => setDeletingCompany(null)}
      />
    </div>
  )
}

function CompanyList({
  companies,
  searching,
  onCreate,
  onEdit,
  onDelete,
}: {
  companies: CompanyWithStats[]
  searching: boolean
  onCreate: () => void
  onEdit: (company: CompanyWithStats) => void
  onDelete: (company: CompanyWithStats) => void
}) {
  if (companies.length === 0) {
    return (
      <div
        className="flex h-52 flex-col items-center justify-center gap-3 rounded-[20px] px-4 text-center"
        style={{ background: 'rgb(var(--pf-surface))', border: '1px dashed rgb(var(--pf-line)/0.14)' }}
      >
        <div
          className="flex h-12 w-12 items-center justify-center rounded-2xl"
          style={{ background: 'rgb(var(--pf-line)/0.06)' }}
        >
          <Building2 className="h-5 w-5 text-slate" />
        </div>
        <div>
          <p className="text-sm font-medium text-geyser">
            {searching ? 'Nenhuma empresa encontrada com essa busca' : 'Nenhuma empresa cadastrada'}
          </p>
          <p className="mt-0.5 text-xs text-slate">
            {searching ? 'Confira o texto digitado.' : 'Crie uma empresa para reutilizar em leads e negócios.'}
          </p>
        </div>
        {!searching && (
          <Button size="sm" variant="outline" onClick={onCreate} className="gap-1.5">
            <Plus className="h-3.5 w-3.5" />
            Nova empresa
          </Button>
        )}
      </div>
    )
  }

  return (
    <div
      className="overflow-hidden rounded-[20px]"
      style={{ background: 'rgb(var(--pf-surface))', border: '1px solid rgb(var(--pf-line)/0.09)' }}
    >
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] table-fixed">
          <thead>
            <tr style={{ background: 'rgb(var(--pf-line)/0.025)', borderBottom: '1px solid rgb(var(--pf-line)/0.08)' }}>
              <th className="w-[30%] py-2.5 pl-4 pr-3 text-left text-[11px] font-semibold uppercase tracking-[0.10em] text-slate">Empresa</th>
              <th className="w-[20%] px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-[0.10em] text-slate">Segmento</th>
              <th className="w-[10%] px-3 py-2.5 text-right text-[11px] font-semibold uppercase tracking-[0.10em] text-slate">Leads</th>
              <th className="w-[12%] px-3 py-2.5 text-right text-[11px] font-semibold uppercase tracking-[0.10em] text-slate">Negócios</th>
              <th className="w-[20%] px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-[0.10em] text-slate">Site</th>
              <th className="sticky right-0 w-[88px] bg-[rgb(var(--pf-surface))] px-3 py-2.5"><span className="sr-only">Ações</span></th>
            </tr>
          </thead>
          <tbody>
            {companies.map((company) => (
              <tr
                key={company.id}
                className="transition-colors duration-150 hover:bg-[rgb(var(--pf-brand-light)/0.03)] last:[&>td]:border-0"
                style={{ borderBottom: '1px solid rgb(var(--pf-line)/0.06)' }}
              >
                <td className="py-3 pl-4 pr-3">
                  <p className="truncate text-sm font-medium text-geyser" title={company.name}>{company.name}</p>
                  {company.cnpj && <p className="truncate text-xs text-slate">{company.cnpj}</p>}
                </td>
                <td className="truncate px-3 py-3 text-sm text-slate">{company.segment ?? company.category ?? '—'}</td>
                <td className="px-3 py-3 text-right text-sm text-geyser">{company.leads_count}</td>
                <td className="px-3 py-3 text-right text-sm text-geyser">{company.deals_count}</td>
                <td className="truncate px-3 py-3 text-sm text-slate" title={company.website ?? undefined}>{company.website ?? '—'}</td>
                <td className="sticky right-0 bg-[rgb(var(--pf-surface))] px-2 py-2">
                  <div className="flex items-center justify-end gap-0.5">
                    <Button type="button" variant="ghost" size="icon" className="h-8 w-8" aria-label={`Editar ${company.name}`} title="Editar" onClick={() => onEdit(company)}>
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button type="button" variant="ghost" size="icon" className="h-8 w-8 text-destructive hover:text-destructive" aria-label={`Excluir ${company.name}`} title="Excluir" onClick={() => onDelete(company)}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

type CompanyDraft = { name: string; website: string; segment: string }

function CompanyForm({
  open,
  onOpenChange,
  company,
  onUseExisting,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  company: CompanyWithStats | null
  onUseExisting: (name: string) => void
}) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [name, setName] = useState('')
  const [website, setWebsite] = useState('')
  const [segment, setSegment] = useState('')
  const [duplicates, setDuplicates] = useState<Company[]>([])
  const [pendingData, setPendingData] = useState<CompanyDraft | null>(null)

  const editing = company !== null

  // Ao abrir, preenche com a empresa editada (ou limpa, em "Nova empresa").
  useEffect(() => {
    if (!open) return
    setName(company?.name ?? '')
    setWebsite(company?.website ?? '')
    setSegment(company?.segment ?? '')
  }, [open, company])

  function clear() {
    setName('')
    setWebsite('')
    setSegment('')
  }

  async function doCreate(data: CompanyDraft) {
    const result = await createCompany({
      name: data.name,
      website: data.website || null,
      segment: data.segment || null,
    })
    if (result.error) { toast.error(result.error); return }
    toast.success('Empresa criada.')
    clear()
    onOpenChange(false)
    router.refresh()
  }

  async function doUpdate(target: CompanyWithStats, data: CompanyDraft) {
    const result = await updateCompany(target.id, {
      name: data.name,
      website: data.website || null,
      segment: data.segment || null,
    })
    if (result.error) { toast.error(result.error); return }
    toast.success('Empresa atualizada.')
    onOpenChange(false)
    router.refresh()
  }

  /** "Usar esta": completa a empresa existente com o que foi digitado, sem apagar nada. */
  async function applyExistingCompany(company: Company, data: CompanyDraft) {
    const patch: { website?: string; segment?: string } = {}
    if (data.website && !company.website) patch.website = data.website
    if (data.segment && !company.segment) patch.segment = data.segment
    if (Object.keys(patch).length > 0) {
      const result = await updateCompany(company.id, patch)
      if (result.error) { toast.error(result.error); return }
      toast.success(`Usando "${company.name}": dados digitados adicionados a ela.`)
    } else {
      toast.success(`Usando a empresa já cadastrada "${company.name}".`)
    }
    clear()
    onOpenChange(false)
    onUseExisting(company.name)
    router.refresh()
  }

  function save() {
    const data = { name: name.replace(/\s+/g, ' ').trim(), website: website.trim(), segment: segment.trim() }
    if (!data.name) {
      toast.error('Informe o nome da empresa.')
      return
    }

    if (company) {
      startTransition(() => doUpdate(company, data))
      return
    }

    startTransition(async () => {
      const found = await findDuplicateCompanies(data.name)
      if (found.length > 0) {
        setDuplicates(found)
        setPendingData(data)
        return
      }
      await doCreate(data)
    })
  }

  const duplicateItems: DuplicateItem[] = duplicates.map((c) => ({ id: c.id, label: c.name, sublabel: c.segment ?? undefined }))

  return (
    <>
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{editing ? 'Editar empresa' : 'Nova empresa'}</DialogTitle>
        </DialogHeader>
        <form
          noValidate
          className="space-y-4 py-1"
          onSubmit={(event) => { event.preventDefault(); save() }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="company-name">Nome *</Label>
            <Input id="company-name" value={name} maxLength={255} onChange={(event) => setName(event.target.value)} placeholder="Ex.: Clara Foods" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="company-segment">Segmento</Label>
            <Input id="company-segment" value={segment} maxLength={120} onChange={(event) => setSegment(event.target.value)} placeholder="Ex.: Alimentação" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="company-website">Site</Label>
            <Input id="company-website" value={website} maxLength={500} onChange={(event) => setWebsite(event.target.value)} placeholder="https://empresa.com" />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={isPending}>Cancelar</Button>
            <Button type="submit" disabled={isPending}>{isPending ? 'Salvando…' : editing ? 'Salvar' : 'Criar empresa'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>

    <DuplicateWarningDialog
      open={duplicates.length > 0}
      entityLabel="Empresa"
      feminine
      duplicates={duplicateItems}
      pending={isPending}
      hint="“Usar esta” mantém a empresa já cadastrada e completa nela o site e o segmento digitados, se estiverem vazios."
      onUpdate={(id) => {
        const company = duplicates.find((c) => c.id === id)
        const data = pendingData
        setDuplicates([])
        setPendingData(null)
        if (company && data) startTransition(() => applyExistingCompany(company, data))
      }}
      onCreateAnyway={() => {
        const data = pendingData
        setDuplicates([])
        setPendingData(null)
        if (data) startTransition(() => doCreate(data))
      }}
      onCancel={() => {
        setDuplicates([])
        setPendingData(null)
      }}
    />
    </>
  )
}

function DeleteCompanyDialog({
  company,
  isAdmin,
  onClose,
}: {
  company: CompanyWithStats | null
  isAdmin: boolean
  onClose: () => void
}) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  // Guarda o último nome para o texto não piscar enquanto o diálogo fecha.
  const [shown, setShown] = useState<CompanyWithStats | null>(null)
  useEffect(() => {
    if (company) setShown(company)
  }, [company])

  const target = company ?? shown
  const leadsCount = target?.leads_count ?? 0
  const dealsCount = target?.deals_count ?? 0
  const inUse = leadsCount > 0 || dealsCount > 0

  function handleDelete() {
    if (!company) return
    startTransition(async () => {
      const result = await deleteCompany(company.id)
      if (result.error) { toast.error(result.error); return }
      toast.success('Empresa excluída.')
      onClose()
      router.refresh()
    })
  }

  return (
    <Dialog open={company !== null} onOpenChange={(open) => { if (!open && !isPending) onClose() }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Excluir empresa</DialogTitle>
        </DialogHeader>
        <div className="py-2">
          <p className="break-words text-sm text-muted-foreground">
            Tem certeza que deseja excluir{' '}
            <span className="font-medium text-foreground">{target?.name}</span>? Esta ação não pode ser desfeita.
          </p>
          {inUse && (
            <p className="mt-2 break-words text-sm text-muted-foreground">
              {isAdmin
                ? `Esta empresa está ligada a ${leadsCount} ${leadsCount === 1 ? 'lead' : 'leads'} e ${dealsCount} ${dealsCount === 1 ? 'negócio' : 'negócios'}. Eles não são apagados, mas ficam sem empresa vinculada.`
                : 'Esta empresa está em uso por leads ou negócios. Só um administrador pode excluí-la.'}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={isPending}>Cancelar</Button>
          <Button variant="destructive" onClick={handleDelete} disabled={isPending}>
            {isPending ? 'Excluindo…' : 'Excluir'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
