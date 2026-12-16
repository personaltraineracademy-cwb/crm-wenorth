'use client'

import React, { useState, useRef, useEffect } from 'react'
import { cn } from '@/lib/utils'
import { Check, ExternalLink, Loader2, Mail, Phone, Trash2, X } from 'lucide-react'

export type FieldRowType = 'text' | 'number' | 'email' | 'url' | 'date' | 'datetime' | 'textarea' | 'phone' | 'money' | 'select'

interface FieldRowProps {
  label: string
  /**
   * Valor cru do campo. É o que aparece no campo ao entrar em edição
   * (ex.: "1.234,56" para dinheiro, "2026-12-08" para data).
   */
  value: string | number | null | undefined
  /** Texto mostrado fora da edição (ex.: "R$ 1.234,56", "08/12/2026"). Padrão: o próprio valor. */
  displayValue?: string | null
  onSave?: (value: string) => Promise<void>
  placeholder?: string
  type?: FieldRowType
  /** Opções para type="select". */
  options?: { value: string; label: string }[]
  /** Link do botão "Abrir" (substitui o link montado a partir do valor). */
  href?: string | null
  hideIfEmpty?: boolean
  isEditingGlobal?: boolean
  readOnly?: boolean
  /** When provided, renders a hover-only delete control (used for custom fields). */
  onDelete?: () => void | Promise<void>
}

function toText(value: string | number | null | undefined): string {
  return value === null || value === undefined ? '' : value.toString()
}

export function FieldRow({
  label,
  value,
  displayValue,
  onSave,
  placeholder = 'Clique aqui para adicionar',
  type = 'text',
  options,
  href,
  hideIfEmpty = false,
  isEditingGlobal: _isEditingGlobal = false,
  readOnly = false,
  onDelete,
}: FieldRowProps) {
  const [isEditing, setIsEditing] = useState(false)
  const [editValue, setEditValue] = useState(toText(value))
  const [isSaving, setIsSaving] = useState(false)
  const inputRef = useRef<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(null)
  const rawValue = toText(value)

  // Fora da edição o rascunho acompanha sempre o valor atual. Sem isso, depois
  // de trocar de negócio ("próximo/anterior") o campo abria e salvava o valor
  // do negócio anterior.
  useEffect(() => {
    if (!isEditing) setEditValue(rawValue)
  }, [rawValue, isEditing])

  useEffect(() => {
    if (isEditing && inputRef.current) {
      inputRef.current.focus()
    }
  }, [isEditing])

  const shown = displayValue !== undefined ? (displayValue ?? '') : rawValue
  if (hideIfEmpty && !shown && !isEditing) return null

  function startEditing() {
    if (readOnly || !onSave) return
    setEditValue(rawValue)
    setIsEditing(true)
  }

  async function handleSave() {
    if (isSaving) return
    if (editValue === rawValue) {
      setIsEditing(false)
      return
    }

    setIsSaving(true)
    try {
      await onSave?.(editValue)
      setIsEditing(false)
    } catch {
      // Quem chamou já mostrou o aviso de erro; o campo continua aberto para corrigir.
    } finally {
      setIsSaving(false)
    }
  }

  function handleCancel() {
    setEditValue(rawValue)
    setIsEditing(false)
  }

  const actionHref = href !== undefined
    ? href
    : type === 'url' && rawValue
      ? (/^https?:\/\//i.test(rawValue) ? rawValue : `https://${rawValue}`)
      : type === 'email' && rawValue
        ? `mailto:${rawValue}`
        : type === 'phone' && rawValue
          ? `tel:${rawValue.replace(/[^\d+]/g, '')}`
          : null
  const ActionIcon = type === 'email' ? Mail : type === 'phone' ? Phone : ExternalLink
  const inputType =
    type === 'money' || type === 'select' || type === 'textarea' ? 'text'
      : type === 'phone' ? 'tel'
        : type === 'datetime' ? 'datetime-local'
          : type

  return (
    <div className={cn(
      'group flex min-h-[40px] items-center justify-between gap-3 border-b border-border/5 px-4 py-2 transition-colors last:border-0 hover:bg-muted/5 sm:px-5',
      isEditing && 'bg-brand-light/5'
    )}>
      <div className="w-1/3 flex-shrink-0">
        <span className="text-[12px] font-medium text-muted-foreground">{label}</span>
      </div>

      <div className="flex min-w-0 flex-1 justify-end">
        {isEditing ? (
          <div className="flex w-full items-center gap-2">
            {type === 'textarea' ? (
              <textarea
                ref={inputRef as React.RefObject<HTMLTextAreaElement>}
                value={editValue}
                aria-label={label}
                onChange={(e) => setEditValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && e.ctrlKey) handleSave()
                  if (e.key === 'Escape') { e.stopPropagation(); handleCancel() }
                }}
                className="min-h-[80px] w-full rounded-lg border border-border/40 bg-background px-3 py-1.5 text-sm focus:border-brand-light/50 focus:outline-none"
              />
            ) : type === 'select' ? (
              <select
                ref={inputRef as React.RefObject<HTMLSelectElement>}
                value={editValue}
                aria-label={label}
                onChange={(e) => setEditValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSave()
                  if (e.key === 'Escape') { e.stopPropagation(); handleCancel() }
                }}
                className="h-8 w-full rounded-lg border border-border/40 bg-background px-2 text-right text-sm focus:border-brand-light/50 focus:outline-none"
              >
                <option value="">— Sem valor —</option>
                {(options ?? []).map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </select>
            ) : (
              <input
                ref={inputRef as React.RefObject<HTMLInputElement>}
                type={inputType}
                inputMode={type === 'money' ? 'decimal' : undefined}
                value={editValue}
                aria-label={label}
                placeholder={type === 'money' ? '0,00' : undefined}
                onChange={(e) => setEditValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSave()
                  if (e.key === 'Escape') { e.stopPropagation(); handleCancel() }
                }}
                className="h-8 w-full rounded-lg border border-border/40 bg-background px-3 text-right text-sm focus:border-brand-light/50 focus:outline-none"
              />
            )}
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleSave}
                disabled={isSaving}
                aria-label="Salvar"
                className="rounded-md bg-brand-light/10 p-1.5 text-brand-light hover:bg-brand-light/20 disabled:opacity-50"
              >
                {isSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
              </button>
              <button
                type="button"
                onClick={handleCancel}
                disabled={isSaving}
                aria-label="Cancelar"
                className="rounded-md p-1.5 text-muted-foreground hover:bg-muted/20"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        ) : (
          <div className="flex min-w-0 items-center justify-end gap-2">
            <div
              role={readOnly || !onSave ? undefined : 'button'}
              tabIndex={readOnly || !onSave ? undefined : 0}
              aria-label={readOnly || !onSave ? undefined : `Editar ${label}`}
              onClick={startEditing}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  startEditing()
                }
              }}
              className={cn(
                'min-w-0 max-w-full truncate rounded text-right text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-light/40',
                readOnly || !onSave ? 'cursor-default' : 'cursor-pointer',
                shown ? 'text-foreground' : 'italic text-muted-foreground/70 group-hover:text-muted-foreground'
              )}
            >
              {shown || placeholder}
            </div>
            {actionHref && (
              <a
                href={actionHref}
                target={type === 'url' || href ? '_blank' : undefined}
                rel={type === 'url' || href ? 'noreferrer' : undefined}
                onClick={(event) => event.stopPropagation()}
                className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-brand-light/10 hover:text-brand-light"
                title="Abrir"
                aria-label={`Abrir ${label}`}
              >
                <ActionIcon className="h-3.5 w-3.5" />
              </a>
            )}
            {onDelete && (
              <button
                type="button"
                onClick={(event) => { event.stopPropagation(); onDelete() }}
                className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg text-red-500/45 transition-colors hover:bg-red-500/10 hover:!text-red-500 md:text-red-500/0 md:group-hover:text-red-500/45"
                title="Excluir campo"
                aria-label={`Excluir o campo ${label}`}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
