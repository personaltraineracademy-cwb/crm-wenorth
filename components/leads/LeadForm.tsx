'use client'

import { useEffect, useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { toast } from 'sonner'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { createLead, updateLead, deleteLead, findDuplicateLeads, fillLeadBlanks, type CreateLeadInput } from '@/lib/actions/leads'
import { createDealFromLead } from '@/lib/actions/deals'
import { DuplicateWarningDialog, type DuplicateItem } from '@/components/ui/DuplicateWarningDialog'
import { formatMoneyInput, parseMoneyInput } from '@/lib/utils/money'
import type { Quota } from '@/lib/limits'
import { LEAD_STATUS_LABELS } from './LeadStatusBadge'
import { LEAD_STATUS_VALUES, MAX_LEAD_VALUE, normalizeEmail, normalizePhone, type LeadStatusValue } from './lead-rules'
import type { LeadRow } from '@/lib/actions/leads'
import type { CompanyWithStats } from '@/lib/actions/companies'

const NEW_COMPANY = 'new'

const STATUS_ITEMS = LEAD_STATUS_VALUES.map((value) => ({ value, label: LEAD_STATUS_LABELS[value] }))

const leadSchema = z
  .object({
    name: z
      .string()
      .transform((v) => v.replace(/\s+/g, ' ').trim())
      .pipe(z.string().min(2, 'O nome precisa ter pelo menos 2 letras.').max(255, 'Nome: no máximo 255 caracteres.')),
    email: z.string(),
    phone: z.string(),
    companyId: z.string(),
    company: z.string(),
    job_title: z.string().max(255, 'Cargo: no máximo 255 caracteres.'),
    status: z.enum(['new', 'contacted', 'proposal', 'negotiation', 'won', 'lost']),
    estimatedValue: z.string(),
    notes: z.string().max(10_000, 'Notas: no máximo 10.000 caracteres.'),
    dealTitle: z.string().max(255, 'Nome do negócio: no máximo 255 caracteres.'),
  })
  .superRefine((data, ctx) => {
    const email = normalizeEmail(data.email)
    if (!email.ok) ctx.addIssue({ code: 'custom', path: ['email'], message: email.error })
    const phone = normalizePhone(data.phone)
    if (!phone.ok) ctx.addIssue({ code: 'custom', path: ['phone'], message: phone.error })
    const money = parseMoneyInput(data.estimatedValue)
    if (!money.ok) {
      ctx.addIssue({ code: 'custom', path: ['estimatedValue'], message: money.error })
    } else if (money.value !== null && money.value > MAX_LEAD_VALUE) {
      ctx.addIssue({ code: 'custom', path: ['estimatedValue'], message: 'Valor estimado alto demais.' })
    }
  })

export type LeadFormValues = z.input<typeof leadSchema>
type LeadFormOutput = z.output<typeof leadSchema>

const EMPTY_VALUES: LeadFormValues = {
  name: '',
  email: '',
  phone: '',
  companyId: NEW_COMPANY,
  company: '',
  job_title: '',
  status: 'new',
  estimatedValue: '',
  notes: '',
  dealTitle: '',
}

interface LeadFormProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  lead?: LeadRow | null
  companies?: CompanyWithStats[]
  startWithDelete?: boolean
  /** Cota de leads do plano (só ao criar). */
  quota?: Quota | null
}

function defaultDealTitle(name: string): string {
  const clean = name.replace(/\s+/g, ' ').trim()
  return clean ? `Negócio - ${clean}` : ''
}

export function LeadForm({ open, onOpenChange, lead, companies = [], startWithDelete = false, quota = null }: LeadFormProps) {
  const router = useRouter()
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [duplicates, setDuplicates] = useState<DuplicateItem[]>([])
  const [pendingCreate, setPendingCreate] = useState<{ input: CreateLeadInput; dealTitle: string } | null>(null)
  const [dealTitleTouched, setDealTitleTouched] = useState(false)
  const [isPending, startTransition] = useTransition()
  const isEditing = !!lead
  const limitReached = !isEditing && quota !== null && quota.remaining !== null && quota.remaining <= 0

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    reset,
    formState: { errors },
  } = useForm<LeadFormValues, unknown, LeadFormOutput>({
    resolver: zodResolver(leadSchema),
    defaultValues: EMPTY_VALUES,
  })

  const nameValue = watch('name')
  const companyId = watch('companyId')
  const status = watch('status')

  const companyItems = useMemo(
    () => [
      { value: NEW_COMPANY, label: 'Sem empresa / nova' },
      ...companies.map((company) => ({ value: company.id, label: company.name })),
    ],
    [companies]
  )

  // O nome do negócio acompanha o nome do lead até o usuário mexer nele.
  useEffect(() => {
    if (!isEditing && open && !dealTitleTouched) {
      setValue('dealTitle', defaultDealTitle(nameValue))
    }
  }, [nameValue, isEditing, open, dealTitleTouched, setValue])

  useEffect(() => {
    if (!open) return
    setConfirmDelete(startWithDelete)
    setDealTitleTouched(false)
    if (lead) {
      reset({
        name: lead.name,
        email: lead.email ?? '',
        phone: lead.phone ?? '',
        companyId: lead.company_id ?? NEW_COMPANY,
        company: lead.company_record?.name ?? lead.company ?? '',
        job_title: lead.job_title ?? '',
        status: lead.status,
        estimatedValue: lead.estimated_value != null ? formatMoneyInput(lead.estimated_value) : '',
        notes: lead.notes ?? '',
        dealTitle: '',
      })
    } else {
      reset(EMPTY_VALUES)
    }
  }, [open, lead, startWithDelete, reset])

  async function doCreateLead(input: CreateLeadInput, dealTitle: string) {
    const result = await createLead(input)
    if (result.error) { toast.error(result.error); return }

    if (result.id && dealTitle.trim()) {
      const dealResult = await createDealFromLead({
        title: dealTitle.trim(),
        lead_id: result.id,
        value: input.estimated_value ?? undefined,
      })
      if (dealResult.error) {
        toast.warning(`Lead criado, mas o negócio no funil não foi criado: ${dealResult.error}`)
        onOpenChange(false)
        return
      }
      toast.success('Lead criado e negócio adicionado ao funil.')
    } else {
      toast.success('Lead criado.')
    }
    onOpenChange(false)
  }

  async function applyToExistingLead(id: string, pending: { input: CreateLeadInput; dealTitle: string }) {
    const filled = await fillLeadBlanks(id, pending.input)
    if (filled.error) { toast.error(filled.error); return }

    let dealMessage = ''
    if (pending.dealTitle.trim()) {
      const dealResult = await createDealFromLead({
        title: pending.dealTitle.trim(),
        lead_id: id,
        value: pending.input.estimated_value ?? undefined,
      })
      dealMessage = dealResult.error
        ? ` O negócio não foi criado: ${dealResult.error}`
        : ' Negócio adicionado ao funil.'
    }

    const base = filled.filled
      ? 'Os dados digitados completaram o lead existente.'
      : 'Lead existente mantido (ele já tinha esses dados).'
    toast.success(base + dealMessage)
    onOpenChange(false)
    router.push(`/leads/${id}`)
  }

  function onSubmit(data: LeadFormOutput) {
    const money = parseMoneyInput(data.estimatedValue)
    const value = money.ok ? money.value : null
    const isNewCompany = data.companyId === NEW_COMPANY

    // Ao editar, campo vazio vai como null (= limpar no banco).
    const input: CreateLeadInput = {
      name: data.name,
      email: data.email.trim() || null,
      phone: data.phone.trim() || null,
      company_id: isNewCompany ? null : data.companyId,
      company: isNewCompany ? data.company.trim() || null : null,
      job_title: data.job_title.trim() || null,
      status: data.status,
      estimated_value: value,
      notes: data.notes.trim() || null,
    }

    startTransition(async () => {
      if (isEditing && lead) {
        // E-mail ou telefone trocado para o de outro lead: salva, mas avisa.
        const emailChanged = (input.email ?? '') !== (lead.email ?? '')
        const phoneChanged = (input.phone ?? '') !== (lead.phone ?? '')
        const others = emailChanged || phoneChanged
          ? (await findDuplicateLeads(
              '',
              emailChanged ? input.email ?? undefined : undefined,
              phoneChanged ? input.phone ?? undefined : undefined
            )).filter((item) => item.id !== lead.id)
          : []
        const result = await updateLead(lead.id, input)
        if (result.error) { toast.error(result.error); return }
        if (others.length > 0) {
          toast.warning(`Lead atualizado. Atenção: ${others.map((item) => item.name).join(', ')} já usa este e-mail ou telefone. Confira se não é a mesma pessoa.`)
        } else {
          toast.success('Lead atualizado.')
        }
        onOpenChange(false)
        router.refresh()
        return
      }

      const found = await findDuplicateLeads(data.name, input.email ?? undefined, input.phone ?? undefined)
      if (found.length > 0) {
        setDuplicates(found.map((l) => ({
          id: l.id,
          label: l.name,
          sublabel: [l.email, l.phone, l.company].filter(Boolean).join(' · ') || undefined,
        })))
        setPendingCreate({ input, dealTitle: data.dealTitle })
        return
      }

      await doCreateLead(input, data.dealTitle)
    })
  }

  function handleDelete() {
    if (!lead) return
    startTransition(async () => {
      const result = await deleteLead(lead.id)
      if (result.error) {
        toast.error(result.error)
      } else {
        toast.success('Lead excluído.')
        onOpenChange(false)
        router.refresh()
      }
    })
  }

  const dealTitleField = register('dealTitle')

  return (
    <>
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        {!confirmDelete ? (
          <>
            <DialogHeader>
              <DialogTitle>{isEditing ? 'Editar lead' : 'Novo lead'}</DialogTitle>
            </DialogHeader>

            {!isEditing && quota && quota.limit !== null && (
              <div
                role={limitReached ? 'alert' : undefined}
                className={
                  limitReached
                    ? 'rounded-xl border border-danger/30 bg-danger/10 px-3 py-2.5 text-sm text-danger'
                    : 'rounded-xl border border-border bg-muted/20 px-3 py-2 text-xs text-muted-foreground'
                }
              >
                {limitReached
                  ? `Você atingiu o limite de ${quota.limit} leads do plano Free. Faça upgrade para o Pro em Configurações › Cobrança para cadastrar mais.`
                  : `Plano Free: ${quota.used} de ${quota.limit} leads usados. Ainda cabem ${quota.remaining}.`}
              </div>
            )}

            <form id="lead-form" noValidate onSubmit={handleSubmit(onSubmit)} className="space-y-4 py-1">
              <div className="grid grid-cols-1 gap-x-4 gap-y-4 sm:grid-cols-2">
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="lf-name">Nome *</Label>
                  <Input id="lf-name" placeholder="Carlos Mendonça" maxLength={255} aria-invalid={!!errors.name} {...register('name')} />
                  {errors.name && (
                    <p className="text-xs text-destructive">{errors.name.message}</p>
                  )}
                </div>

                {!isEditing && (
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="lf-deal-title">Nome do negócio no funil</Label>
                    <Input
                      id="lf-deal-title"
                      placeholder="Ex.: Proposta para Carlos Mendonça"
                      maxLength={255}
                      {...dealTitleField}
                      onChange={(event) => {
                        setDealTitleTouched(true)
                        void dealTitleField.onChange(event)
                      }}
                    />
                    <p className="text-xs text-muted-foreground">
                      Deixe em branco para não criar negócio no funil agora.
                    </p>
                  </div>
                )}

                <div className="space-y-1.5">
                  <Label htmlFor="lf-phone">Telefone</Label>
                  <Input id="lf-phone" type="tel" inputMode="tel" placeholder="(11) 99999-9999" maxLength={30} aria-invalid={!!errors.phone} {...register('phone')} />
                  {errors.phone && (
                    <p className="text-xs text-destructive">{errors.phone.message}</p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label>Empresa</Label>
                  <Select
                    items={companyItems}
                    value={companyId}
                    onValueChange={(value) => {
                      const next = value ?? NEW_COMPANY
                      setValue('companyId', next)
                      const selected = companies.find((company) => company.id === next)
                      setValue('company', selected?.name ?? '', { shouldValidate: false })
                    }}
                  >
                    <SelectTrigger className="w-full" aria-label="Empresa">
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

                <div className="space-y-1.5">
                  <Label htmlFor="lf-company">{companyId === NEW_COMPANY ? 'Nome da empresa' : 'Empresa vinculada'}</Label>
                  <Input id="lf-company" placeholder="Opcional" maxLength={255} disabled={companyId !== NEW_COMPANY} aria-invalid={!!errors.company} {...register('company')} />
                  {errors.company && (
                    <p className="text-xs text-destructive">{errors.company.message}</p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="lf-job_title">Cargo</Label>
                  <Input id="lf-job_title" placeholder="Diretor comercial" maxLength={255} {...register('job_title')} />
                </div>

                <div className="space-y-1.5">
                  <Label>Status *</Label>
                  <Select
                    items={STATUS_ITEMS}
                    value={status}
                    onValueChange={(v) => setValue('status', (v ?? 'new') as LeadStatusValue)}
                  >
                    <SelectTrigger className="w-full" aria-label="Status">
                      <SelectValue placeholder="Selecione" />
                    </SelectTrigger>
                    <SelectContent>
                      {STATUS_ITEMS.map((item) => (
                        <SelectItem key={item.value} value={item.value}>
                          {item.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="lf-value">Valor estimado (R$)</Label>
                  <Input
                    id="lf-value"
                    type="text"
                    inputMode="decimal"
                    placeholder="Ex.: 1.500,00"
                    maxLength={20}
                    aria-invalid={!!errors.estimatedValue}
                    {...register('estimatedValue')}
                  />
                  {errors.estimatedValue && (
                    <p className="text-xs text-destructive">{errors.estimatedValue.message}</p>
                  )}
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="lf-email">E-mail</Label>
                  <Input
                    id="lf-email"
                    type="email"
                    inputMode="email"
                    autoComplete="off"
                    placeholder="carlos@empresa.com"
                    maxLength={255}
                    aria-invalid={!!errors.email}
                    {...register('email')}
                  />
                  {errors.email && (
                    <p className="text-xs text-destructive">{errors.email.message}</p>
                  )}
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="lf-notes">Notas</Label>
                  <Textarea
                    id="lf-notes"
                    placeholder="Observações sobre este lead…"
                    className="min-h-[80px] resize-none text-sm"
                    maxLength={10_000}
                    {...register('notes')}
                  />
                  {errors.notes && (
                    <p className="text-xs text-destructive">{errors.notes.message}</p>
                  )}
                </div>
              </div>
            </form>

            {/* Rodapé preso embaixo: o formulário é longo e os botões sumiam até rolar. */}
            <DialogFooter
              className="sticky bottom-0 z-10 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"
              style={{ background: 'rgb(var(--pf-surface))' }}
            >
              {isEditing && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="text-destructive hover:text-destructive sm:mr-auto"
                  onClick={() => setConfirmDelete(true)}
                  disabled={isPending}
                >
                  Excluir lead
                </Button>
              )}
              <div className="flex gap-2">
                <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={isPending}>
                  Cancelar
                </Button>
                <Button type="submit" form="lead-form" disabled={isPending || limitReached}>
                  {isPending ? 'Salvando…' : isEditing ? 'Salvar' : 'Criar lead'}
                </Button>
              </div>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>Excluir lead</DialogTitle>
            </DialogHeader>
            <div className="py-2">
              <p className="break-words text-sm text-muted-foreground">
                Tem certeza que deseja excluir{' '}
                <span className="font-medium text-foreground">{lead?.name}</span>? Esta ação não
                pode ser desfeita.
              </p>
              <p className="mt-2 text-sm text-muted-foreground">
                As atividades registradas neste lead também são apagadas. Os negócios e as conversas dele
                continuam no funil e no Inbox, sem contato vinculado.
              </p>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setConfirmDelete(false)} disabled={isPending}>
                Cancelar
              </Button>
              <Button variant="destructive" onClick={handleDelete} disabled={isPending}>
                {isPending ? 'Excluindo…' : 'Excluir'}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>

    <DuplicateWarningDialog
      open={duplicates.length > 0}
      entityLabel="Lead"
      duplicates={duplicates}
      pending={isPending}
      useLabel="Usar este e completar"
      hint="“Usar este e completar” abre o lead existente e preenche nele só o que estiver vazio (e soma as notas). O negócio digitado é criado para ele."
      onUpdate={(id) => {
        const pending = pendingCreate
        setDuplicates([])
        setPendingCreate(null)
        if (pending) startTransition(() => applyToExistingLead(id, pending))
      }}
      onCreateAnyway={() => {
        const pending = pendingCreate
        setDuplicates([])
        setPendingCreate(null)
        if (pending) startTransition(() => doCreateLead(pending.input, pending.dealTitle))
      }}
      onCancel={() => {
        setDuplicates([])
        setPendingCreate(null)
      }}
    />
    </>
  )
}
