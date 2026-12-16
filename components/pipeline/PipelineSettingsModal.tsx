'use client'

import { useEffect, useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  Plus,
  Trash2,
  XCircle,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { cn } from '@/lib/utils/cn'
import {
  createPipeline,
  deletePipeline,
  updatePipeline,
  type PipelineWithStages,
  type SavePipelineInput,
} from '@/lib/actions/pipelines'

type StageStatusKind = 'open' | 'won' | 'lost'

interface StageFormData {
  id?: string
  name: string
  color?: string
  order_index: number
  status_kind: StageStatusKind
}

interface PipelineFormData {
  id?: string
  name: string
  stages: StageFormData[]
}

const DEFAULT_STAGES: StageFormData[] = [
  { name: 'Novo Lead', color: 'blue', order_index: 0, status_kind: 'open' },
  { name: 'Contato Realizado', color: 'cyan', order_index: 1, status_kind: 'open' },
  { name: 'Ganho', color: 'emerald', order_index: 2, status_kind: 'won' },
  { name: 'Perdido', color: 'rose', order_index: 3, status_kind: 'lost' },
]

const STATUS_OPTIONS: {
  value: StageStatusKind
  label: string
  description: string
  icon: typeof Circle
  className: string
}[] = [
  {
    value: 'open',
    label: 'Em andamento',
    description: 'Negócio em andamento',
    icon: Circle,
    className:
      'data-[active=true]:border-geyser/30 data-[active=true]:bg-geyser/10 data-[active=true]:text-geyser',
  },
  {
    value: 'won',
    label: 'Ganho',
    description: 'Etapa de venda ganha',
    icon: CheckCircle2,
    className:
      'data-[active=true]:border-success/35 data-[active=true]:bg-success/10 data-[active=true]:text-success',
  },
  {
    value: 'lost',
    label: 'Perdido',
    description: 'Etapa de venda perdida',
    icon: XCircle,
    className:
      'data-[active=true]:border-danger/35 data-[active=true]:bg-danger/10 data-[active=true]:text-danger',
  },
]

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  pipeline?: PipelineWithStages | null
  /** Quantos negócios cada etapa tem (id da etapa → total). Etapa com negócio não pode ser removida. */
  dealCountsByStage?: Record<string, number>
  onSaveSuccess?: () => void
}

function normalizeStatusKind(stage: {
  status_kind?: string
  name: string
  color?: string
}): StageStatusKind {
  if (stage.status_kind === 'won' || stage.status_kind === 'lost' || stage.status_kind === 'open') {
    return stage.status_kind
  }

  const lowerName = stage.name.toLowerCase()
  if (lowerName.includes('ganho') || stage.color === 'emerald') return 'won'
  if (lowerName.includes('perdido') || stage.color === 'rose') return 'lost'
  return 'open'
}

function getValidationMessage(stages: StageFormData[]) {
  const wonCount = stages.filter((stage) => stage.status_kind === 'won').length
  const lostCount = stages.filter((stage) => stage.status_kind === 'lost').length

  if (stages.length < 2) return 'Crie pelo menos duas etapas.'
  if (stages.some((stage) => !stage.name.trim())) return 'Toda etapa precisa de um nome.'
  const names = stages.map((stage) => stage.name.trim().toLowerCase())
  if (new Set(names).size !== names.length) return 'Há duas etapas com o mesmo nome.'
  if (wonCount !== 1 && lostCount !== 1) return 'Escolha uma etapa ganha e uma etapa perdida.'
  if (wonCount !== 1) return 'Escolha exatamente uma etapa como venda ganha.'
  if (lostCount !== 1) return 'Escolha exatamente uma etapa como venda perdida.'
  return null
}

export function PipelineSettingsModal({ open, onOpenChange, pipeline, dealCountsByStage = {}, onSaveSuccess }: Props) {
  const router = useRouter()
  const [formData, setFormData] = useState<PipelineFormData>({ name: '', stages: [] })
  const [isPending, startTransition] = useTransition()
  const [pendingAction, setPendingAction] = useState<'save' | 'delete' | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  /** Texto do servidor pedindo confirmação ao mudar o tipo de uma etapa que tem negócios. */
  const [statusChangeWarning, setStatusChangeWarning] = useState<string | null>(null)
  const pipelineDealCount = formData.stages.reduce((sum, stage) => sum + (stage.id ? dealCountsByStage[stage.id] ?? 0 : 0), 0)

  const validationMessage = useMemo(() => getValidationMessage(formData.stages), [formData.stages])
  const canSave = Boolean(formData.name.trim()) && !validationMessage && !isPending
  const openStagesCount = formData.stages.filter((stage) => stage.status_kind === 'open').length
  const wonStage = formData.stages.find((stage) => stage.status_kind === 'won')
  const lostStage = formData.stages.find((stage) => stage.status_kind === 'lost')

  function handleDelete() {
    if (!formData.id) return
    const pipelineId = formData.id

    setPendingAction('delete')
    startTransition(async () => {
      try {
        const res = await deletePipeline(pipelineId)
        if (res.error) {
          toast.error(res.error)
          return
        }
        toast.success('Funil excluído')
        setConfirmDelete(false)
        onOpenChange(false)

        const params = new URLSearchParams(window.location.search)
        if (params.get('id') === pipelineId) {
          router.push('/pipeline')
        } else {
          router.refresh()
        }

        onSaveSuccess?.()
      } catch {
        toast.error('Não foi possível excluir o funil. Verifique a conexão e tente de novo.')
      } finally {
        setPendingAction(null)
      }
    })
  }

  useEffect(() => {
    if (!open) return
    setConfirmDelete(false)
    setStatusChangeWarning(null)

    if (pipeline) {
      setFormData({
        id: pipeline.id,
        name: pipeline.name,
        stages: [...pipeline.stages]
          .sort((a, b) => a.order_index - b.order_index)
          .map((stage) => ({
            id: stage.id,
            name: stage.name,
            color: stage.color,
            order_index: stage.order_index,
            status_kind: normalizeStatusKind(stage),
          })),
      })
      return
    }

    setFormData({
      name: 'Novo Funil',
      stages: DEFAULT_STAGES.map((stage) => ({ ...stage })),
    })
  }, [open, pipeline])

  function handleSave(confirmStatusChange = false) {
    const message = !formData.name.trim() ? 'Dê um nome ao funil.' : getValidationMessage(formData.stages)
    if (message) {
      toast.error(message)
      return
    }
    // Etapa com negócio não pode sumir: o servidor recusaria no meio do salvar.
    const keptIds = new Set(formData.stages.map((stage) => stage.id).filter(Boolean))
    const removedWithDeals = (pipeline?.stages ?? []).filter((stage) => !keptIds.has(stage.id) && (dealCountsByStage[stage.id] ?? 0) > 0)
    if (removedWithDeals.length > 0) {
      const first = removedWithDeals[0]
      toast.error(`Mova os ${dealCountsByStage[first.id]} negócio(s) da etapa "${first.name}" antes de removê-la.`)
      return
    }

    const payload: SavePipelineInput = {
      name: formData.name.trim(),
      stages: formData.stages.map((stage, index) => ({
        id: stage.id,
        name: stage.name.trim(),
        color: stage.color,
        status_kind: stage.status_kind,
        order_index: index,
      })),
    }

    setPendingAction('save')
    startTransition(async () => {
      try {
        const res = formData.id
          ? await updatePipeline(formData.id, payload, confirmStatusChange ? { confirmStatusChange: true } : undefined)
          : await createPipeline(payload)

        if ('needsConfirmation' in res && res.needsConfirmation) {
          // Mudar ganho/perda/em andamento de uma etapa com negócios muda o status
          // deles: o servidor pede confirmação antes.
          setStatusChangeWarning(res.error ?? 'Mudar o tipo desta etapa altera o status dos negócios dela. Continuar?')
        } else if (res.error) {
          toast.error(res.error)
        } else {
          setStatusChangeWarning(null)
          toast.success(formData.id ? 'Funil atualizado' : 'Funil criado')
          onOpenChange(false)
          onSaveSuccess?.()
        }
      } catch {
        toast.error('Não foi possível salvar o funil. Verifique a conexão e tente de novo.')
      } finally {
        setPendingAction(null)
      }
    })
  }

  function addStage() {
    setFormData((prev) => ({
      ...prev,
      stages: [
        ...prev.stages,
        {
          name: 'Nova etapa',
          color: 'slate',
          order_index: prev.stages.length,
          status_kind: 'open',
        },
      ],
    }))
  }

  function removeStage(index: number) {
    const stage = formData.stages[index]
    const count = stage?.id ? dealCountsByStage[stage.id] ?? 0 : 0
    if (count > 0) {
      toast.error(`A etapa "${stage.name}" tem ${count} negócio(s). Mova-os para outra etapa antes de removê-la.`)
      return
    }
    setFormData((prev) => ({
      ...prev,
      stages: prev.stages.filter((_, stageIndex) => stageIndex !== index),
    }))
  }

  function moveStage(index: number, direction: 'up' | 'down') {
    if (direction === 'up' && index === 0) return
    if (direction === 'down' && index === formData.stages.length - 1) return

    const newStages = [...formData.stages]
    const swapIndex = direction === 'up' ? index - 1 : index + 1
    ;[newStages[index], newStages[swapIndex]] = [newStages[swapIndex], newStages[index]]
    setFormData((prev) => ({ ...prev, stages: newStages }))
  }

  function updateStageName(index: number, name: string) {
    setFormData((prev) => {
      const stages = [...prev.stages]
      stages[index] = { ...stages[index], name }
      return { ...prev, stages }
    })
  }

  function updateStageStatus(index: number, statusKind: StageStatusKind) {
    setFormData((prev) => ({
      ...prev,
      stages: prev.stages.map((stage, stageIndex) => {
        if (stageIndex === index) return { ...stage, status_kind: statusKind }
        if (statusKind !== 'open' && stage.status_kind === statusKind) return { ...stage, status_kind: 'open' }
        return stage
      }),
    }))
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-h-[calc(100dvh-24px)] overflow-hidden rounded-[24px] p-0"
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 0,
          padding: 0,
          width: 'min(960px, calc(100vw - 24px))',
          maxWidth: 'none',
        }}
      >
        <DialogHeader className="border-b border-ink/8 px-5 pb-4 pr-12 pt-6 sm:px-7 sm:pr-14">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-2">
              <DialogTitle>{formData.id ? 'Editar Funil' : 'Novo Funil'}</DialogTitle>
              <DialogDescription className="max-w-[640px]">
                Configure as etapas e defina onde o funil considera venda ganha ou perdida.
              </DialogDescription>
            </div>

            {validationMessage || !formData.name.trim() ? (
              <span className="inline-flex w-fit rounded-full border border-warning/20 bg-warning/10 px-3 py-1 text-xs font-semibold text-warning">
                {validationMessage ? 'Ajuste necessário' : 'Dê um nome ao funil'}
              </span>
            ) : (
              <span className="inline-flex w-fit rounded-full border border-success/20 bg-success/10 px-3 py-1 text-xs font-semibold text-success">
                Pronto para salvar
              </span>
            )}
          </div>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-7">
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
            <div className="space-y-2">
              <Label htmlFor="pipeline-name">Nome do funil</Label>
              <Input
                id="pipeline-name"
                value={formData.name}
                onChange={(event) => setFormData((prev) => ({ ...prev, name: event.target.value }))}
                placeholder="Ex: Funil Comercial Principal"
                className="h-12 text-[15px]"
              />
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-2">
              <SummaryTile label="Etapas" value={formData.stages.length} />
              <SummaryTile label="Abertas" value={openStagesCount} />
              <SummaryTile label="Etapa de ganho" value={wonStage?.name ?? '-'} tone="success" />
              <SummaryTile label="Etapa de perda" value={lostStage?.name ?? '-'} tone="danger" />
            </div>
          </div>

          {validationMessage && (
            <div className="mt-4 rounded-2xl border border-warning/20 bg-warning/10 px-4 py-3 text-sm text-warning">
              {validationMessage}
            </div>
          )}

          <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <Label>Etapas do funil</Label>
              <p className="mt-1 text-xs leading-5 text-slate">
                Reordene, renomeie e escolha o papel de cada etapa no cálculo do dashboard.
              </p>
            </div>

            <Button
              variant="outline"
              size="sm"
              type="button"
              onClick={addStage}
              className="h-10 w-full border-dashed sm:w-auto"
            >
              <Plus className="h-4 w-4" />
              Adicionar etapa
            </Button>
          </div>

          <div className="mt-3 space-y-3">
            {formData.stages.map((stage, index) => (
              <div
                key={stage.id ?? `new-${index}`}
                className="rounded-2xl border border-ink/10 bg-[rgb(var(--pf-ink)/0.025)] p-3 sm:p-4"
              >
                <div className="grid gap-3 lg:grid-cols-[44px_minmax(180px,1fr)_minmax(330px,420px)_108px] lg:items-end">
                  <div className="flex items-center justify-between lg:block">
                    <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-ink/10 bg-ink/5 text-xs font-bold text-geyser">
                      {index + 1}
                    </span>
                    <div className="flex gap-1 lg:hidden">
                      <StageMoveButtons
                        index={index}
                        stagesLength={formData.stages.length}
                        moveStage={moveStage}
                        removeStage={removeStage}
                        removeBlocked={!!stage.id && (dealCountsByStage[stage.id] ?? 0) > 0}
                      />
                    </div>
                  </div>

                  <div className="min-w-0 space-y-1.5">
                    <Label htmlFor={`stage-name-${index}`} className="text-xs text-slate">Nome da etapa</Label>
                    <Input
                      id={`stage-name-${index}`}
                      value={stage.name}
                      onChange={(event) => updateStageName(index, event.target.value)}
                      placeholder="Nome da etapa"
                      aria-invalid={!stage.name.trim()}
                      className="h-11"
                    />
                    {stage.id && (dealCountsByStage[stage.id] ?? 0) > 0 && (
                      <p className="text-[11px] text-slate">
                        {dealCountsByStage[stage.id]} negócio(s) nesta etapa
                      </p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <Label className="text-xs text-slate">Tipo da etapa</Label>
                    <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-ink/8 bg-bunker/70 p-1">
                      {STATUS_OPTIONS.map((option) => {
                        const Icon = option.icon
                        const active = stage.status_kind === option.value

                        return (
                          <button
                            key={option.value}
                            type="button"
                            data-active={active}
                            onClick={() => updateStageStatus(index, option.value)}
                            className={cn(
                              'flex h-12 min-w-0 items-center justify-center gap-1.5 rounded-lg border border-transparent px-2 text-xs font-semibold text-slate transition-colors hover:bg-surface hover:text-geyser sm:h-11',
                              option.className
                            )}
                            title={option.description}
                            aria-pressed={active}
                          >
                            <Icon className="h-3.5 w-3.5 shrink-0" />
                            <span className="truncate">{option.label}</span>
                          </button>
                        )
                      })}
                    </div>
                  </div>

                  <div className="hidden justify-end gap-1 lg:flex">
                    <StageMoveButtons
                      index={index}
                      stagesLength={formData.stages.length}
                      moveStage={moveStage}
                      removeStage={removeStage}
                      removeBlocked={!!stage.id && (dealCountsByStage[stage.id] ?? 0) > 0}
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="flex flex-col-reverse gap-3 border-t border-ink/8 bg-bunker/80 px-5 py-4 sm:flex-row sm:items-center sm:justify-end sm:px-7">
          {statusChangeWarning && (
            <div role="alertdialog" aria-label="Confirmar mudança de tipo de etapa" className="flex w-full flex-col gap-2 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 sm:mr-auto sm:w-auto sm:flex-row sm:items-center">
              <span className="text-xs text-geyser">{statusChangeWarning}</span>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" type="button" onClick={() => setStatusChangeWarning(null)} disabled={isPending}>
                  Cancelar
                </Button>
                <Button size="sm" type="button" onClick={() => handleSave(true)} disabled={isPending}>
                  {pendingAction === 'save' ? 'Salvando...' : 'Confirmar e salvar'}
                </Button>
              </div>
            </div>
          )}
          {!statusChangeWarning && formData.id && (
            confirmDelete ? (
              <div className="flex w-full flex-col gap-2 rounded-xl border border-danger/30 bg-danger/5 p-3 sm:mr-auto sm:w-auto sm:flex-row sm:items-center">
                <span className="text-xs text-geyser">
                  {pipelineDealCount > 0
                    ? `Este funil tem ${pipelineDealCount} negócio(s). Mova ou exclua esses negócios antes de excluir o funil.`
                    : 'Excluir este funil? Não dá para desfazer.'}
                </span>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" type="button" onClick={() => setConfirmDelete(false)} disabled={isPending}>
                    Cancelar
                  </Button>
                  <Button variant="destructive" size="sm" type="button" onClick={handleDelete} disabled={isPending || pipelineDealCount > 0}>
                    {pendingAction === 'delete' ? 'Excluindo...' : 'Excluir funil'}
                  </Button>
                </div>
              </div>
            ) : (
              <Button
                variant="destructive"
                type="button"
                onClick={() => setConfirmDelete(true)}
                disabled={isPending}
                className="w-full sm:mr-auto sm:w-auto"
              >
                Excluir funil
              </Button>
            )
          )}

          <div className="flex w-full items-center justify-end gap-2 sm:w-auto">
            <Button
              variant="outline"
              type="button"
              onClick={() => onOpenChange(false)}
              disabled={isPending}
              className="flex-1 sm:flex-none"
            >
              Cancelar
            </Button>
            <Button
              type="button"
              onClick={() => handleSave()}
              disabled={!canSave}
              className="flex-1 sm:flex-none"
            >
              {pendingAction === 'save' ? 'Salvando...' : 'Salvar funil'}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

function SummaryTile({
  label,
  value,
  tone = 'neutral',
}: {
  label: string
  value: number | string
  tone?: 'neutral' | 'success' | 'danger'
}) {
  return (
    <div
      className={cn(
        'min-w-0 rounded-xl border border-ink/10 bg-ink/[0.03] px-3 py-2.5',
        tone === 'success' && 'border-success/20 bg-success/5',
        tone === 'danger' && 'border-danger/20 bg-danger/5'
      )}
    >
      <p className="text-[11px] font-semibold uppercase text-slate">{label}</p>
      <p
        className={cn(
          'mt-1 truncate text-sm font-bold text-geyser',
          tone === 'success' && 'text-success',
          tone === 'danger' && 'text-danger'
        )}
      >
        {value}
      </p>
    </div>
  )
}

function StageMoveButtons({
  index,
  stagesLength,
  moveStage,
  removeStage,
  removeBlocked = false,
}: {
  index: number
  stagesLength: number
  moveStage: (index: number, direction: 'up' | 'down') => void
  removeStage: (index: number) => void
  removeBlocked?: boolean
}) {
  return (
    <>
      <Button
        variant="ghost"
        size="icon-sm"
        type="button"
        onClick={() => moveStage(index, 'up')}
        disabled={index === 0}
        title="Mover para cima"
        aria-label="Mover etapa para cima"
      >
        <ChevronUp className="h-4 w-4" />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        type="button"
        onClick={() => moveStage(index, 'down')}
        disabled={index === stagesLength - 1}
        title="Mover para baixo"
        aria-label="Mover etapa para baixo"
      >
        <ChevronDown className="h-4 w-4" />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        type="button"
        className="text-danger hover:text-danger"
        onClick={() => removeStage(index)}
        disabled={stagesLength <= 2 || removeBlocked}
        title={removeBlocked ? 'Esta etapa tem negócios: mova-os antes de remover' : 'Remover etapa'}
        aria-label="Remover etapa"
      >
        <Trash2 className="h-4 w-4" />
      </Button>
    </>
  )
}
