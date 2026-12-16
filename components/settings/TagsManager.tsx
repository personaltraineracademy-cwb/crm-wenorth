'use client'

import { useState, useTransition } from 'react'
import { Plus, Pencil, Trash2, Tag, Lock } from 'lucide-react'
import { toast } from 'sonner'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { createTag, updateTag, deleteTag } from '@/lib/actions/tags'
import type { TagWithCount } from '@/lib/actions/tags'

const MAX_TAG_NAME = 40

const PRESET_COLORS: { value: string; label: string }[] = [
  { value: '#f87171', label: 'Vermelho' },
  { value: '#fb923c', label: 'Laranja' },
  { value: '#fbbf24', label: 'Âmbar' },
  { value: 'rgb(var(--pf-brand-light))', label: 'Verde-menta' },
  { value: '#4ade80', label: 'Verde' },
  { value: '#34d399', label: 'Esmeralda' },
  { value: '#22d3ee', label: 'Ciano' },
  { value: '#60a5fa', label: 'Azul' },
  { value: '#818cf8', label: 'Índigo' },
  { value: '#a78bfa', label: 'Violeta' },
  { value: '#e879f9', label: 'Fúcsia' },
  { value: '#a0a8a5', label: 'Cinza' },
]
const DEFAULT_COLOR = PRESET_COLORS[0].value

interface Props {
  initialTags: TagWithCount[]
  isAdmin: boolean
}

export function TagsManager({ initialTags, isAdmin }: Props) {
  const [tags, setTags] = useState<TagWithCount[]>(initialTags)
  const [dialogMode, setDialogMode] = useState<'create' | 'edit' | null>(null)
  const [editingTag, setEditingTag] = useState<TagWithCount | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<TagWithCount | null>(null)
  const [name, setName] = useState('')
  const [color, setColor] = useState(DEFAULT_COLOR)
  const [formError, setFormError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()

  function openCreate() {
    setName('')
    setColor(DEFAULT_COLOR)
    setFormError(null)
    setDialogMode('create')
  }

  function openEdit(tag: TagWithCount) {
    setEditingTag(tag)
    setName(tag.name)
    setColor(tag.color ?? DEFAULT_COLOR)
    setFormError(null)
    setDialogMode('edit')
  }

  function closeDialog() {
    setDialogMode(null)
    setEditingTag(null)
    setFormError(null)
  }

  function handleSubmit(e?: React.FormEvent) {
    e?.preventDefault()
    const cleanName = name.replace(/\s+/g, ' ').trim()
    if (!cleanName) {
      setFormError('Informe o nome da etiqueta.')
      return
    }
    setFormError(null)
    startTransition(async () => {
      if (dialogMode === 'create') {
        const result = await createTag({ name: cleanName, color })
        if (result.error || !('data' in result) || !result.data) {
          setFormError(result.error ?? 'Não foi possível criar a etiqueta.')
          return
        }
        const created = result.data
        setTags((prev) => [...prev, { ...created, usageCount: 0 }].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')))
        toast.success('Etiqueta criada.')
      } else if (dialogMode === 'edit' && editingTag) {
        const result = await updateTag(editingTag.id, { name: cleanName, color })
        if (result.error) {
          setFormError(result.error)
          return
        }
        setTags((prev) => prev.map((t) => (t.id === editingTag.id ? { ...t, name: cleanName, color } : t)))
        toast.success('Etiqueta atualizada.')
      }
      closeDialog()
    })
  }

  function handleDelete() {
    if (!deleteTarget) return
    const target = deleteTarget
    startTransition(async () => {
      const result = await deleteTag(target.id)
      if (result.error) {
        toast.error(result.error)
        return
      }
      setTags((prev) => prev.filter((t) => t.id !== target.id))
      setDeleteTarget(null)
      toast.success('Etiqueta excluída.')
    })
  }

  return (
    <div className="flex flex-col gap-6">
      {!isAdmin && (
        <p
          role="note"
          className="flex items-start gap-2 rounded-xl px-4 py-3 text-sm text-slate"
          style={{ background: 'rgb(var(--pf-line)/0.04)', border: '1px solid rgb(var(--pf-line)/0.08)' }}
        >
          <Lock className="mt-0.5 h-4 w-4 shrink-0" />
          Apenas administradores podem criar, editar ou excluir etiquetas. Você pode usá-las nos negócios.
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate">
          {tags.length === 0
            ? 'Nenhuma etiqueta criada ainda.'
            : `${tags.length} ${tags.length === 1 ? 'etiqueta' : 'etiquetas'}`}
        </p>
        {isAdmin && (
          <Button size="sm" onClick={openCreate} className="gap-1.5">
            <Plus className="h-3.5 w-3.5" />
            Nova etiqueta
          </Button>
        )}
      </div>

      {tags.length === 0 ? (
        <div
          className="flex flex-col items-center justify-center gap-3 rounded-2xl px-4 py-16"
          style={{ background: 'rgb(var(--pf-surface))', border: '1px dashed rgb(var(--pf-line)/0.10)' }}
        >
          <div
            className="flex h-10 w-10 items-center justify-center rounded-xl"
            style={{ background: 'rgb(var(--pf-line)/0.05)', border: '1px solid rgb(var(--pf-line)/0.08)' }}
          >
            <Tag className="h-5 w-5 text-slate" />
          </div>
          <p className="text-sm text-slate">Nenhuma etiqueta criada</p>
          <p className="max-w-xs text-center text-xs text-slate">
            Use etiquetas para categorizar os negócios e filtrar o funil.
          </p>
          {isAdmin && (
            <Button size="sm" variant="outline" onClick={openCreate} className="mt-1 gap-1.5">
              <Plus className="h-3.5 w-3.5" />
              Criar primeira etiqueta
            </Button>
          )}
        </div>
      ) : (
        <ul className="flex flex-wrap gap-3">
          {tags.map((tag) => {
            const tagColor = tag.color ?? DEFAULT_COLOR
            return (
              <li
                key={tag.id}
                className="group flex min-w-0 max-w-full items-center gap-2 rounded-full px-3 py-1.5 transition-all"
                style={{ background: `${tagColor}18`, border: `1px solid ${tagColor}40` }}
              >
                <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: tagColor }} />
                <span className="truncate text-sm font-medium text-geyser" title={tag.name}>{tag.name}</span>
                {tag.usageCount > 0 && (
                  <span
                    className="rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none text-slate"
                    style={{ background: 'rgb(var(--pf-line)/0.08)' }}
                    title={`Usada em ${tag.usageCount} ${tag.usageCount === 1 ? 'negócio' : 'negócios'}`}
                  >
                    {tag.usageCount}
                  </span>
                )}
                {isAdmin && (
                  <div className="flex items-center gap-0.5 opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
                    <button
                      type="button"
                      onClick={() => openEdit(tag)}
                      aria-label={`Editar etiqueta ${tag.name}`}
                      className="flex h-6 w-6 items-center justify-center rounded-full text-slate transition-colors hover:text-geyser focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(tag)}
                      aria-label={`Excluir etiqueta ${tag.name}`}
                      className="flex h-6 w-6 items-center justify-center rounded-full text-slate transition-colors hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}

      {/* Criar / editar */}
      <Dialog open={dialogMode !== null} onOpenChange={(open) => !open && closeDialog()}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{dialogMode === 'create' ? 'Nova etiqueta' : 'Editar etiqueta'}</DialogTitle>
            <DialogDescription>
              Escolha um nome curto (até {MAX_TAG_NAME} caracteres) e uma cor. Não pode haver duas etiquetas com o mesmo nome.
            </DialogDescription>
          </DialogHeader>

          <form id="tag-form" onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="tag-name">Nome</Label>
              <Input
                id="tag-name"
                placeholder="Ex.: VIP, Urgente, Cliente antigo"
                value={name}
                maxLength={MAX_TAG_NAME}
                aria-invalid={formError ? true : undefined}
                onChange={(e) => setName(e.target.value)}
              />
            </div>

            <div className="flex flex-col gap-2">
              <Label id="tag-color-label">Cor</Label>
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-labelledby="tag-color-label">
                {PRESET_COLORS.map((c) => (
                  <button
                    key={c.value}
                    type="button"
                    role="radio"
                    aria-checked={color === c.value}
                    aria-label={c.label}
                    onClick={() => setColor(c.value)}
                    className="h-7 w-7 rounded-full transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                    style={{
                      background: c.value,
                      outline: color === c.value ? `2px solid ${c.value}` : 'none',
                      outlineOffset: '2px',
                      transform: color === c.value ? 'scale(1.15)' : 'scale(1)',
                    }}
                  />
                ))}
              </div>

              <div className="mt-1 flex min-w-0 items-center gap-2">
                <div
                  className="flex min-w-0 max-w-full items-center gap-2 rounded-full px-3 py-1"
                  style={{ background: `${color}18`, border: `1px solid ${color}40` }}
                >
                  <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: color }} />
                  <span className="break-all text-sm font-medium text-geyser">{name.trim() || 'Prévia'}</span>
                </div>
              </div>
            </div>

            {formError && <p role="alert" className="text-sm text-danger">{formError}</p>}
          </form>

          <DialogFooter>
            <Button variant="ghost" onClick={closeDialog} disabled={isPending}>Cancelar</Button>
            <Button type="submit" form="tag-form" loading={isPending} disabled={!name.trim()}>
              {isPending ? 'Salvando…' : dialogMode === 'create' ? 'Criar etiqueta' : 'Salvar'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Confirmar exclusão */}
      <Dialog open={deleteTarget !== null} onOpenChange={(open) => !open && !isPending && setDeleteTarget(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Excluir etiqueta</DialogTitle>
            <DialogDescription>
              {deleteTarget && deleteTarget.usageCount > 0 ? (
                <>
                  A etiqueta <span className="break-all font-medium text-geyser">&ldquo;{deleteTarget.name}&rdquo;</span> está
                  em uso em <span className="font-medium text-geyser">{deleteTarget.usageCount}</span>{' '}
                  {deleteTarget.usageCount === 1 ? 'negócio' : 'negócios'}. Ao excluir, ela sai de todos eles. Isso não pode ser desfeito.
                </>
              ) : (
                <>
                  Tem certeza que deseja excluir <span className="break-all font-medium text-geyser">&ldquo;{deleteTarget?.name}&rdquo;</span>?
                  Isso não pode ser desfeito.
                </>
              )}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeleteTarget(null)} disabled={isPending}>Cancelar</Button>
            <Button variant="destructive" onClick={handleDelete} loading={isPending}>
              {isPending ? 'Excluindo…' : 'Excluir etiqueta'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
