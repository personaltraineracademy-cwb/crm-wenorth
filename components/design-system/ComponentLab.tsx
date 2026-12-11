'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet'
import { Textarea } from '@/components/ui/textarea'

const STATUS_ITEMS = [
  { value: 'new', label: 'Novo Lead' },
  { value: 'contacted', label: 'Contato Realizado' },
  { value: 'won', label: 'Ganho' },
]

/** Componentes interativos de base (só aparece em desenvolvimento, junto com a vitrine). */
export function ComponentLab() {
  const [loading, setLoading] = useState(false)
  const [status, setStatus] = useState<string | null>('contacted')

  return (
    <section className="space-y-6 px-4 pb-10 sm:px-6" aria-label="Componentes interativos">
      <Card>
        <CardHeader>
          <CardTitle>Interativos</CardTitle>
          <CardDescription>Diálogo, folha lateral, seleção, menu, avisos e estados de campo.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-start gap-3">
          <Dialog>
            <DialogTrigger render={<Button variant="outline" />}>Abrir diálogo</DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Título do diálogo</DialogTitle>
                <DialogDescription>Conteúdo longo para testar a rolagem interna em telas pequenas.</DialogDescription>
              </DialogHeader>
              {Array.from({ length: 12 }).map((_, i) => (
                <Input key={i} placeholder={`Campo ${i + 1}`} />
              ))}
              <DialogFooter showCloseButton />
            </DialogContent>
          </Dialog>

          <Sheet>
            <SheetTrigger render={<Button variant="outline" />}>Abrir folha lateral</SheetTrigger>
            <SheetContent>
              <SheetHeader>
                <SheetTitle>Título da folha</SheetTitle>
                <SheetDescription>Painel lateral com rolagem.</SheetDescription>
              </SheetHeader>
              <div className="space-y-3 p-4">
                {Array.from({ length: 20 }).map((_, i) => (
                  <Input key={i} placeholder={`Campo ${i + 1}`} />
                ))}
              </div>
            </SheetContent>
          </Sheet>

          <Select items={STATUS_ITEMS} value={status} onValueChange={setStatus}>
            <SelectTrigger className="w-48" aria-label="Status">
              <SelectValue placeholder="Escolha o status" />
            </SelectTrigger>
            <SelectContent>
              {STATUS_ITEMS.map((s) => (
                <SelectItem key={s.value} value={s.value}>
                  {s.label}
                </SelectItem>
              ))}
              <SelectItem value="x" disabled>
                Indisponível
              </SelectItem>
            </SelectContent>
          </Select>

          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="outline" />}>Abrir menu</DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuGroup>
                <DropdownMenuLabel>Ações</DropdownMenuLabel>
              </DropdownMenuGroup>
              <DropdownMenuItem>
                Editar <DropdownMenuShortcut>Ctrl E</DropdownMenuShortcut>
              </DropdownMenuItem>
              <DropdownMenuItem disabled>Desabilitado</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive">Excluir</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <Button variant="secondary" onClick={() => toast.success('Salvo com sucesso')}>
            Aviso de sucesso
          </Button>
          <Button variant="secondary" onClick={() => toast.error('Não foi possível salvar. Tente de novo.')}>
            Aviso de erro
          </Button>
          <Button
            loading={loading}
            onClick={() => {
              setLoading(true)
              window.setTimeout(() => setLoading(false), 4000)
            }}
          >
            Botão com carregamento
          </Button>
        </CardContent>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <Input aria-invalid="true" defaultValue="e-mail-invalido" aria-label="Campo inválido" />
          <Input disabled defaultValue="Campo desabilitado" aria-label="Campo desabilitado" />
          <Textarea aria-invalid="true" defaultValue="Texto inválido" aria-label="Texto inválido" />
          <Textarea disabled defaultValue="Texto desabilitado" aria-label="Texto desabilitado" />
          <Input placeholder="Placeholder legível" aria-label="Com placeholder" />
          <Input defaultValue="Texto digitado" aria-label="Com texto" />
        </CardContent>
      </Card>
    </section>
  )
}
