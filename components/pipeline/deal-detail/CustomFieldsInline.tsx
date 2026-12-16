'use client'

import { useState } from 'react'
import { Check, Loader2, Plus, X } from 'lucide-react'
import { toast } from 'sonner'
import { CollapsibleSection } from './CollapsibleSection'
import { FieldRow, type FieldRowType } from './FieldRow'
import {
  createCustomFieldDefinition,
  deleteCustomFieldDefinition,
} from '@/lib/actions/custom-fields'
import type {
  CustomFieldDefinition,
  CustomFieldValue,
  CustomFieldEntity,
  CustomFieldType,
  Json,
} from '@/types/supabase'
import { formatMoneyInput, parseMoneyInput } from '@/lib/utils/money'
import { numberFieldToText, parseNumberField } from '@/lib/utils/number-input'
import { isDayKey } from '@/lib/utils/locale'
import { useFormatters } from '@/components/providers/workspace-locale-provider'

/**
 * Tipos que dá para criar por aqui. "Seleção única" fica de fora porque ainda
 * não existe tela para cadastrar as opções da lista.
 */
export const CREATABLE_FIELD_TYPES: { value: CustomFieldType; label: string }[] = [
  { value: 'text', label: 'Texto' },
  { value: 'textarea', label: 'Texto longo' },
  { value: 'number', label: 'Número' },
  { value: 'monetary', label: 'Moeda' },
  { value: 'date', label: 'Data' },
  { value: 'phone', label: 'Telefone' },
  { value: 'email', label: 'E-mail' },
  { value: 'url', label: 'Link' },
  { value: 'checkbox', label: 'Sim ou não' },
]

const YES_NO_OPTIONS = [
  { value: 'true', label: 'Sim' },
  { value: 'false', label: 'Não' },
]

function selectOptions(options: Json | null): { value: string; label: string }[] {
  if (!Array.isArray(options)) return []
  return options
    .map((item) => {
      if (typeof item === 'string') return { value: item, label: item }
      if (item && typeof item === 'object' && !Array.isArray(item)) {
        const value = typeof item.value === 'string' ? item.value : null
        const label = typeof item.label === 'string' ? item.label : value
        return value && label ? { value, label } : null
      }
      return null
    })
    .filter((item): item is { value: string; label: string } => item !== null)
}

/** Como cada tipo de campo personalizado se comporta na linha editável. */
function rowType(field: CustomFieldDefinition): FieldRowType {
  const t = field.field_type
  if (t === 'monetary') return 'money'
  if (t === 'checkbox') return 'select'
  if (t === 'select') return selectOptions(field.options).length > 0 ? 'select' : 'text'
  if (t === 'textarea' || t === 'number' || t === 'email' || t === 'url' || t === 'date' || t === 'phone') return t
  // Antes "data e hora" virava texto livre: agora abre o seletor de data e hora.
  if (t === 'datetime') return 'datetime'
  return 'text'
}

interface CustomFieldsInlineProps {
  entityType: CustomFieldEntity
  fields: CustomFieldDefinition[]
  fieldValues: CustomFieldValue[]
  hideEmpty: boolean
  /** Só admin cria e exclui definições de campo. Todos podem preencher valores. */
  canManage?: boolean
  onSaveValue: (fieldId: string, value: string) => Promise<void>
  /** Refresh the parent so newly created/deleted definitions show up. */
  onRefresh: () => void
}

export function CustomFieldsInline({
  entityType,
  fields,
  fieldValues,
  hideEmpty,
  canManage = false,
  onSaveValue,
  onRefresh,
}: CustomFieldsInlineProps) {
  const fmt = useFormatters()
  const [adding, setAdding] = useState(false)
  const [newLabel, setNewLabel] = useState('')
  const [newType, setNewType] = useState<CustomFieldType>('text')
  const [saving, setSaving] = useState(false)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)

  // Native field lists already own these section titles; remap any custom field
  // that reuses one so it doesn't render a duplicate, colliding header.
  const RESERVED = ['informações gerais', 'informacoes gerais', 'utm', 'links']
  const groupOf = (f: CustomFieldDefinition) => {
    const name = f.group_name || 'Campos personalizados'
    return RESERVED.includes(name.toLowerCase()) ? 'Campos personalizados' : name
  }

  const groups = Array.from(new Set(fields.map(groupOf)))
  const fieldToDelete = fields.find((field) => field.id === confirmDeleteId) ?? null

  async function handleDelete() {
    if (!fieldToDelete) return
    setDeleting(true)
    try {
      const res = await deleteCustomFieldDefinition(fieldToDelete.id)
      if (res.error) {
        toast.error(res.error)
        return
      }
      toast.success('Campo excluído')
      setConfirmDeleteId(null)
      onRefresh()
    } catch {
      toast.error('Não foi possível excluir o campo. Tente de novo.')
    } finally {
      setDeleting(false)
    }
  }

  async function handleCreate() {
    const label = newLabel.trim()
    if (!label) {
      toast.error('Informe o nome do campo.')
      return
    }
    setSaving(true)
    try {
      const res = await createCustomFieldDefinition({
        entity_type: entityType,
        label,
        field_type: newType,
        group_name: 'Campos personalizados',
        sort_order: fields.length,
        is_active: true,
      })
      if (res.error) {
        toast.error(res.error)
        return
      }
      toast.success('Campo criado')
      setNewLabel('')
      setNewType('text')
      setAdding(false)
      onRefresh()
    } catch {
      toast.error('Não foi possível criar o campo. Tente de novo.')
    } finally {
      setSaving(false)
    }
  }

  /** Valida e normaliza o texto digitado antes de gravar. */
  async function saveValue(field: CustomFieldDefinition, raw: string) {
    let value = raw.trim()
    if (field.field_type === 'monetary') {
      const parsed = parseMoneyInput(value)
      if (!parsed.ok) {
        toast.error(parsed.error)
        throw new Error(parsed.error)
      }
      value = parsed.value === null ? '' : String(parsed.value)
    } else if (field.field_type === 'number' && value) {
      // A caixa de número do navegador entrega "1.125" com ponto decimal. O
      // servidor lê texto livre no padrão brasileiro ("1.500" = mil e
      // quinhentos), então a tela envia com vírgula decimal ("1,125").
      const parsed = parseNumberField(value, 'browser')
      if (!parsed.ok) {
        toast.error(parsed.error)
        throw new Error('Número inválido')
      }
      value = parsed.value === null ? '' : numberFieldToText(parsed.value)
    } else if (field.field_type === 'date' && value && !isDayKey(value)) {
      toast.error('Data inválida.')
      throw new Error('Data inválida')
    } else if (field.field_type === 'email' && value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
      toast.error('E-mail inválido.')
      throw new Error('E-mail inválido')
    }
    await onSaveValue(field.id, value)
  }

  function display(field: CustomFieldDefinition, value: string | null | undefined): string | null | undefined {
    if (!value) return undefined
    if (field.field_type === 'monetary') return fmt.currencyValue(value)
    if (field.field_type === 'date') return fmt.date(value)
    if (field.field_type === 'datetime' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value)) {
      const [day, time] = value.split('T')
      return `${fmt.date(day)} ${time.slice(0, 5)}`
    }
    if (field.field_type === 'checkbox') return value === 'true' ? 'Sim' : value === 'false' ? 'Não' : value
    if (field.field_type === 'select') return selectOptions(field.options).find((o) => o.value === value)?.label ?? value
    return undefined
  }

  return (
    <>
      {groups.map((group) => (
        <CollapsibleSection key={group} title={group}>
          {fields
            .filter((field) => groupOf(field) === group)
            .map((field) => {
              const value = fieldValues.find((v) => v.field_id === field.id)?.value
              const type = rowType(field)
              return (
                <FieldRow
                  key={field.id}
                  label={field.label}
                  value={field.field_type === 'monetary' ? formatMoneyInput(value) : value}
                  displayValue={display(field, value)}
                  type={type}
                  options={field.field_type === 'checkbox' ? YES_NO_OPTIONS : selectOptions(field.options)}
                  onSave={(next) => saveValue(field, next)}
                  onDelete={canManage ? () => setConfirmDeleteId(field.id) : undefined}
                  placeholder={
                    field.placeholder ||
                    (field.field_type === 'multi_select' && selectOptions(field.options).length > 0
                      ? `Opções: ${selectOptions(field.options).map((o) => o.label).join(', ')} (separe por vírgula)`
                      : undefined)
                  }
                  hideIfEmpty={hideEmpty}
                />
              )
            })}
        </CollapsibleSection>
      ))}

      {fieldToDelete && (
        <div role="alertdialog" aria-label="Excluir campo" className="mx-4 my-3 flex flex-col gap-2 rounded-xl border border-red-500/30 bg-red-500/5 p-3 sm:mx-5 sm:flex-row sm:items-center sm:justify-between">
          <span className="text-[12.5px] text-foreground">
            Excluir o campo &quot;{fieldToDelete.label}&quot;? Os dados salvos nele serão perdidos.
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setConfirmDeleteId(null)}
              disabled={deleting}
              className="rounded-lg px-3 py-1.5 text-[12px] font-medium text-muted-foreground hover:bg-ink/5 hover:text-foreground"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleDelete}
              disabled={deleting}
              className="rounded-lg bg-red-500 px-3 py-1.5 text-[12px] font-bold text-white hover:bg-red-600 disabled:opacity-50"
            >
              {deleting ? 'Excluindo...' : 'Excluir'}
            </button>
          </div>
        </div>
      )}

      {/* Inline add-field affordance (só admin) */}
      {canManage && (
        <div className="px-4 py-3 sm:px-5">
          {adding ? (
            <div className="flex flex-col gap-2 rounded-xl border border-brand-light/30 bg-brand-light/5 p-3 sm:flex-row sm:items-center">
              <input
                autoFocus
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleCreate()
                  if (e.key === 'Escape') { e.stopPropagation(); setAdding(false); setNewLabel('') }
                }}
                placeholder="Nome do campo"
                aria-label="Nome do campo"
                className="h-9 flex-1 rounded-lg border border-border/40 bg-background px-3 text-[13px] font-medium text-foreground outline-none focus:border-brand-light/50"
              />
              <select
                value={newType}
                onChange={(e) => setNewType(e.target.value as CustomFieldType)}
                aria-label="Tipo do campo"
                className="h-9 rounded-lg border border-border/40 bg-background px-2 text-[13px] font-medium text-foreground outline-none [color-scheme:dark] focus:border-brand-light/50"
              >
                {CREATABLE_FIELD_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>{t.label}</option>
                ))}
              </select>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleCreate}
                  disabled={saving}
                  className="flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3 text-[13px] font-bold text-primary-foreground transition-all hover:bg-primary/90 disabled:opacity-60"
                >
                  {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                  Criar
                </button>
                <button
                  type="button"
                  onClick={() => { setAdding(false); setNewLabel('') }}
                  disabled={saving}
                  className="flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted/40 hover:text-foreground"
                  title="Cancelar"
                  aria-label="Cancelar"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setAdding(true)}
              className="flex w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-border/30 py-3 text-[13px] font-bold text-muted-foreground transition-all hover:border-brand-light/40 hover:bg-brand-light/5 hover:text-brand-light"
            >
              <Plus className="h-4 w-4" /> Adicionar campo
            </button>
          )}
        </div>
      )}
    </>
  )
}
