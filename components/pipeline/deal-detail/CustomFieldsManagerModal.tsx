'use client'

import { useState, useEffect } from 'react'
import { X, Plus, Trash2, Loader2 } from 'lucide-react'
import {
  getCustomFieldDefinitions,
  createCustomFieldDefinition,
  updateCustomFieldDefinition,
  deleteCustomFieldDefinition,
} from '@/lib/actions/custom-fields'
import type { CustomFieldDefinition, CustomFieldEntity, CustomFieldType } from '@/types/supabase'
import { toast } from 'sonner'
import { CREATABLE_FIELD_TYPES } from './CustomFieldsInline'

interface CustomFieldsManagerModalProps {
  entityType: CustomFieldEntity
  onClose: () => void
  onUpdated: () => void
}

const NEW_GROUP_SENTINEL = '__new_group__'
const DEFAULT_GROUPS = ['Geral']
/** Section titles owned by the native field lists — custom groups must not reuse them. */
const RESERVED_GROUPS = ['informações gerais', 'informacoes gerais', 'utm', 'links']

const LEGACY_TYPE_LABELS: Partial<Record<CustomFieldType, string>> = {
  select: 'Seleção única',
}

function typeOptions(current: CustomFieldType) {
  if (CREATABLE_FIELD_TYPES.some((t) => t.value === current)) return CREATABLE_FIELD_TYPES
  return [...CREATABLE_FIELD_TYPES, { value: current, label: LEGACY_TYPE_LABELS[current] ?? current }]
}

const ENTITY_LABELS: Record<CustomFieldEntity, string> = {
  contact: 'Contato',
  company: 'Empresa',
  deal: 'Negócio',
}

export function CustomFieldsManagerModal({ entityType, onClose, onUpdated }: CustomFieldsManagerModalProps) {
  const [fields, setFields] = useState<CustomFieldDefinition[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [adding, setAdding] = useState(false)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)
  /** Campo cujo grupo novo está sendo digitado (substitui o window.prompt). */
  const [newGroupFor, setNewGroupFor] = useState<string | null>(null)
  const [newGroupName, setNewGroupName] = useState('')

  useEffect(() => {
    let mounted = true

    async function loadFields() {
      setLoading(true)
      setLoadError(false)
      try {
        const data = await getCustomFieldDefinitions(entityType)
        if (mounted) setFields(data)
      } catch {
        if (mounted) setLoadError(true)
      } finally {
        if (mounted) setLoading(false)
      }
    }

    loadFields()

    return () => {
      mounted = false
    }
  }, [entityType])

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  async function handleAddField() {
    setAdding(true)
    try {
      const res = await createCustomFieldDefinition({
        entity_type: entityType,
        label: 'Novo campo',
        field_type: 'text',
        group_name: 'Geral',
        sort_order: fields.length,
        is_active: true,
      })

      if (res.error || !res.data) {
        toast.error(res.error ?? 'Não foi possível adicionar o campo.')
        return
      }

      const created = res.data
      setFields((prev) => [...prev, created])
      toast.success('Campo adicionado')
      onUpdated()
    } catch {
      toast.error('Não foi possível adicionar o campo. Tente de novo.')
    } finally {
      setAdding(false)
    }
  }

  /** Local-only edit while the user types — no server round-trip per keystroke. */
  function patchFieldLocal(id: string, updates: Partial<CustomFieldDefinition>) {
    setFields((prev) => prev.map((f) => (f.id === id ? { ...f, ...updates } : f)))
  }

  /** Persist a field's current values to the server (call on blur / select change). */
  async function persistField(id: string, updates: Partial<CustomFieldDefinition>) {
    try {
      const res = await updateCustomFieldDefinition(id, updates)
      if (res.error) {
        toast.error(res.error)
        return
      }
      toast.success('Campo atualizado')
      onUpdated()
    } catch {
      toast.error('Não foi possível salvar o campo. Tente de novo.')
    }
  }

  async function handleGroupChange(id: string, value: string) {
    if (value === NEW_GROUP_SENTINEL) {
      setNewGroupFor(id)
      setNewGroupName('')
      return
    }
    patchFieldLocal(id, { group_name: value })
    await persistField(id, { group_name: value })
  }

  async function confirmNewGroup(id: string) {
    const name = newGroupName.trim()
    if (!name) {
      toast.error('Informe o nome do grupo.')
      return
    }
    if (RESERVED_GROUPS.includes(name.toLowerCase())) {
      toast.error(`"${name}" é um grupo reservado. Escolha outro nome.`)
      return
    }
    patchFieldLocal(id, { group_name: name })
    setNewGroupFor(null)
    await persistField(id, { group_name: name })
  }

  async function handleDeleteField(id: string) {
    setDeleting(true)
    try {
      const res = await deleteCustomFieldDefinition(id)
      if (res.error) {
        toast.error(res.error)
        return
      }
      setFields((prev) => prev.filter((f) => f.id !== id))
      setConfirmDeleteId(null)
      toast.success('Campo excluído')
      onUpdated()
    } catch {
      toast.error('Não foi possível excluir o campo. Tente de novo.')
    } finally {
      setDeleting(false)
    }
  }

  // Distinct group names currently in use, plus sensible defaults — excluding
  // reserved native section titles to avoid duplicate headers in the tabs.
  const groupOptions = Array.from(
    new Set([...DEFAULT_GROUPS, ...fields.map((f) => f.group_name).filter(Boolean)]),
  ).filter((g) => !RESERVED_GROUPS.includes(g.toLowerCase()))

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-3 backdrop-blur-sm sm:p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="cf-manager-title"
        onClick={(event) => event.stopPropagation()}
        className="flex max-h-[90dvh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-border/40 bg-background shadow-2xl animate-in zoom-in-95 duration-200"
      >

        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-border/10 bg-muted/5 px-4 py-4 sm:px-8 sm:py-6">
          <div>
            <h2 id="cf-manager-title" className="text-lg font-black text-foreground sm:text-xl">Gerenciar campos personalizados</h2>
            <p className="text-xs text-muted-foreground">Campos de: <span className="font-bold text-brand-light">{ENTITY_LABELS[entityType]}</span></p>
          </div>
          <button type="button" onClick={onClose} aria-label="Fechar" className="rounded-xl p-2 transition-colors hover:bg-muted">
            <X className="h-5 w-5 text-muted-foreground" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-4 scrollbar-none sm:p-8">
          {loading ? (
            <div className="flex h-40 items-center justify-center">
              <Loader2 className="h-8 w-8 animate-spin text-brand-light/40" />
            </div>
          ) : loadError ? (
            <div className="py-16 text-center text-sm text-muted-foreground">
              Não foi possível carregar os campos. Feche e abra de novo.
            </div>
          ) : fields.length === 0 ? (
            <div className="rounded-3xl border-2 border-dashed border-border/20 py-16 text-center">
              <p className="mb-4 text-sm font-medium text-muted-foreground">Nenhum campo personalizado definido ainda.</p>
              <button
                type="button"
                onClick={handleAddField}
                disabled={adding}
                className="inline-flex items-center gap-2 rounded-xl bg-primary px-6 py-2.5 text-xs font-bold text-white shadow-lg shadow-primary/20 transition-all hover:bg-primary/90 disabled:opacity-60"
              >
                {adding ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Criar o primeiro campo
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="mb-2 hidden grid-cols-12 gap-4 px-4 text-[10px] font-black uppercase tracking-widest text-muted-foreground sm:grid">
                <div className="col-span-4">Nome do campo</div>
                <div className="col-span-3">Tipo</div>
                <div className="col-span-3">Grupo</div>
                <div className="col-span-2 text-right">Ações</div>
              </div>

              {fields.map((field) => (
                <div key={field.id} className="rounded-2xl border border-border/10 bg-muted/5 p-3 transition-all hover:border-brand-light/20">
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-12 sm:items-center sm:gap-4">
                    <div className="sm:col-span-4">
                      <input
                        value={field.label}
                        aria-label="Nome do campo"
                        onChange={(e) => patchFieldLocal(field.id, { label: e.target.value })}
                        onBlur={(e) => {
                          const label = e.target.value.trim()
                          if (!label) {
                            toast.error('O nome do campo não pode ficar vazio.')
                            patchFieldLocal(field.id, { label: 'Campo' })
                          }
                          persistField(field.id, { label: label || 'Campo' })
                        }}
                        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
                        className="h-8 w-full rounded-lg border border-border/20 bg-background/50 px-2 text-[13px] font-bold outline-none focus:border-brand-light/40"
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <select
                        value={field.field_type}
                        aria-label="Tipo do campo"
                        onChange={(e) => {
                          const field_type = e.target.value as CustomFieldType
                          patchFieldLocal(field.id, { field_type })
                          persistField(field.id, { field_type })
                        }}
                        className="h-8 w-full rounded-lg border border-border/20 bg-background/50 px-2 text-[12px] outline-none [color-scheme:dark] focus:border-brand-light/40"
                      >
                        {typeOptions(field.field_type).map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                      </select>
                    </div>
                    <div className="sm:col-span-3">
                      {newGroupFor === field.id ? (
                        <div className="flex items-center gap-1">
                          <input
                            autoFocus
                            value={newGroupName}
                            aria-label="Nome do novo grupo"
                            placeholder="Nome do grupo"
                            onChange={(e) => setNewGroupName(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') confirmNewGroup(field.id)
                              if (e.key === 'Escape') { e.stopPropagation(); setNewGroupFor(null) }
                            }}
                            className="h-8 min-w-0 flex-1 rounded-lg border border-border/20 bg-background/50 px-2 text-[12px] outline-none focus:border-brand-light/40"
                          />
                          <button type="button" onClick={() => confirmNewGroup(field.id)} className="rounded-lg bg-primary px-2 py-1 text-[11px] font-bold text-white">OK</button>
                          <button type="button" onClick={() => setNewGroupFor(null)} aria-label="Cancelar" className="rounded-lg p-1 text-muted-foreground hover:text-foreground"><X className="h-3.5 w-3.5" /></button>
                        </div>
                      ) : (
                        <select
                          value={field.group_name}
                          aria-label="Grupo do campo"
                          onChange={(e) => handleGroupChange(field.id, e.target.value)}
                          className="h-8 w-full rounded-lg border border-border/20 bg-background/50 px-2 text-[12px] outline-none [color-scheme:dark] focus:border-brand-light/40"
                        >
                          {Array.from(new Set([field.group_name, ...groupOptions])).filter(Boolean).map((g) => (
                            <option key={g} value={g}>{g}</option>
                          ))}
                          <option value={NEW_GROUP_SENTINEL}>+ Novo grupo…</option>
                        </select>
                      )}
                    </div>
                    <div className="flex justify-end gap-1 sm:col-span-2">
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(field.id)}
                        aria-label={`Excluir o campo ${field.label}`}
                        title="Excluir campo"
                        className="rounded-lg p-2 text-red-500/60 transition-colors hover:bg-red-500/10 hover:text-red-500"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                  {confirmDeleteId === field.id && (
                    <div className="mt-2 flex flex-col gap-2 rounded-xl border border-red-500/30 bg-red-500/5 p-3 sm:flex-row sm:items-center sm:justify-between">
                      <span className="text-[12px] text-foreground">Excluir este campo? Todos os dados salvos nele serão perdidos.</span>
                      <div className="flex gap-2">
                        <button type="button" onClick={() => setConfirmDeleteId(null)} disabled={deleting} className="rounded-lg px-3 py-1.5 text-[12px] text-muted-foreground hover:bg-white/5 hover:text-foreground">Cancelar</button>
                        <button type="button" onClick={() => handleDeleteField(field.id)} disabled={deleting} className="rounded-lg bg-red-500 px-3 py-1.5 text-[12px] font-bold text-white hover:bg-red-600 disabled:opacity-50">
                          {deleting ? 'Excluindo...' : 'Excluir'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ))}

              <button
                type="button"
                onClick={handleAddField}
                disabled={adding}
                className="mt-4 flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-border/20 py-4 text-xs font-bold text-muted-foreground transition-all hover:border-brand-light/40 hover:bg-brand-light/5 hover:text-brand-light disabled:opacity-60"
              >
                {adding ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Adicionar novo campo
              </button>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex justify-end border-t border-border/10 bg-muted/5 px-4 py-4 sm:px-8 sm:py-6">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-foreground px-8 py-3 text-[13px] font-bold text-background shadow-lg transition-all hover:opacity-90"
          >
            Concluir
          </button>
        </div>
      </div>
    </div>
  )
}
