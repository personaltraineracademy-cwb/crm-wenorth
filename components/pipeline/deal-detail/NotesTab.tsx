'use client'

import { useState } from 'react'
import { Clock, MessageSquare, Pencil, PlusCircle, Trash2 } from 'lucide-react'
import { formatDistanceToNow } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import type { DealHistory } from '@/types/supabase'
import { addHistoryNote, deleteHistoryNote, updateHistoryNote } from '@/lib/actions/history'
import { toast } from 'sonner'

interface NotesTabProps {
  dealId: string
  history: DealHistory[]
  currentUserId?: string | null
  isAdmin?: boolean
  onRefresh: () => void
}

export function NotesTab({ dealId, history, currentUserId = null, isAdmin = false, onRefresh }: NotesTabProps) {
  const [note, setNote] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editText, setEditText] = useState('')
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const notes = history.filter((event) => event.event_type === 'note_added')

  async function handleAddNote() {
    if (!note.trim()) return

    setIsSaving(true)
    try {
      const res = await addHistoryNote(dealId, note.trim())
      if (res.error) throw new Error(res.error)
      setNote('')
      toast.success('Nota adicionada')
      onRefresh()
    } catch (error) {
      toast.error(error instanceof Error && error.message ? error.message : 'Não foi possível salvar a nota. Tente de novo.')
    } finally {
      setIsSaving(false)
    }
  }

  async function handleSaveEdit(id: string) {
    if (!editText.trim()) return
    setBusyId(id)
    try {
      const res = await updateHistoryNote(id, editText)
      if (res.error) throw new Error(res.error)
      setEditingId(null)
      toast.success('Nota atualizada')
      onRefresh()
    } catch (error) {
      toast.error(error instanceof Error && error.message ? error.message : 'Não foi possível salvar a nota. Tente de novo.')
    } finally {
      setBusyId(null)
    }
  }

  async function handleDelete(id: string) {
    setBusyId(id)
    try {
      const res = await deleteHistoryNote(id)
      if (res.error) throw new Error(res.error)
      setConfirmDeleteId(null)
      toast.success('Nota apagada')
      onRefresh()
    } catch (error) {
      toast.error(error instanceof Error && error.message ? error.message : 'Não foi possível apagar a nota. Tente de novo.')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="flex h-full flex-col bg-background">
      <div className="border-b border-border/10 bg-brand-light/5 px-6 py-4">
        <h3 className="text-[13px] font-bold uppercase tracking-widest text-brand-light/80">Notas</h3>
        <p className="mt-1 text-xs text-muted-foreground">
          Registre contexto comercial, próximos combinados e observações importantes.
        </p>
      </div>

      <div className="flex-1 overflow-y-auto p-4 scrollbar-none sm:p-6">
        <div className="mb-6 rounded-2xl border border-brand-light/20 bg-brand-light/5 p-4">
          <textarea
            aria-label="Nova nota"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="Adicionar uma nota para o time..."
            className="min-h-[92px] w-full resize-none border-none bg-transparent text-sm leading-6 text-foreground outline-none placeholder:text-muted-foreground/70 focus:ring-0"
          />
          <div className="mt-3 flex justify-end">
            <button
              onClick={handleAddNote}
              disabled={isSaving || !note.trim()}
              className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-[11px] font-bold text-white transition-all hover:bg-primary/90 disabled:opacity-50"
            >
              <PlusCircle className="h-3.5 w-3.5" />
              {isSaving ? 'Salvando...' : 'Adicionar nota'}
            </button>
          </div>
        </div>

        <div className="space-y-3">
          {notes.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border/20 px-6 py-12 text-center">
              <MessageSquare className="mb-3 h-9 w-9 text-muted-foreground/20" />
              <p className="text-sm font-medium text-muted-foreground">Nenhuma nota registrada.</p>
            </div>
          ) : (
            notes.map((event) => {
              const isOwn = !!currentUserId && event.user_id === currentUserId
              const canEdit = isOwn
              const canDelete = isOwn || isAdmin
              const isEditing = editingId === event.id
              const isConfirming = confirmDeleteId === event.id
              const busy = busyId === event.id
              return (
                <article key={event.id} className="rounded-2xl border border-border/10 bg-card/40 p-4">
                  <div className="mb-2 flex items-center gap-2 text-[10px] font-semibold text-muted-foreground">
                    <Clock className="h-3 w-3" />
                    {formatDistanceToNow(new Date(event.created_at), { addSuffix: true, locale: ptBR })}
                    {event.edited_at && <span className="font-normal">(editada)</span>}
                    {!isEditing && !isConfirming && (canEdit || canDelete) && (
                      <span className="ml-auto flex items-center gap-1">
                        {canEdit && (
                          <button
                            type="button"
                            title="Editar nota"
                            aria-label="Editar nota"
                            onClick={() => {
                              setConfirmDeleteId(null)
                              setEditingId(event.id)
                              setEditText(event.details ?? '')
                            }}
                            className="rounded-md p-1 text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            title="Apagar nota"
                            aria-label="Apagar nota"
                            onClick={() => {
                              setEditingId(null)
                              setConfirmDeleteId(event.id)
                            }}
                            className="rounded-md p-1 text-muted-foreground hover:bg-red-500/10 hover:text-red-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </span>
                    )}
                    {isConfirming && (
                      <span className="ml-auto flex items-center gap-1.5">
                        <span className="text-[10.5px] font-normal text-muted-foreground">Apagar esta nota?</span>
                        <button
                          type="button"
                          onClick={() => handleDelete(event.id)}
                          disabled={busy}
                          className="rounded-md bg-red-500/15 px-2 py-1 text-[10.5px] font-bold text-red-400 hover:bg-red-500/25 disabled:opacity-50"
                        >
                          {busy ? 'Apagando...' : 'Confirmar'}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setConfirmDeleteId(null)}
                          className="rounded-md px-1.5 py-1 text-[10.5px] ui-muted-readable hover:text-foreground"
                        >
                          Cancelar
                        </button>
                      </span>
                    )}
                  </div>
                  {isEditing ? (
                    <div>
                      <textarea
                        aria-label="Editar nota"
                        value={editText}
                        onChange={(e) => setEditText(e.target.value)}
                        className="min-h-[80px] w-full resize-none rounded-lg border border-border/20 bg-transparent p-2 text-sm leading-6 text-foreground outline-none focus:border-brand-light/40"
                      />
                      <div className="mt-2 flex justify-end gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setEditingId(null)}
                          className="rounded-lg px-3 py-1.5 text-[11px] font-semibold ui-muted-readable hover:text-foreground"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSaveEdit(event.id)}
                          disabled={busy || !editText.trim()}
                          className="rounded-lg bg-primary px-3 py-1.5 text-[11px] font-bold text-white hover:bg-primary/90 disabled:opacity-50"
                        >
                          {busy ? 'Salvando...' : 'Salvar'}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <p className="whitespace-pre-wrap text-sm leading-6 text-foreground/80">{event.details}</p>
                  )}
                </article>
              )
            })
          )}
        </div>
      </div>
    </div>
  )
}
