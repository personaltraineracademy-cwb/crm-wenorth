'use client'

import { useState, useTransition } from 'react'
import { Plus, Pencil, Trash2, GripVertical, AlertCircle, Lock } from 'lucide-react'
import { toast } from 'sonner'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogFooter,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  settingsCreateCustomField,
  settingsUpdateCustomField,
  settingsDeleteCustomField,
} from '@/lib/actions/custom-fields'
import type { CustomFieldDefinition, CustomFieldEntity } from '@/types/supabase'
import type { Database } from '@/types/supabase'

type FieldType = Database['public']['Enums']['custom_field_type']

const ENTITY_TABS: { key: CustomFieldEntity; label: string }[] = [
  { key: 'contact', label: 'Contatos' },
  { key: 'company', label: 'Empresas' },
  { key: 'deal', label: 'Negócios' },
]

const FIELD_TYPE_LABELS: Record<FieldType, string> = {
  text: 'Texto',
  number: 'Número',
  monetary: 'Monetário',
  date: 'Data',
  datetime: 'Data e hora',
  phone: 'Telefone',
  email: 'E-mail',
  url: 'URL',
  select: 'Seleção única',
  multi_select: 'Seleção múltipla',
  textarea: 'Texto longo',
  checkbox: 'Caixa de seleção',
}

const FIELD_TYPE_ITEMS = (Object.keys(FIELD_TYPE_LABELS) as FieldType[]).map((value) => ({
  value,
  label: FIELD_TYPE_LABELS[value],
}))
const DEFAULT_GROUP = 'Informações Adicionais'
const MAX_LABEL = 60
const MAX_GROUP = 60

interface Props {
  fieldsByEntity: Record<CustomFieldEntity, CustomFieldDefinition[]>
  isAdmin: boolean
}

interface FormState {
  label: string
  fieldType: FieldType
  groupName: string
  isRequired: boolean
  options: string
}

const EMPTY_FORM: FormState = {
  label: '',
  fieldType: 'text',
  groupName: DEFAULT_GROUP,
  isRequired: false,
  options: '',
}

function parseOptions(raw: unknown): string {
  if (!raw) return ''
  // Handles both native array (jsonb) and legacy JSON string (if any old data)
  const arr = typeof raw === 'string' ? (() => { try { return JSON.parse(raw) } catch { return null } })() : raw
  if (Array.isArray(arr)) return arr.join('\n')
  return ''
}

function buildOptionsArray(raw: string): string[] | null {
  const lines = raw.split('\n').map((s) => s.trim()).filter(Boolean)
  return lines.length > 0 ? lines : null
}

export function CustomFieldsManager({ fieldsByEntity, isAdmin }: Props) {
  const [activeTab, setActiveTab] = useState<CustomFieldEntity>('contact')
  const [dialogMode, setDialogMode] = useState<'create' | 'edit' | null>(null)
  const [editingField, setEditingField] = useState<CustomFieldDefinition | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<CustomFieldDefinition | null>(null)
  const [form, setForm] = useState<FormState>(EMPTY_FORM)
  const [formError, setFormError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()

  // Local state for optimistic field list per entity
  const [localFields, setLocalFields] = useState<Record<CustomFieldEntity, CustomFieldDefinition[]>>(fieldsByEntity)

  function openCreate() {
    setForm({ ...EMPTY_FORM })
    setFormError(null)
    setDialogMode('create')
  }

  function openEdit(field: CustomFieldDefinition) {
    setEditingField(field)
    setForm({
      label: field.label,
      fieldType: field.field_type,
      groupName: field.group_name,
      isRequired: field.is_required,
      options: parseOptions(field.options),
    })
    setFormError(null)
    setDialogMode('edit')
  }

  function closeDialog() {
    setDialogMode(null)
    setEditingField(null)
    setFormError(null)
  }

  const needsOptions = form.fieldType === 'select' || form.fieldType === 'multi_select'

  function handleSubmit(e?: React.FormEvent) {
    e?.preventDefault()
    const label = form.label.replace(/\s+/g, ' ').trim()
    const groupName = form.groupName.replace(/\s+/g, ' ').trim() || DEFAULT_GROUP
    if (!label) {
      setFormError('Informe o nome do campo.')
      return
    }
    setFormError(null)
    startTransition(async () => {
      const optionsArray = needsOptions ? buildOptionsArray(form.options) : null

      if (dialogMode === 'create') {
        const result = await settingsCreateCustomField({
          label,
          entityType: activeTab,
          fieldType: form.fieldType,
          groupName,
          isRequired: form.isRequired,
          options: optionsArray,
        })
        if (result.error || !result.data) { setFormError(result.error ?? 'Não foi possível criar o campo.'); return }
        const created = result.data
        setLocalFields((prev) => ({
          ...prev,
          [activeTab]: [...prev[activeTab], created],
        }))
        toast.success('Campo criado.')
      } else if (dialogMode === 'edit' && editingField) {
        const result = await settingsUpdateCustomField(editingField.id, {
          label,
          isRequired: form.isRequired,
          options: needsOptions ? optionsArray : undefined,
          groupName,
        })
        if (result.error) { setFormError(result.error); return }
        setLocalFields((prev) => ({
          ...prev,
          [activeTab]: prev[activeTab].map((f) =>
            f.id === editingField.id
              ? { ...f, label, group_name: groupName, is_required: form.isRequired, options: needsOptions ? optionsArray : f.options }
              : f
          ),
        }))
        toast.success('Campo atualizado.')
      }

      closeDialog()
    })
  }

  function handleDelete() {
    if (!deleteTarget) return
    const target = deleteTarget
    startTransition(async () => {
      const result = await settingsDeleteCustomField(target.id)
      if (result.error) {
        toast.error(result.error)
        return
      }
      setLocalFields((prev) => ({
        ...prev,
        [activeTab]: prev[activeTab].filter((f) => f.id !== target.id),
      }))
      setDeleteTarget(null)
      toast.success('Campo removido.')
    })
  }

  const fields = localFields[activeTab]

  return (
    <div className="flex flex-col gap-6">
      {!isAdmin && (
        <p
          role="note"
          className="flex items-start gap-2 rounded-xl px-4 py-3 text-sm text-slate"
          style={{ background: 'rgb(var(--pf-line)/0.04)', border: '1px solid rgb(var(--pf-line)/0.08)' }}
        >
          <Lock className="mt-0.5 h-4 w-4 shrink-0" />
          Apenas administradores podem criar, editar ou remover campos personalizados. Você pode preencher os campos nas fichas.
        </p>
      )}

      {/* Tabs */}
      <div
        role="tablist"
        aria-label="Cadastro"
        className="flex items-center gap-1 rounded-xl p-1"
        style={{ background: 'rgb(var(--pf-bg-soft))', border: '1px solid rgb(var(--pf-line)/0.06)' }}
      >
        {ENTITY_TABS.map((tab) => {
          const active = activeTab === tab.key
          const count = localFields[tab.key].length
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.key)}
              className="relative flex h-8 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-lg text-sm font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              style={active ? {
                background: 'rgb(var(--pf-brand-light)/0.10)',
                border: '1px solid rgb(var(--pf-brand-light)/0.16)',
                color: 'rgb(var(--pf-brand-light))',
              } : { color: 'rgb(var(--pf-slate))' }}
            >
              {tab.label}
              <span
                className="rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none"
                style={active
                  ? { background: 'rgb(var(--pf-brand-light)/0.15)', color: 'rgb(var(--pf-brand-light))' }
                  : { background: 'rgb(var(--pf-line)/0.08)', color: 'rgb(var(--pf-slate))' }}
              >
                {count}
              </span>
            </button>
          )
        })}
      </div>

      {/* Header row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate">
          {fields.length === 0
            ? 'Nenhum campo personalizado criado ainda.'
            : `${fields.length} ${fields.length === 1 ? 'campo' : 'campos'}`}
        </p>
        {isAdmin && (
          <Button size="sm" onClick={openCreate} className="gap-1.5">
            <Plus className="h-3.5 w-3.5" />
            Adicionar campo
          </Button>
        )}
      </div>

      {/* Field list */}
      {fields.length === 0 ? (
        <div
          className="flex flex-col items-center justify-center gap-3 rounded-2xl px-4 py-16"
          style={{
            background: 'rgb(var(--pf-surface))',
            border: '1px dashed rgb(var(--pf-line)/0.10)',
          }}
        >
          <div
            className="flex h-10 w-10 items-center justify-center rounded-xl"
            style={{ background: 'rgb(var(--pf-line)/0.05)', border: '1px solid rgb(var(--pf-line)/0.08)' }}
          >
            <GripVertical className="h-5 w-5 text-slate" />
          </div>
          <p className="text-sm text-slate">Nenhum campo personalizado</p>
          {isAdmin && (
            <Button size="sm" variant="outline" onClick={openCreate} className="gap-1.5 mt-1">
              <Plus className="h-3.5 w-3.5" />
              Criar primeiro campo
            </Button>
          )}
        </div>
      ) : (
        <div
          // relative: o texto só para leitor de tela ("Ações", no membro) ficava fora da
          // rolagem da tabela e alargava a página no celular (521 px em tela de 390).
          className="relative overflow-x-auto rounded-2xl"
          style={{ border: '1px solid rgb(var(--pf-line)/0.06)' }}
        >
          <div className="min-w-[520px]">
          {/* Table header */}
          <div
            className="grid grid-cols-[1fr_140px_80px_80px] gap-4 px-5 py-3 text-[11px] font-semibold uppercase tracking-[0.1em] text-slate"
            style={{ background: 'rgb(var(--pf-line)/0.025)' }}
          >
            <span>Nome</span>
            <span>Tipo</span>
            <span>Obrigatório</span>
            <span className="text-right">{isAdmin ? 'Ações' : <span className="sr-only">Ações</span>}</span>
          </div>
          {fields.map((field, idx) => (
            <div
              key={field.id}
              className="grid grid-cols-[1fr_140px_80px_80px] items-center gap-4 px-5 py-3.5"
              style={{
                background: 'rgb(var(--pf-surface))',
                borderTop: idx > 0 ? '1px solid rgb(var(--pf-line)/0.04)' : undefined,
              }}
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-geyser" title={field.label}>{field.label}</p>
                {field.group_name && field.group_name !== DEFAULT_GROUP && (
                  <p className="truncate text-xs text-slate" title={field.group_name}>{field.group_name}</p>
                )}
              </div>
              <span
                className="w-fit rounded-full px-2.5 py-0.5 text-xs font-medium"
                style={{ background: 'rgb(var(--pf-line)/0.07)', color: 'rgb(var(--pf-slate))' }}
              >
                {FIELD_TYPE_LABELS[field.field_type]}
              </span>
              <span className="text-xs text-slate">
                {field.is_required ? (
                  <span style={{ color: 'rgb(var(--pf-brand-light))' }}>Sim</span>
                ) : 'Não'}
              </span>
              <div className="flex items-center justify-end gap-1">
                {isAdmin && (
                  <>
                    <button
                      type="button"
                      onClick={() => openEdit(field)}
                      aria-label={`Editar campo ${field.label}`}
                      className="flex h-7 w-7 items-center justify-center rounded-lg text-slate transition-colors hover:bg-ink/5 hover:text-geyser focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(field)}
                      aria-label={`Remover campo ${field.label}`}
                      className="flex h-7 w-7 items-center justify-center rounded-lg text-slate transition-colors hover:bg-danger/10 hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </>
                )}
              </div>
            </div>
          ))}
          </div>
        </div>
      )}

      {/* Create / Edit dialog */}
      <Dialog open={dialogMode !== null} onOpenChange={(open) => !open && closeDialog()}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{dialogMode === 'create' ? 'Novo campo personalizado' : 'Editar campo'}</DialogTitle>
            <DialogDescription className="break-words">
              {dialogMode === 'create'
                ? `Campo para ${ENTITY_TABS.find((t) => t.key === activeTab)?.label ?? ''}. O tipo não pode ser trocado depois.`
                : `Editando “${editingField?.label ?? ''}”.`}
            </DialogDescription>
          </DialogHeader>

          <form id="cf-form" onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
            {/* Label */}
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="cf-label">Nome do campo</Label>
              <Input
                id="cf-label"
                placeholder="Ex.: CNPJ, LinkedIn, Prioridade"
                maxLength={MAX_LABEL}
                value={form.label}
                onChange={(e) => setForm((p) => ({ ...p, label: e.target.value }))}
              />
            </div>

            {/* Field type — only for create */}
            {dialogMode === 'create' && (
              <div className="flex flex-col gap-1.5">
                <Label>Tipo do campo</Label>
                <Select
                  items={FIELD_TYPE_ITEMS}
                  value={form.fieldType}
                  onValueChange={(v) => {
                    const next = FIELD_TYPE_ITEMS.find((item) => item.value === v)
                    if (next) setForm((p) => ({ ...p, fieldType: next.value }))
                  }}
                >
                  <SelectTrigger className="w-full" aria-label="Tipo do campo">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {FIELD_TYPE_ITEMS.map((item) => (
                      <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            {/* Options — only for select/multi_select */}
            {needsOptions && (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="cf-options">Opções (uma por linha, sem repetir)</Label>
                <textarea
                  id="cf-options"
                  rows={4}
                  placeholder={'Opção 1\nOpção 2\nOpção 3'}
                  value={form.options}
                  onChange={(e) => setForm((p) => ({ ...p, options: e.target.value }))}
                  className="w-full resize-none rounded-xl px-3 py-2.5 text-sm text-geyser outline-none placeholder:text-slate focus-visible:ring-2 focus-visible:ring-ring"
                  style={{
                    background: 'rgb(var(--pf-line)/0.05)',
                    border: '1px solid rgb(var(--pf-line)/0.10)',
                  }}
                />
              </div>
            )}

            {/* Group name */}
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="cf-group">Grupo (opcional)</Label>
              <Input
                id="cf-group"
                placeholder={DEFAULT_GROUP}
                maxLength={MAX_GROUP}
                value={form.groupName}
                onChange={(e) => setForm((p) => ({ ...p, groupName: e.target.value }))}
              />
            </div>

            {/* Required toggle */}
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-medium text-geyser">Campo obrigatório</p>
                <p className="text-xs text-slate">Depois de preenchido, o valor não pode ser apagado nas fichas.</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={form.isRequired}
                aria-label="Campo obrigatório"
                onClick={() => setForm((p) => ({ ...p, isRequired: !p.isRequired }))}
                className="relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                style={{
                  background: form.isRequired ? 'rgb(var(--pf-brand-light))' : 'rgb(var(--pf-line)/0.12)',
                  border: form.isRequired ? '1px solid rgb(var(--pf-brand-light)/0.4)' : '1px solid rgb(var(--pf-line)/0.12)',
                }}
              >
                <span
                  className="inline-block h-3.5 w-3.5 transform rounded-full transition-transform duration-200"
                  style={{
                    background: form.isRequired ? 'rgb(var(--pf-bunker))' : 'rgb(var(--pf-slate))',
                    transform: form.isRequired ? 'translateX(18px)' : 'translateX(2px)',
                  }}
                />
              </button>
            </div>

            {/* Error */}
            {formError && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-xl border border-danger/20 bg-danger/10 px-3 py-2.5"
              >
                <AlertCircle className="h-4 w-4 shrink-0 text-danger" />
                <p className="text-sm text-danger">{formError}</p>
              </div>
            )}
          </form>

          <DialogFooter>
            <Button variant="ghost" onClick={closeDialog} disabled={isPending}>
              Cancelar
            </Button>
            <Button type="submit" form="cf-form" loading={isPending} disabled={!form.label.trim()}>
              {isPending ? 'Salvando…' : dialogMode === 'create' ? 'Criar campo' : 'Salvar alterações'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete confirmation dialog */}
      <Dialog open={deleteTarget !== null} onOpenChange={(open) => !open && !isPending && setDeleteTarget(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Remover campo</DialogTitle>
            <DialogDescription>
              O campo <span className="break-all font-medium text-geyser">&ldquo;{deleteTarget?.label}&rdquo;</span> sai
              das fichas. Os valores já preenchidos ficam guardados no banco.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeleteTarget(null)} disabled={isPending}>
              Cancelar
            </Button>
            <Button variant="destructive" onClick={handleDelete} loading={isPending}>
              {isPending ? 'Removendo…' : 'Remover campo'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
