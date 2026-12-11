'use client'

import { useEffect, useState, useTransition } from 'react'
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
import {
  createDeal,
  updateDeal,
  deleteDeal,
  findDuplicateDeals,
  type DealRow,
  type CreateDealInput,
} from '@/lib/actions/deals'
import { DuplicateWarningDialog, type DuplicateItem } from '@/components/ui/DuplicateWarningDialog'
import type { PipelineStage } from '@/types/supabase'
import { formatMoneyInput, parseMoneyInput } from '@/lib/utils/money'
import { isDayKey } from '@/lib/utils/locale'
import { DEAL_STATUS_LABELS } from './deal-labels'

const dealSchema = z.object({
  title: z.string().trim().min(1, 'Informe o título do negócio.').max(200, 'Título longo demais.'),
  value: z.string().superRefine((raw, ctx) => {
    const parsed = parseMoneyInput(raw)
    if (!parsed.ok) ctx.addIssue({ code: 'custom', message: parsed.error })
  }),
  stage_id: z.string().min(1, 'Escolha a etapa.'),
  due_date: z.string().refine((v) => v === '' || isDayKey(v), 'Data inválida.'),
  notes: z.string().max(5000, 'Nota longa demais.'),
})

export type DealFormValues = z.infer<typeof dealSchema>

interface DealFormProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Chamado apenas quando algo foi de fato criado/alterado/excluído — cancelar não dispara. */
  onSaved?: () => void
  deal?: DealRow | null
  pipelineId: string
  defaultStageId: string
  stages: PipelineStage[]
}

export function DealForm({
  open,
  onOpenChange,
  onSaved,
  deal,
  pipelineId,
  defaultStageId,
  stages,
}: DealFormProps) {
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [duplicates, setDuplicates] = useState<DuplicateItem[]>([])
  const [pendingInput, setPendingInput] = useState<CreateDealInput | null>(null)
  const [isPending, startTransition] = useTransition()
  const isEditing = !!deal

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    reset,
    formState: { errors },
  } = useForm<DealFormValues>({
    resolver: zodResolver(dealSchema),
    defaultValues: {
      title: '',
      value: '',
      stage_id: defaultStageId,
      due_date: '',
      notes: '',
    },
  })

  useEffect(() => {
    if (open) {
      setConfirmDelete(false)
      if (deal) {
        reset({
          title: deal.title,
          value: formatMoneyInput(deal.value),
          stage_id: deal.stage_id,
          due_date: deal.due_date ?? '',
          notes: '',
        })
      } else {
        reset({
          title: '',
          value: '',
          stage_id: defaultStageId || (stages[0]?.id ?? ''),
          due_date: '',
          notes: '',
        })
      }
    }
  }, [open, deal, defaultStageId, stages, reset])

  async function doCreate(input: CreateDealInput) {
    try {
      const result = await createDeal(input)
      if (result.error) { toast.error(result.error); return }
      toast.success('Negócio criado')
      onOpenChange(false)
      onSaved?.()
    } catch {
      toast.error('Não foi possível criar o negócio. Tente de novo.')
    }
  }

  function onSubmit(data: DealFormValues) {
    if (!pipelineId) {
      toast.error('Nenhum funil ativo')
      return
    }

    const money = parseMoneyInput(data.value)
    if (!money.ok) {
      toast.error(money.error)
      return
    }

    const input: CreateDealInput = {
      title: data.title.trim(),
      // null = sem valor (limpar o campo apaga o valor salvo).
      value: money.value,
      pipeline_id: pipelineId,
      stage_id: data.stage_id,
      due_date: data.due_date || null,
    }

    if (isEditing && deal) {
      const dealId = deal.id
      startTransition(async () => {
        try {
          const result = await updateDeal(dealId, input)
          if (result.error) { toast.error(result.error); return }
          toast.success('Negócio atualizado')
          onOpenChange(false)
          onSaved?.()
        } catch {
          toast.error('Não foi possível salvar o negócio. Tente de novo.')
        }
      })
      return
    }

    const notes = data.notes.trim()
    const createInput: CreateDealInput = { ...input, notes: notes || null }

    startTransition(async () => {
      try {
        const found = await findDuplicateDeals(createInput.title, pipelineId)
        if (found.length > 0) {
          setDuplicates(found.map((d) => ({ id: d.id, label: d.title, sublabel: DEAL_STATUS_LABELS[d.status] ?? d.status })))
          setPendingInput(createInput)
          return
        }
        await doCreate(createInput)
      } catch {
        toast.error('Não foi possível criar o negócio. Tente de novo.')
      }
    })
  }

  function handleDelete() {
    if (!deal) return
    const dealId = deal.id
    startTransition(async () => {
      try {
        const result = await deleteDeal(dealId)
        if (result.error) {
          toast.error(result.error)
        } else {
          toast.success('Negócio excluído')
          onOpenChange(false)
          onSaved?.()
        }
      } catch {
        toast.error('Não foi possível excluir o negócio. Tente de novo.')
      }
    })
  }

  const stageValue = watch('stage_id')
  const selectedStage = stages.find((stage) => stage.id === stageValue)
  const stageItems = stages.map((stage) => ({ value: stage.id, label: stage.name }))

  return (
    <>
    <Dialog open={open} onOpenChange={(next) => { if (!isPending) onOpenChange(next) }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{isEditing ? 'Editar negócio' : 'Novo negócio'}</DialogTitle>
        </DialogHeader>

        {confirmDelete ? (
          <div className="space-y-4 py-2">
            <p className="text-sm text-muted-foreground">
              Tem certeza que deseja excluir o negócio{' '}
              <span className="font-semibold text-foreground">{deal?.title}</span>? Esta ação não
              pode ser desfeita.
            </p>
            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" onClick={() => setConfirmDelete(false)} disabled={isPending}>
                Cancelar
              </Button>
              <Button type="button" variant="destructive" onClick={handleDelete} disabled={isPending}>
                {isPending ? 'Excluindo...' : 'Excluir'}
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <form noValidate onSubmit={handleSubmit(onSubmit)} className="space-y-4 py-1">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="df-title">Título *</Label>
                <Input id="df-title" {...register('title')} maxLength={200} placeholder="Ex.: Proposta para Acme" aria-invalid={!!errors.title} />
                {errors.title && <p className="text-xs text-destructive">{errors.title.message}</p>}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="df-value">Valor (R$)</Label>
                <Input
                  id="df-value"
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  {...register('value')}
                  onBlur={(event) => {
                    const parsed = parseMoneyInput(event.target.value)
                    if (parsed.ok) setValue('value', formatMoneyInput(parsed.value), { shouldValidate: true })
                  }}
                  placeholder="Ex.: 1.234,56"
                  aria-invalid={!!errors.value}
                />
                {errors.value && <p className="text-xs text-destructive">{errors.value.message}</p>}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="df-due">Prazo</Label>
                <Input id="df-due" type="date" {...register('due_date')} aria-invalid={!!errors.due_date} />
                {errors.due_date && <p className="text-xs text-destructive">{errors.due_date.message}</p>}
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label>Etapa</Label>
                <Select
                  items={stageItems}
                  value={stageValue}
                  onValueChange={(value) => {
                    if (value) setValue('stage_id', value, { shouldValidate: true })
                  }}
                >
                  <SelectTrigger className="w-full" aria-label="Etapa">
                    <SelectValue placeholder="Escolha a etapa">
                      {selectedStage?.name}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {stages.map((stage) => (
                      <SelectItem key={stage.id} value={stage.id}>
                        {stage.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {errors.stage_id && <p className="text-xs text-destructive">{errors.stage_id.message}</p>}
              </div>

              {/* A nota só existe na criação: vira o primeiro registro do histórico. */}
              {!isEditing && (
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="df-notes">Nota inicial</Label>
                  <Textarea
                    id="df-notes"
                    {...register('notes')}
                    maxLength={5000}
                    placeholder="Observações sobre o negócio (vai para o histórico)..."
                    className="min-h-[80px] resize-none"
                  />
                  {errors.notes && <p className="text-xs text-destructive">{errors.notes.message}</p>}
                </div>
              )}
            </div>

            <DialogFooter className="gap-2 pt-2">
              {isEditing && (
                <Button
                  type="button"
                  variant="outline"
                  className="text-destructive hover:text-destructive sm:mr-auto"
                  onClick={() => setConfirmDelete(true)}
                  disabled={isPending}
                >
                  Excluir
                </Button>
              )}
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={isPending}>
                Cancelar
              </Button>
              <Button type="submit" disabled={isPending}>
                {isPending ? 'Salvando...' : isEditing ? 'Salvar' : 'Criar negócio'}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>

    <DuplicateWarningDialog
      open={duplicates.length > 0}
      entityLabel="Negócio"
      duplicates={duplicates}
      onUpdate={(id) => {
        setDuplicates([])
        setPendingInput(null)
        toast.info('Abra o negócio existente para editá-lo.')
        onOpenChange(false)
        void id
      }}
      onCreateAnyway={() => {
        const input = pendingInput
        setDuplicates([])
        setPendingInput(null)
        if (input) startTransition(async () => { await doCreate(input) })
      }}
      onCancel={() => {
        setDuplicates([])
        setPendingInput(null)
      }}
    />
    </>
  )
}
