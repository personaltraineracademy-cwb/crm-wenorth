'use client'

import { useState } from 'react'
import { Bell, Loader2, Mail } from 'lucide-react'
import { toast } from 'sonner'
import { EVENT_TYPES } from '@/lib/constants/notifications'
import type { EventTypeKey } from '@/lib/constants/notifications'
import { updateNotificationPreference } from '@/lib/actions/notifications'

interface Props {
  preferences: Record<EventTypeKey, boolean>
}

const GROUPS = Array.from(new Set(EVENT_TYPES.map((e) => e.group)))

function Toggle({
  id,
  label,
  checked,
  onChange,
  disabled,
}: {
  id: string
  label: string
  checked: boolean
  onChange: (val: boolean) => void
  disabled: boolean
}) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-light/60 focus-visible:ring-offset-2 focus-visible:ring-offset-bunker disabled:cursor-wait disabled:opacity-60"
      style={{
        background: checked ? '#0e5a3c' : 'rgb(var(--pf-line)/0.12)',
        border: checked ? '1px solid rgb(var(--pf-brand-light)/0.4)' : '1px solid rgb(var(--pf-line)/0.12)',
      }}
    >
      <span
        className="inline-block h-3.5 w-3.5 transform rounded-full transition-transform duration-200"
        style={{
          background: checked ? '#ffffff' : 'rgb(var(--pf-slate))',
          transform: checked ? 'translateX(18px)' : 'translateX(2px)',
        }}
      />
    </button>
  )
}

export function NotificationPreferences({ preferences }: Props) {
  const [values, setValues] = useState(preferences)
  const [pending, setPending] = useState<EventTypeKey | null>(null)

  async function handleToggle(eventType: EventTypeKey, emailEnabled: boolean, label: string) {
    const previous = values[eventType]
    setValues((prev) => ({ ...prev, [eventType]: emailEnabled }))
    setPending(eventType)
    // Falha de rede rejeita; resposta 500 resolve sem valor: os dois viram aviso.
    const result = (await updateNotificationPreference({ eventType, emailEnabled }).catch(() => null)) ?? {
      error: 'Não foi possível falar com o servidor. Confira a conexão e tente de novo.',
    }
    setPending(null)
    if (result.error) {
      setValues((prev) => ({ ...prev, [eventType]: previous }))
      toast.error(result.error)
      return
    }
    toast.success(`${label}: e-mail ${emailEnabled ? 'ligado' : 'desligado'}.`)
  }

  return (
    <div className="flex flex-col gap-8">
      <div
        className="flex items-start gap-4 rounded-2xl p-5"
        style={{
          background: 'linear-gradient(180deg,rgb(var(--pf-surface)) 0%,rgb(var(--pf-bg-soft)) 100%)',
          border: '1px solid rgb(var(--pf-line)/0.06)',
        }}
      >
        <div
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
          style={{ background: 'rgb(var(--pf-brand-light)/0.08)', border: '1px solid rgb(var(--pf-brand-light)/0.16)' }}
        >
          <Bell className="h-5 w-5 text-brand-light" />
        </div>
        <div>
          <p className="text-sm font-medium text-geyser">Avisos por e-mail</p>
          <p className="mt-0.5 text-sm text-slate">
            Escolha quais avisos chegam no seu e-mail neste workspace. Cada alteração é salva na hora.
            O aviso dentro do app (no sino) continua chegando de qualquer forma.
          </p>
        </div>
      </div>

      {GROUPS.map((group) => {
        const events = EVENT_TYPES.filter((e) => e.group === group)
        return (
          <div key={group} className="flex flex-col gap-3">
            <div className="flex items-center gap-3">
              <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate">
                {group}
              </p>
              <div className="h-px flex-1" style={{ background: 'rgb(var(--pf-line)/0.06)' }} />
            </div>

            <div className="overflow-hidden rounded-2xl" style={{ border: '1px solid rgb(var(--pf-line)/0.06)' }}>
              {events.map((event, idx) => {
                const switchId = `notif-${event.key}`
                const isSaving = pending === event.key
                return (
                  <div
                    key={event.key}
                    className="flex items-center justify-between gap-4 px-4 py-4 sm:px-5"
                    style={{
                      background: 'rgb(var(--pf-surface))',
                      borderTop: idx > 0 ? '1px solid rgb(var(--pf-line)/0.04)' : undefined,
                    }}
                  >
                    <div className="flex min-w-0 items-start gap-3">
                      <div
                        className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg"
                        style={{ background: 'rgb(var(--pf-line)/0.05)' }}
                      >
                        <Mail className="h-3.5 w-3.5 text-slate" />
                      </div>
                      <div className="min-w-0">
                        <label htmlFor={switchId} className="block text-sm text-geyser">
                          {event.label}
                        </label>
                        <p className="mt-0.5 text-xs text-slate">{event.description}</p>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2.5">
                      {isSaving ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-slate" aria-hidden />
                      ) : (
                        <span className="text-xs text-slate">{values[event.key] ? 'Ligado' : 'Desligado'}</span>
                      )}
                      <Toggle
                        id={switchId}
                        label={`Receber por e-mail: ${event.label}`}
                        checked={values[event.key]}
                        onChange={(val) => handleToggle(event.key, val, event.label)}
                        disabled={isSaving}
                      />
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )
      })}
    </div>
  )
}
