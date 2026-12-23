'use client'

import { Children, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { DividedList } from './ui'

/** Mostra os primeiros itens e um botão para abrir o resto. */
export function ShowMore({ initial, label, children }: { initial: number; label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const items = Children.toArray(children)
  const hidden = items.length - initial
  return (
    <>
      <DividedList>{open ? items : items.slice(0, initial)}</DividedList>
      {hidden > 0 && (
        <div className="border-t border-line/[0.07] px-3 py-2">
          <Button type="button" variant="ghost" size="sm" className="w-full" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
            {open ? 'Mostrar menos' : `Ver mais ${hidden} ${label}`}
          </Button>
        </div>
      )}
    </>
  )
}
