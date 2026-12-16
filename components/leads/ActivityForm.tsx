'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Phone, Mail, Video, FileText } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import { useFormatters } from '@/components/providers/workspace-locale-provider'
import { fromDateTimeLocalValue, toDateTimeLocalValue } from '@/lib/utils/locale'
import { createActivity, updateActivity, type ActivityRow, type DbActivityType } from '@/lib/actions/activities'

interface ActivityFormProps {
  leadId: string
  /** Atividade existente para editar; sem ela, o formulário cria uma nova. */
  activity?: ActivityRow
  onSuccess: (saved?: { type: DbActivityType; title: string; description: string | null; occurred_at: string }) => void
  onCancel?: () => void
}

const ACTIVITY_TYPES: { value: DbActivityType; label: string; icon: React.ElementType }[] = [
  { value: 'call', label: 'Ligação', icon: Phone },
  { value: 'email', label: 'E-mail', icon: Mail },
  { value: 'meeting', label: 'Reunião', icon: Video },
  { value: 'note', label: 'Nota', icon: FileText },
]

export function ActivityForm({ leadId, activity, onSuccess, onCancel }: ActivityFormProps) {
  const router = useRouter()
  const fmt = useFormatters()
  const [type, setType] = useState<DbActivityType>(activity?.type ?? 'call')
  const [title, setTitle] = useState(activity?.title ?? '')
  const [description, setDescription] = useState(activity?.description ?? '')
  // Data e hora "de parede" no fuso do workspace; começa em agora.
  const [occurredAt, setOccurredAt] = useState(() => toDateTimeLocalValue(activity ? new Date(activity.occurred_at) : new Date(), fmt.timezone))
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    const cleanTitle = title.trim()
    if (!cleanTitle) {
      setError('Informe o título.')
      return
    }
    const iso = fromDateTimeLocalValue(occurredAt, fmt.timezone)
    if (!iso) {
      setError('Informe uma data e hora válidas.')
      return
    }
    if (new Date(iso).getTime() > Date.now() + 5 * 60 * 1000) {
      setError('A data da atividade não pode estar no futuro.')
      return
    }

    startTransition(async () => {
      const payload = {
        type,
        title: cleanTitle,
        description: description.trim() || undefined,
        occurred_at: iso,
      }
      const result = activity
        ? await updateActivity(leadId, activity.id, payload)
        : await createActivity(leadId, payload)

      if (result.error) {
        setError(result.error)
        toast.error(result.error)
      } else {
        toast.success(activity ? 'Atividade salva.' : 'Atividade registrada.')
        if (!activity) {
          setTitle('')
          setDescription('')
        }
        onSuccess({ type, title: cleanTitle, description: description.trim() || null, occurred_at: iso })
        router.refresh()
      }
    })
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Tipo de atividade">
        {ACTIVITY_TYPES.map(({ value, label, icon: Icon }) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={type === value}
            onClick={() => setType(value)}
            className={cn(
              'flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              type === value
                ? 'border-brand-light bg-primary text-primary-foreground'
                : 'border-border bg-background text-muted-foreground hover:border-border/80 hover:text-foreground',
            )}
          >
            <Icon className="h-3 w-3 shrink-0" />
            {label}
          </button>
        ))}
      </div>

      <div className="grid gap-4 sm:grid-cols-[1fr_200px]">
        <div className="space-y-1.5">
          <Label htmlFor="activity-title" className="text-xs font-medium text-muted-foreground">
            Título
          </Label>
          <Input
            id="activity-title"
            placeholder="Ex.: Ligação de prospecção"
            className="font-medium"
            maxLength={255}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="activity-when" className="text-xs font-medium text-muted-foreground">
            Data e hora
          </Label>
          <Input
            id="activity-when"
            type="datetime-local"
            lang="pt-BR"
            value={occurredAt}
            max={toDateTimeLocalValue(new Date(), fmt.timezone)}
            onChange={(e) => setOccurredAt(e.target.value)}
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="activity-desc" className="text-xs font-medium text-muted-foreground">
          Descrição <span className="font-normal">(opcional)</span>
        </Label>
        <Textarea
          id="activity-desc"
          placeholder="Detalhes adicionais…"
          className="min-h-[80px] resize-none text-sm"
          maxLength={5000}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </div>

      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

      <div className="flex gap-2">
        {onCancel && (
          <Button type="button" variant="outline" onClick={onCancel} disabled={isPending}>
            Cancelar
          </Button>
        )}
        <Button type="submit" className="flex-1" disabled={!title.trim() || isPending}>
          {isPending ? 'Salvando…' : 'Salvar atividade'}
        </Button>
      </div>
    </form>
  )
}
