'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Check, Loader2, Plus, X } from 'lucide-react'
import { toast } from 'sonner'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { getTags, setDealTag, type TagWithCount } from '@/lib/actions/tags'
import { cn } from '@/lib/utils/cn'
import { tagStyle } from '../tag-style'

type DealTag = { id: string; name: string; color: string }

interface DealTagsFieldProps {
  dealId: string
  tags: DealTag[]
  onChange: (tags: DealTag[]) => void
}

/** Etiquetas do negócio: mostra as aplicadas e deixa pôr ou tirar as do workspace. */
export function DealTagsField({ dealId, tags, onChange }: DealTagsFieldProps) {
  const [open, setOpen] = useState(false)
  const [available, setAvailable] = useState<TagWithCount[] | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  async function handleOpenChange(next: boolean) {
    setOpen(next)
    if (next) {
      const list = await getTags()
      setAvailable(list)
    }
  }

  async function toggle(tag: DealTag, applied: boolean) {
    if (busyId) return
    setBusyId(tag.id)
    const previous = tags
    const next = applied ? [...tags, { id: tag.id, name: tag.name, color: tag.color }] : tags.filter((t) => t.id !== tag.id)
    onChange(next)
    const res = await setDealTag(dealId, tag.id, applied)
    setBusyId(null)
    if (res.error) {
      onChange(previous)
      toast.error(res.error)
    }
  }

  const appliedIds = new Set(tags.map((t) => t.id))

  return (
    <div className="flex min-h-[40px] items-start justify-between gap-3 border-b border-border/5 px-4 py-2 sm:px-5">
      <span className="shrink-0 pt-1 text-xs text-muted-foreground">Etiquetas</span>
      <div className="flex min-w-0 flex-wrap items-center justify-end gap-1.5">
        {tags.map((tag) => {
          const look = tagStyle(tag.color)
          return (
            <span
              key={tag.id}
              className={cn('inline-flex items-center gap-1 rounded-full py-0.5 pl-2 pr-1 text-[11px] font-semibold', look.className)}
              style={look.style}
            >
              {tag.name}
              <button
                type="button"
                onClick={() => toggle(tag, false)}
                disabled={busyId !== null}
                aria-label={`Remover etiqueta ${tag.name}`}
                className="rounded-full p-0.5 opacity-70 transition-opacity hover:opacity-100 disabled:opacity-40"
              >
                <X className="h-3 w-3" aria-hidden />
              </button>
            </span>
          )
        })}
        <Popover open={open} onOpenChange={handleOpenChange}>
          <PopoverTrigger
            aria-label="Adicionar etiqueta"
            className="inline-flex items-center gap-1 rounded-full border border-dashed border-border px-2 py-0.5 text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            <Plus className="h-3 w-3" aria-hidden />
            {tags.length === 0 ? 'Adicionar' : 'Etiqueta'}
          </PopoverTrigger>
          <PopoverContent align="end" className="w-60 p-1.5">
            {available === null ? (
              <div className="flex items-center justify-center py-4 text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              </div>
            ) : available.length === 0 ? (
              <p className="px-2 py-3 text-xs text-muted-foreground">
                Nenhuma etiqueta criada ainda.{' '}
                <Link href="/settings/tags" className="font-medium text-primary underline-offset-2 hover:underline">
                  Criar etiquetas
                </Link>
              </p>
            ) : (
              <ul className="max-h-64 overflow-y-auto">
                {available.map((tag) => {
                  const applied = appliedIds.has(tag.id)
                  const look = tagStyle(tag.color)
                  return (
                    <li key={tag.id}>
                      <button
                        type="button"
                        onClick={() => toggle(tag, !applied)}
                        disabled={busyId !== null}
                        className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm transition-colors hover:bg-muted disabled:opacity-60"
                      >
                        <span className={cn('h-2.5 w-2.5 shrink-0 rounded-full', look.className)} style={look.style} aria-hidden />
                        <span className="min-w-0 flex-1 truncate">{tag.name}</span>
                        {busyId === tag.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" aria-hidden />
                        ) : applied ? (
                          <Check className="h-3.5 w-3.5 text-primary" aria-label="Aplicada" />
                        ) : null}
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </PopoverContent>
        </Popover>
      </div>
    </div>
  )
}
