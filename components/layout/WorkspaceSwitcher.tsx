'use client'

import { useState, useTransition } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { ArrowLeft, Check, ChevronsUpDown, Loader2, Plus } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { switchWorkspace } from '@/lib/actions/collaboration'
import { announceWorkspaceChange } from '@/lib/workspace-broadcast'
import { createWorkspace } from '@/lib/actions/workspace'
import { useExitAccount } from '@/components/platform/useExitAccount'
import { toast } from 'sonner'
import { WORKSPACE_NAME_MAX } from '@/app/auth/rules'

export interface WorkspaceItem {
  id: string
  name: string
  plan: 'free' | 'pro'
  initials: string
  color: string
}

interface WorkspaceSwitcherProps {
  workspaces: WorkspaceItem[]
  currentWorkspaceId: string
  /** Menu lateral recolhido: só as iniciais do workspace. */
  compact?: boolean
  /** Login mestre: não cria workspace. */
  isMaster?: boolean
  /** Dentro da conta de um cliente pelo login mestre: só dá para voltar ao painel. */
  inMasterEntry?: boolean
}

function getInitials(name: string): string {
  return name
    .replace(/[^A-Za-z0-9À-ÖØ-öø-ÿ\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0] ?? '')
    .join('')
    .toUpperCase()
}

export function WorkspaceSwitcher({
  workspaces,
  currentWorkspaceId,
  compact = false,
  isMaster = false,
  inMasterEntry = false,
}: WorkspaceSwitcherProps) {
  const router = useRouter()
  const pathname = usePathname()
  const [isPending, startTransition] = useTransition()
  // O workspace ativo vem sempre do servidor (cookie); nada de cópia local que fica velha.
  const currentId = currentWorkspaceId
  const [newWsOpen, setNewWsOpen] = useState(false)
  const [newWsName, setNewWsName] = useState('')
  const [creating, setCreating] = useState(false)
  const { exit: exitAccount, pending: exiting } = useExitAccount()
  const busy = isPending || exiting

  const enriched = workspaces.map((w) => ({
    ...w,
    initials: w.initials || getInitials(w.name),
    color: w.color,
  }))

  const current = enriched.find((w) => w.id === currentId) ?? enriched[0]

  function handleSwitch(id: string) {
    if (id === currentId || isPending) return
    const target = enriched.find((w) => w.id === id)
    startTransition(async () => {
      const result = (await switchWorkspace(id).catch(() => null)) ?? {
        error: 'Não foi possível falar com o servidor. Confira a conexão e tente de novo.',
      }
      if (result.error) {
        toast.error(result.error)
        return
      }
      // Telas de um registro específico (lead, funil) não existem no outro workspace.
      const destination = pathname.startsWith('/leads/')
        ? '/leads'
        : pathname.startsWith('/pipeline')
          ? '/pipeline'
          : pathname
      announceWorkspaceChange(id)
      router.replace(destination)
      router.refresh()
      if (target) toast.success(`Você está no workspace ${target.name}.`)
    })
  }

  const trimmedNewName = newWsName.trim()
  const newNameValid = trimmedNewName.length >= 2 && trimmedNewName.length <= WORKSPACE_NAME_MAX

  async function handleCreateWorkspace(e?: React.FormEvent) {
    e?.preventDefault()
    if (!newNameValid || creating) return
    setCreating(true)
    // Em caso de sucesso a ação leva direto ao painel do workspace novo.
    const error = await createWorkspace(trimmedNewName)
    setCreating(false)
    if (error) {
      toast.error(error)
    } else {
      setNewWsOpen(false)
      setNewWsName('')
      router.refresh()
    }
  }

  if (!current) return null

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label={inMasterEntry ? `Conta atual: ${current.name}` : `Workspace atual: ${current.name}. Trocar de workspace`}
          title={compact ? current.name : undefined}
          className={
            compact
              ? 'flex h-10 w-full items-center justify-center rounded-xl transition-all duration-200 hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-light/60'
              : 'flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left transition-all duration-200 hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-light/60'
          }
        >
          {/* Workspace avatar */}
          <span
            className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg text-[11px] font-bold text-bunker"
            style={{ background: '#0e5a3c', color: '#ffffff' }}
          >
            {current.initials}
          </span>
          {!compact && (
          <span className="flex-1 truncate text-[13px] font-medium text-[rgb(var(--pf-heading))]">
            {current.name}
          </span>
          )}
          {!compact && current.plan === 'pro' && (
            <Badge className="h-4 border-0 px-1.5 py-0 text-[9px] font-bold" style={{ background: 'rgb(var(--pf-brand-light)/0.15)', color: 'rgb(var(--pf-brand-light))' }}>
              Pro
            </Badge>
          )}
          {busy ? (
            <Loader2 className="h-3.5 w-3.5 flex-shrink-0 animate-spin text-slate" />
          ) : (
            !compact && <ChevronsUpDown className="h-3.5 w-3.5 flex-shrink-0 text-slate" />
          )}
        </DropdownMenuTrigger>

        <DropdownMenuContent align="start" side={compact ? 'right' : undefined} sideOffset={6} className="min-w-[230px]">
          <DropdownMenuGroup>
            <DropdownMenuLabel className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate">
              {inMasterEntry ? 'Conta do cliente' : 'Workspaces'}
            </DropdownMenuLabel>

            {enriched.map((ws) => (
              <DropdownMenuItem
                key={ws.id}
                onClick={() => handleSwitch(ws.id)}
                className="flex items-center gap-2.5 py-2"
              >
                <span className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-md text-[10px] font-bold text-white" style={{ background: '#0e5a3c', color: '#ffffff' }}>
                  {ws.initials}
                </span>
                <span className="flex-1 truncate text-sm">{ws.name}</span>
                {ws.plan === 'pro' && (
                  <Badge variant="secondary" className="h-4 px-1.5 py-0 text-[9px]">
                    Pro
                  </Badge>
                )}
                {ws.id === currentId && <Check className="h-3.5 w-3.5 text-brand-light" />}
              </DropdownMenuItem>
            ))}
          </DropdownMenuGroup>

          {inMasterEntry && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem className="gap-2.5 py-2 text-slate" onClick={exitAccount} disabled={exiting}>
                <span className="flex h-6 w-6 items-center justify-center">
                  <ArrowLeft className="h-3.5 w-3.5" />
                </span>
                <span className="text-sm">Voltar ao painel mestre</span>
              </DropdownMenuItem>
            </>
          )}

          {!isMaster && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                className="gap-2.5 py-2 text-slate"
                onClick={() => setNewWsOpen(true)}
              >
                <span
                  className="flex h-6 w-6 items-center justify-center rounded-md"
                  style={{ border: '1px dashed rgb(var(--pf-line)/0.20)' }}
                >
                  <Plus className="h-3 w-3" />
                </span>
                <span className="text-sm">Novo workspace</span>
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={newWsOpen} onOpenChange={(open) => { if (!creating) setNewWsOpen(open) }}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Criar novo workspace</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreateWorkspace}>
            <div className="space-y-2 py-2">
              <Label htmlFor="new-ws-name">Nome da empresa ou time</Label>
              <Input
                id="new-ws-name"
                placeholder="Ex.: Acme Ltda."
                value={newWsName}
                maxLength={WORKSPACE_NAME_MAX}
                onChange={(e) => setNewWsName(e.target.value)}
                autoFocus
              />
              <p className="text-xs text-slate">De 2 a {WORKSPACE_NAME_MAX} caracteres.</p>
            </div>
            <DialogFooter className="mt-4">
              <Button type="button" variant="outline" onClick={() => setNewWsOpen(false)} disabled={creating}>
                Cancelar
              </Button>
              <Button type="submit" disabled={!newNameValid || creating}>
                {creating && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Criar workspace
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}
