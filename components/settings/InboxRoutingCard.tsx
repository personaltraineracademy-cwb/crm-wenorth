'use client'

import { useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { GitBranch, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { saveInboxRouting, type InboxRoutingOptions, type InboxRoutingSettings } from '@/lib/actions/inbox-routing'

interface Props {
  options: InboxRoutingOptions
}

/** Valor do seletor para "deixar no padrão" (o banco guarda vazio). */
const DEFAULT_VALUE = 'padrao'

function sameSettings(a: InboxRoutingSettings, b: InboxRoutingSettings) {
  return a.autoLeadEnabled === b.autoLeadEnabled && a.pipelineId === b.pipelineId && a.stageId === b.stageId && a.ownerId === b.ownerId
}

/**
 * "Novas conversas": para onde vai o lead de cada conversa que chega pelos canais.
 * Por padrão, toda conversa nova vira um lead e um negócio na primeira etapa do
 * funil padrão; aqui o administrador escolhe outro funil, etapa e responsável,
 * ou desliga a criação automática.
 */
export function InboxRoutingCard({ options }: Props) {
  const router = useRouter()
  const [saved, setSaved] = useState<InboxRoutingSettings>(options.settings)
  const [draft, setDraft] = useState<InboxRoutingSettings>(options.settings)
  const [isSaving, startSaving] = useTransition()

  const { pipelines, people } = options
  const defaultPipeline = pipelines[0] ?? null
  // Funil escolhido que foi apagado depois volta para o padrão, como no banco.
  const pipeline = pipelines.find((item) => item.id === draft.pipelineId) ?? defaultPipeline
  const explicitPipeline = pipelines.some((item) => item.id === draft.pipelineId)

  const pipelineItems = useMemo(
    () => pipelines.map((item, index) => ({ value: item.id, label: index === 0 ? `${item.name} (padrão)` : item.name })),
    [pipelines]
  )

  const stageItems = useMemo(
    () => [
      { value: DEFAULT_VALUE, label: pipeline?.stages[0] ? `Primeira etapa (${pipeline.stages[0].name})` : 'Primeira etapa do funil' },
      ...(pipeline?.stages ?? []).map((stage) => ({ value: stage.id, label: stage.name })),
    ],
    [pipeline]
  )

  // Só pode ser responsável quem enxerga o funil: administradores e membros do funil.
  const ownerItems = useMemo(() => {
    const allowed = people.filter((person) => person.isAdmin || (pipeline?.memberIds.includes(person.id) ?? false))
    return [
      { value: DEFAULT_VALUE, label: 'Quem conectou o canal' },
      ...allowed.map((person) => ({ value: person.id, label: person.name })),
    ]
  }, [people, pipeline])

  const stageValue = draft.stageId && pipeline?.stages.some((stage) => stage.id === draft.stageId) ? draft.stageId : DEFAULT_VALUE
  const ownerValue = draft.ownerId && ownerItems.some((item) => item.value === draft.ownerId) ? draft.ownerId : DEFAULT_VALUE

  // O que será gravado: opções que deixaram de valer voltam para o padrão.
  const toSave: InboxRoutingSettings = {
    autoLeadEnabled: draft.autoLeadEnabled,
    pipelineId: explicitPipeline ? draft.pipelineId : null,
    stageId: explicitPipeline && stageValue !== DEFAULT_VALUE ? stageValue : null,
    ownerId: ownerValue !== DEFAULT_VALUE ? ownerValue : null,
  }
  const dirty = !sameSettings(toSave, saved)

  function choosePipeline(pipelineId: string) {
    const next = pipelines.find((item) => item.id === pipelineId)
    if (!next) return
    setDraft((current) => ({
      ...current,
      // O funil padrão é gravado vazio: se um dia ele mudar, a regra acompanha.
      pipelineId: next.id === defaultPipeline?.id ? null : next.id,
      // Etapa é de um funil só; responsável sem acesso ao novo funil também sai.
      stageId: null,
      ownerId:
        current.ownerId && people.some((person) => person.id === current.ownerId && (person.isAdmin || next.memberIds.includes(person.id)))
          ? current.ownerId
          : null,
    }))
  }

  function chooseStage(stageId: string) {
    setDraft((current) => ({
      ...current,
      stageId: stageId === DEFAULT_VALUE ? null : stageId,
      // Etapa escolhida precisa do funil gravado junto.
      pipelineId: stageId === DEFAULT_VALUE ? current.pipelineId : (pipeline?.id ?? current.pipelineId),
    }))
  }

  function save() {
    startSaving(async () => {
      const { error } = await saveInboxRouting(toSave)
      if (error) {
        toast.error(error)
        return
      }
      setSaved(toSave)
      setDraft(toSave)
      toast.success('Destino das novas conversas salvo.')
      router.refresh()
    })
  }

  const enabled = draft.autoLeadEnabled
  const stageName = stageValue === DEFAULT_VALUE ? pipeline?.stages[0]?.name : pipeline?.stages.find((stage) => stage.id === stageValue)?.name

  return (
    <section
      className="rounded-2xl p-5 sm:p-6"
      style={{ background: 'rgb(var(--pf-surface))', border: '1px solid rgb(var(--pf-line)/0.09)' }}
      aria-labelledby="novas-conversas-titulo"
    >
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-brand-light/20 bg-brand-light/10 text-brand-light">
            <GitBranch className="h-5 w-5" />
          </div>
          <div>
            <h3 id="novas-conversas-titulo" className="text-sm font-semibold text-geyser">Novas conversas</h3>
            <p className="mt-0.5 text-xs leading-5 text-slate">
              Toda conversa nova que chega pelos canais vira um lead e um negócio no funil escolhido aqui. No WhatsApp
              por QR code, isso vale também para as conversas que você começa pelo celular.
            </p>
          </div>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label="Criar lead e negócio automaticamente"
          disabled={isSaving}
          onClick={() => setDraft((current) => ({ ...current, autoLeadEnabled: !current.autoLeadEnabled }))}
          className={`relative mt-1 h-6 w-11 shrink-0 rounded-full transition-colors outline-none focus-visible:ring-4 focus-visible:ring-brand-light/20 disabled:opacity-60 ${
            enabled ? 'bg-brand-light' : 'bg-[rgb(var(--pf-line)/0.18)]'
          }`}
        >
          <span
            className={`absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white transition-transform ${enabled ? 'translate-x-5' : 'translate-x-0'}`}
          />
        </button>
      </div>

      {pipelines.length === 0 ? (
        <p className="mt-5 text-xs leading-5 text-slate">
          Este workspace ainda não tem funil. Crie um funil para as conversas novas virarem negócios.
        </p>
      ) : (
        <>
          <div className={`mt-5 grid grid-cols-1 gap-4 md:grid-cols-3 ${enabled ? '' : 'opacity-50'}`}>
            <div className="space-y-1.5">
              <Label>Funil</Label>
              <Select
                items={pipelineItems}
                value={pipeline?.id ?? ''}
                onValueChange={(value) => { if (value) choosePipeline(value) }}
                disabled={!enabled || isSaving}
              >
                <SelectTrigger className="w-full" aria-label="Funil">
                  <SelectValue placeholder="Escolha o funil" />
                </SelectTrigger>
                <SelectContent>
                  {pipelineItems.map((item) => (
                    <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label>Etapa de entrada</Label>
              <Select
                items={stageItems}
                value={stageValue}
                onValueChange={(value) => { if (value) chooseStage(value) }}
                disabled={!enabled || isSaving}
              >
                <SelectTrigger className="w-full" aria-label="Etapa de entrada">
                  <SelectValue placeholder="Escolha a etapa" />
                </SelectTrigger>
                <SelectContent>
                  {stageItems.map((item) => (
                    <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label>Responsável</Label>
              <Select
                items={ownerItems}
                value={ownerValue}
                onValueChange={(value) => {
                  if (value) setDraft((current) => ({ ...current, ownerId: value === DEFAULT_VALUE ? null : value }))
                }}
                disabled={!enabled || isSaving}
              >
                <SelectTrigger className="w-full" aria-label="Responsável">
                  <SelectValue placeholder="Escolha o responsável" />
                </SelectTrigger>
                <SelectContent>
                  {ownerItems.map((item) => (
                    <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <p className="mt-4 text-xs leading-5 text-slate">
            {enabled ? (
              <>
                Cada contato novo entra em <strong className="text-geyser">{pipeline?.name}</strong>
                {stageName ? <> na etapa <strong className="text-geyser">{stageName}</strong></> : null}. Se o contato já
                for um lead com negócio aberto, a conversa é ligada a esse negócio, sem duplicar.
              </>
            ) : (
              <>Desligado: as conversas chegam na caixa de entrada sem criar lead nem negócio. Dá para ligar cada uma a um lead manualmente.</>
            )}
          </p>
        </>
      )}

      <div className="mt-5 flex justify-end">
        <Button size="sm" onClick={save} disabled={!dirty || isSaving}>
          {isSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          {isSaving ? 'Salvando…' : 'Salvar'}
        </Button>
      </div>
    </section>
  )
}
