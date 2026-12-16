'use client'

import { useState, useTransition, type ElementType } from 'react'
import { useRouter } from 'next/navigation'
import {
  Mail,
  Phone,
  Building2,
  Briefcase,
  CalendarDays,
  UserCircle2,
  DollarSign,
  FileText,
  ChevronsUpDown,
} from 'lucide-react'
import { toast } from 'sonner'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Separator } from '@/components/ui/separator'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useFormatters } from '@/components/providers/workspace-locale-provider'
import { LeadStatusBadge } from './LeadStatusBadge'
import { getInitials } from './LeadCard'
import { updateLead, reassignLeadOwner, type LeadRow } from '@/lib/actions/leads'
import type { CompanyWithStats } from '@/lib/actions/companies'

interface LeadProfileProps {
  lead: LeadRow
  companies?: CompanyWithStats[]
  isAdmin?: boolean
  members?: { id: string; name: string }[]
}

const NEW_COMPANY = 'new'
const ROW_BUTTON_CLASS =
  'flex w-full items-start gap-3 px-5 py-3 text-left transition-colors hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring'

function InfoRow({
  icon: Icon,
  label,
  value,
  multiline = false,
}: {
  icon: ElementType
  label: string
  value: string
  multiline?: boolean
}) {
  return (
    <div className="flex items-start gap-3 px-5 py-3">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
      <div className="min-w-0">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p
          className={multiline ? 'whitespace-pre-line break-words text-sm font-medium text-foreground' : 'truncate text-sm font-medium text-foreground'}
          title={multiline ? undefined : value}
        >
          {value || '—'}
        </p>
      </div>
    </div>
  )
}

function CompanyRow({ lead, companies }: { lead: LeadRow; companies: CompanyWithStats[] }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [selectedCompanyId, setSelectedCompanyId] = useState(lead.company_id ?? NEW_COMPANY)
  const [newCompanyName, setNewCompanyName] = useState(lead.company_record?.name ?? lead.company ?? '')
  const [isPending, startTransition] = useTransition()
  const companyName = lead.company_record?.name ?? lead.company ?? ''
  const companyItems = [
    { value: NEW_COMPANY, label: 'Cadastrar nova empresa' },
    ...companies.map((company) => ({ value: company.id, label: company.name })),
  ]

  function openDialog() {
    setSelectedCompanyId(lead.company_id ?? NEW_COMPANY)
    setNewCompanyName(lead.company_record?.name ?? lead.company ?? '')
    setOpen(true)
  }

  function handleSave() {
    const selectedCompany = companies.find((company) => company.id === selectedCompanyId)
    const trimmedName = newCompanyName.replace(/\s+/g, ' ').trim()

    if (selectedCompanyId === NEW_COMPANY && !trimmedName) {
      toast.error('Informe o nome da empresa.')
      return
    }

    startTransition(async () => {
      const result = await updateLead(lead.id, {
        company_id: selectedCompany?.id ?? null,
        company: selectedCompany ? null : trimmedName,
      })

      if (result.error) {
        toast.error(result.error)
        return
      }

      toast.success('Empresa vinculada ao lead.')
      setOpen(false)
      router.refresh()
    })
  }

  return (
    <>
      <button type="button" onClick={openDialog} className={ROW_BUTTON_CLASS}>
        <Building2 className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">Empresa</p>
          <p className="flex items-center gap-2 text-sm font-medium text-foreground">
            <span className="truncate" title={companyName || undefined}>{companyName || 'Vincular empresa'}</span>
            <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          </p>
        </div>
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Vincular empresa</DialogTitle>
            <DialogDescription>
              Escolha uma empresa cadastrada ou informe o nome de uma nova. Se já existir uma empresa com o mesmo nome, ela é usada.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Empresa cadastrada</Label>
              <Select
                items={companyItems}
                value={selectedCompanyId}
                onValueChange={(value) => {
                  const selectedValue = value ?? NEW_COMPANY
                  setSelectedCompanyId(selectedValue)
                  const selectedCompany = companies.find((company) => company.id === selectedValue)
                  setNewCompanyName(selectedCompany?.name ?? '')
                }}
              >
                <SelectTrigger className="w-full" aria-label="Empresa cadastrada">
                  <SelectValue placeholder="Selecione" />
                </SelectTrigger>
                <SelectContent>
                  {companyItems.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {selectedCompanyId === NEW_COMPANY && (
              <div className="space-y-2">
                <Label htmlFor="lead-company-name">Nome da empresa</Label>
                <Input
                  id="lead-company-name"
                  value={newCompanyName}
                  maxLength={255}
                  onChange={(event) => setNewCompanyName(event.target.value)}
                  placeholder="Ex.: Atlas Fitness"
                />
              </div>
            )}
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={isPending}>
              Cancelar
            </Button>
            <Button type="button" onClick={handleSave} disabled={isPending}>
              {isPending ? 'Salvando…' : 'Salvar'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

function OwnerRow({ lead, members }: { lead: LeadRow; members: { id: string; name: string }[] }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [selectedOwnerId, setSelectedOwnerId] = useState(lead.owner_id)
  const [isPending, startTransition] = useTransition()
  const ownerName = lead.owner_profile?.full_name?.trim() || 'Sem nome'
  const ownerItems = members.map((member) => ({ value: member.id, label: member.name }))

  function handleSave() {
    if (selectedOwnerId === lead.owner_id) {
      setOpen(false)
      return
    }
    startTransition(async () => {
      const result = await reassignLeadOwner(lead.id, selectedOwnerId)

      if (result.error) {
        toast.error(result.error)
        return
      }

      if (result.warning) toast.warning(result.warning)
      else
        toast.success(
          result.movedDeals
            ? `Responsável atualizado. ${result.movedDeals === 1 ? 'O negócio aberto foi junto.' : `Os ${result.movedDeals} negócios abertos foram junto.`}`
            : 'Responsável atualizado.'
        )
      setOpen(false)
      router.refresh()
    })
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setSelectedOwnerId(lead.owner_id)
          setOpen(true)
        }}
        className={ROW_BUTTON_CLASS}
      >
        <UserCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">Responsável</p>
          <p className="flex items-center gap-2 text-sm font-medium text-foreground">
            <span className="truncate">{ownerName}</span>
            <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          </p>
        </div>
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Trocar responsável</DialogTitle>
            <DialogDescription>
              Escolha a pessoa do workspace que vai cuidar deste lead. Os negócios em aberto dele vão junto.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-2">
            <Label>Responsável</Label>
            <Select
              items={ownerItems}
              value={selectedOwnerId}
              onValueChange={(value) => { if (value) setSelectedOwnerId(value) }}
            >
              <SelectTrigger className="w-full" aria-label="Responsável">
                <SelectValue placeholder="Selecione" />
              </SelectTrigger>
              <SelectContent>
                {ownerItems.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={isPending}>
              Cancelar
            </Button>
            <Button type="button" onClick={handleSave} disabled={isPending}>
              {isPending ? 'Salvando…' : 'Salvar'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

export function LeadProfile({ lead, companies = [], isAdmin = false, members = [] }: LeadProfileProps) {
  const fmt = useFormatters()
  const createdAt = fmt.dateMedium(lead.created_at)
  const ownerName = lead.owner_profile?.full_name?.trim() || 'Sem nome'
  const companyName = lead.company_record?.name ?? lead.company

  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-card">
      <div className="flex flex-col items-center gap-3 px-6 py-8 text-center">
        <Avatar className="h-16 w-16">
          <AvatarFallback className="bg-primary text-xl font-bold text-primary-foreground">
            {getInitials(lead.name)}
          </AvatarFallback>
        </Avatar>

        <div className="min-w-0 max-w-full">
          <h1 className="break-words text-lg font-semibold text-foreground">{lead.name}</h1>
          {lead.job_title && (
            <p className="mt-0.5 break-words text-sm text-muted-foreground">{lead.job_title}</p>
          )}
          {companyName && <p className="break-words text-sm text-muted-foreground">{companyName}</p>}
        </div>

        <LeadStatusBadge status={lead.status} />
      </div>

      <Separator />

      <div className="divide-y divide-border">
        <InfoRow icon={Mail} label="E-mail" value={lead.email ?? ''} />
        <InfoRow icon={Phone} label="Telefone" value={lead.phone ?? ''} />
        <CompanyRow lead={lead} companies={companies} />
        <InfoRow icon={Briefcase} label="Cargo" value={lead.job_title ?? ''} />
        {isAdmin && members.length > 0 ? (
          <OwnerRow lead={lead} members={members} />
        ) : (
          <InfoRow icon={UserCircle2} label="Responsável" value={ownerName} />
        )}
        <InfoRow
          icon={DollarSign}
          label="Valor estimado"
          value={lead.estimated_value != null ? fmt.currencyValue(lead.estimated_value, { cents: 'always' }) : ''}
        />
        <InfoRow icon={CalendarDays} label="Criado em" value={createdAt} />
        <InfoRow icon={FileText} label="Notas" value={lead.notes ?? ''} multiline />

      </div>
    </div>
  )
}
