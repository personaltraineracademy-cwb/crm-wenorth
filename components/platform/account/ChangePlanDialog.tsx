'use client'

import { useId, useState, useTransition, type FormEvent, type TransitionStartFunction } from 'react'
import { AlertTriangle, ExternalLink, Info } from 'lucide-react'
import { toast } from 'sonner'
import { Button, buttonVariants } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { changeAccountPlan } from '@/lib/actions/platform'
import {
  DURATIONS,
  NOTE_MAX,
  downgradeEffects,
  reasonsFor,
  type Duration,
  type Plan,
  type PlanLimits,
  type Usage,
} from '@/lib/platform/plan-rules'
import { addDays, createFormatters, isDayKey } from '@/lib/utils/locale'
import { cn } from '@/lib/utils/cn'

export interface ChangePlanProps {
  accountId: string
  accountName: string
  plan: Plan
  /** Pago pelo Stripe: a troca não é feita aqui. */
  isPaid: boolean
  stripeUrl: string | null
  grant: { reason: string; note: string | null; expiresOn: string | null } | null
  usage: Usage
  limits: PlanLimits
  /** Hoje em Brasília ('AAAA-MM-DD'), vindo do servidor. */
  today: string
  lastEventId: number | null
}

const format = createFormatters()

export function ChangePlanDialog({ trigger = 'secondary', className, ...props }: ChangePlanProps & { trigger?: 'secondary' | 'default'; className?: string }) {
  const [open, setOpen] = useState(false)
  const [saving, startSaving] = useTransition()
  return (
    // Salvando não fecha: se a troca falhar, o aviso precisa de um lugar para aparecer.
    <Dialog open={open} onOpenChange={(next) => { if (!saving) setOpen(next) }}>
      <DialogTrigger render={<Button type="button" variant={trigger} className={className} />}>Alterar plano</DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        {/* Montado só com a janela aberta: sempre começa do plano atual, sem sobra da vez anterior. */}
        {props.isPaid ? <PaidNotice {...props} onClose={() => setOpen(false)} /> : <PlanForm {...props} saving={saving} startSaving={startSaving} onClose={() => setOpen(false)} />}
      </DialogContent>
    </Dialog>
  )
}

function PaidNotice({ accountName, stripeUrl, grant, onClose }: ChangePlanProps & { onClose: () => void }) {
  return (
    <>
      <DialogHeader>
        <DialogTitle>Plano pago pelo cliente</DialogTitle>
        <DialogDescription>
          {accountName} paga o Pro pelo Stripe. Para cancelar, dar desconto ou devolver um pagamento, use o painel do Stripe: trocar só
          aqui deixaria o cliente pagando sem receber. Quando a assinatura acabar, a conta{' '}
          {grant ? `segue no Pro liberado pela equipe${grant.expiresOn ? ` até ${format.date(grant.expiresOn)}` : ''}` : 'volta sozinha para o Grátis'}.
        </DialogDescription>
      </DialogHeader>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>Fechar</Button>
        {stripeUrl && (
          <a href={stripeUrl} target="_blank" rel="noreferrer" className={buttonVariants()}>
            Abrir no Stripe <ExternalLink aria-hidden />
          </a>
        )}
      </DialogFooter>
    </>
  )
}

function PlanForm({
  accountId, accountName, plan: current, grant, usage, limits, today, lastEventId, saving, startSaving, onClose,
}: ChangePlanProps & { saving: boolean; startSaving: TransitionStartFunction; onClose: () => void }) {
  const id = useId()
  // A troca que a pessoa viu ao abrir a janela. A ficha se atualiza por baixo quando o banco avisa que
  // o plano mudou; sem guardar isto, um segundo clique passaria por cima da troca de outra pessoa.
  const [seenEvent] = useState(lastEventId)
  const outdated = seenEvent !== lastEventId
  const [plan, setPlan] = useState<Plan>('pro')
  const [duration, setDuration] = useState<Duration>(grant ? (grant.expiresOn ? 'date' : 'none') : '30')
  const [customDate, setCustomDate] = useState(grant?.expiresOn ?? addDays(today, 30))
  const [reasons, setReasons] = useState<Record<Plan, string | null>>({ pro: grant?.reason ?? null, free: null })
  const [notes, setNotes] = useState<Record<Plan, string>>({ pro: grant?.note ?? '', free: '' })
  const [problem, setProblem] = useState<{ field: 'reason' | 'note' | 'date' | null; message: string } | null>(null)

  const reason = reasons[plan]
  const note = notes[plan]
  const expiresOn = duration === 'none' ? null : duration === 'date' ? customDate : addDays(today, Number(duration))
  const dateOk = expiresOn === null || (isDayKey(expiresOn) && expiresOn >= today && expiresOn <= addDays(today, 3650))
  const until = expiresOn && dateOk ? format.date(expiresOn) : null
  const effects = downgradeEffects(usage, limits)
  const invalid = (field: 'reason' | 'note' | 'date') => problem?.field === field

  function choosePlan(next: Plan) {
    setPlan(next)
    setProblem(null)
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (saving) return
    if (plan === 'pro' && !dateOk) return setProblem({ field: 'date', message: 'Escolha uma data de hoje em diante (até 10 anos).' })
    if (!reason) return setProblem({ field: 'reason', message: 'Escolha o motivo da troca.' })
    if (reason === 'outro' && !note.trim()) return setProblem({ field: 'note', message: 'Escreva qual foi o motivo.' })
    setProblem(null)
    startSaving(async () => {
      try {
        const { error } = await changeAccountPlan({
          workspaceId: accountId,
          plan,
          reason,
          note: note.trim(),
          expiresOn: plan === 'pro' ? expiresOn : null,
          seenEvent,
        })
        if (error) return setProblem({ field: null, message: error })
        toast.success(plan === 'free' ? `${accountName} voltou para o Grátis.` : `${accountName} está no Pro${until ? ` até ${until}` : ', sem prazo para acabar'}.`)
        onClose()
      } catch {
        setProblem({ field: null, message: 'Não foi possível falar com o servidor. Confira a conexão e tente de novo.' })
      }
    })
  }

  const action = plan === 'free' ? 'Voltar para o Grátis' : current === 'pro' ? 'Salvar mudança' : until ? `Liberar o Pro até ${until}` : 'Liberar o Pro'
  const problemId = `${id}-problem`

  return (
    <form onSubmit={submit} className="contents" noValidate>
      <DialogHeader>
        <DialogTitle>Alterar plano</DialogTitle>
        <DialogDescription>
          {accountName} está no <strong className="font-semibold text-geyser">{current === 'pro' ? 'Pro' : 'Grátis'}</strong>
          {grant?.expiresOn ? ` até ${format.date(grant.expiresOn)}` : ''}.
        </DialogDescription>
      </DialogHeader>

      <div className="grid gap-5">
        {current === 'pro' && (
          <fieldset className="grid gap-2 sm:grid-cols-2">
            <legend className="mb-2 text-[13px] font-medium leading-none text-geyser">O que você quer fazer?</legend>
            {([['pro', 'Continuar no Pro', 'Mudar o prazo ou o motivo'], ['free', 'Voltar para o Grátis', `Até ${limits.leads} leads, ${limits.people} pessoas e ${limits.channels} canal`]] as const).map(([value, title, text]) => (
              <Choice key={value} name={`${id}-plan`} checked={plan === value} onChange={() => choosePlan(value)} title={title} text={text} />
            ))}
          </fieldset>
        )}

        {plan === 'pro' && (
          <fieldset>
            <legend className="mb-2 text-[13px] font-medium leading-none text-geyser">Até quando vale?</legend>
            <div className="flex flex-wrap gap-2">
              {DURATIONS.map((d) => (
                <Choice key={d.value} compact name={`${id}-duration`} checked={duration === d.value} onChange={() => { setDuration(d.value); if (invalid('date')) setProblem(null) }} title={d.label} />
              ))}
            </div>
            {duration === 'date' && (
              <Input
                type="date"
                className="mt-3 sm:w-52"
                aria-label="Último dia no Pro"
                value={customDate}
                min={today}
                onChange={(event) => { setCustomDate(event.target.value); if (invalid('date')) setProblem(null) }}
                aria-invalid={invalid('date') || undefined}
                aria-describedby={invalid('date') ? problemId : undefined}
              />
            )}
          </fieldset>
        )}

        <div className="grid gap-2">
          <Label htmlFor={`${id}-reason`}>Motivo</Label>
          <Select key={plan} items={reasonsFor(plan).map((r) => ({ value: r.value, label: r.label }))} value={reason} onValueChange={(value) => { setReasons((all) => ({ ...all, [plan]: value })); setProblem(null) }}>
            <SelectTrigger id={`${id}-reason`} className="w-full" aria-invalid={invalid('reason') || undefined} aria-describedby={invalid('reason') ? problemId : undefined}>
              <SelectValue placeholder="Escolha o motivo" />
            </SelectTrigger>
            <SelectContent>
              {reasonsFor(plan).map((r) => (
                <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="grid gap-2">
          <Label htmlFor={`${id}-note`}>
            Anotação <span className="font-normal text-slate">{reason === 'outro' ? '(obrigatória)' : '(se quiser)'}</span>
          </Label>
          <Textarea
            id={`${id}-note`}
            value={note}
            maxLength={NOTE_MAX}
            rows={2}
            className="min-h-[72px]"
            placeholder={plan === 'pro' ? 'Ex.: pagou 1 mês por Pix em 22/12' : 'Ex.: não renovou'}
            onChange={(event) => { setNotes((all) => ({ ...all, [plan]: event.target.value })); if (invalid('note')) setProblem(null) }}
            aria-invalid={invalid('note') || undefined}
            aria-describedby={cn(`${id}-note-hint`, invalid('note') && problemId)}
          />
          <p id={`${id}-note-hint`} className="text-xs text-slate">Só a equipe do CRM vê o motivo e a anotação.</p>
        </div>

        <section aria-label="O que vai acontecer" className={cn('flex gap-2.5 rounded-xl border px-3.5 py-3 text-sm', plan === 'free' && effects.length > 0 ? 'border-warning/40 bg-warning/10' : 'border-line/10 bg-line/[0.03]')}>
          {plan === 'free' && effects.length > 0 ? <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden /> : <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate" aria-hidden />}
          <div className="min-w-0 space-y-1.5 text-geyser">
            {plan === 'pro' ? (
              <p>
                {until ? <>Pro até <strong className="font-semibold text-heading">{until}</strong>, esse dia incluído. Depois a conta volta sozinha para o Grátis.</> : duration === 'none' ? 'Pro sem data para acabar, até alguém da equipe trocar.' : 'Escolha a data para ver o resultado.'}{' '}
                O CRM não cobra nada do cliente.
              </p>
            ) : (
              <>
                <p>A conta volta para o Grátis agora. Nada é apagado.</p>
                {effects.length > 0 && (
                  <ul className="list-disc space-y-1 pl-4">
                    {effects.map((text) => <li key={text}>{text}</li>)}
                  </ul>
                )}
              </>
            )}
          </div>
        </section>

        {problem && (
          <p id={problemId} role="alert" className="flex items-start gap-2 text-sm text-danger">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            {problem.message}
          </p>
        )}
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose} disabled={saving}>Deixar como está</Button>
        <Button type="submit" variant={plan === 'free' ? 'destructive' : 'default'} loading={saving} disabled={outdated}>{action}</Button>
      </DialogFooter>
    </form>
  )
}

/** Opção marcável (rádio de verdade por baixo, para teclado e leitor de tela). */
function Choice({ name, checked, onChange, title, text, compact = false }: { name: string; checked: boolean; onChange: () => void; title: string; text?: string; compact?: boolean }) {
  return (
    <label
      className={cn(
        'cursor-pointer rounded-xl border text-sm transition-colors has-[:focus-visible]:ring-4 has-[:focus-visible]:ring-brand-light/25',
        compact ? 'px-3 py-2' : 'px-3.5 py-3',
        checked ? 'border-brand-light bg-brand-light/10 font-semibold text-heading' : 'border-line/15 text-geyser hover:border-line/30'
      )}
    >
      <input type="radio" name={name} checked={checked} onChange={onChange} className="sr-only" />
      {title}
      {text && <span className="mt-0.5 block text-xs font-normal text-slate">{text}</span>}
    </label>
  )
}
