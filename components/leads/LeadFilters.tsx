'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { Search, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { LEAD_STATUS_LABELS } from './LeadStatusBadge'
import { isLeadStatus, isRealDay, LEAD_STATUS_VALUES } from './lead-rules'

const STATUS_ITEMS = [
  { value: 'all', label: 'Todos os status' },
  ...LEAD_STATUS_VALUES.map((value) => ({ value, label: LEAD_STATUS_LABELS[value] })),
]

interface LeadFiltersProps {
  /** Pessoas do workspace para o filtro de responsável (vazio = não mostra o filtro). */
  owners?: { id: string; name: string }[]
}

export function LeadFilters({ owners = [] }: LeadFiltersProps) {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()

  const urlSearch = searchParams.get('search') ?? ''
  const rawStatus = searchParams.get('status') ?? 'all'
  const status = isLeadStatus(rawStatus) ? rawStatus : 'all'
  const rawOwner = searchParams.get('owner') ?? 'all'
  const owner = owners.some((o) => o.id === rawOwner) ? rawOwner : 'all'
  const rawFrom = searchParams.get('from')
  const rawTo = searchParams.get('to')
  const from = isRealDay(rawFrom) ? rawFrom : ''
  const to = isRealDay(rawTo) ? rawTo : ''

  const ownerItems = [{ value: 'all', label: 'Todos os responsáveis' }, ...owners.map((o) => ({ value: o.id, label: o.name }))]

  const [searchInput, setSearchInput] = useState(urlSearch)
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    setSearchInput(urlSearch)
  }, [urlSearch])

  useEffect(() => () => {
    if (debounceRef.current) clearTimeout(debounceRef.current)
  }, [])

  const hasActiveFilters = urlSearch !== '' || status !== 'all' || owner !== 'all' || from !== '' || to !== ''

  const updateParams = useCallback(
    (changes: Record<string, string>) => {
      const params = new URLSearchParams(searchParams.toString())
      for (const [key, value] of Object.entries(changes)) {
        if (value === '' || value === 'all') params.delete(key)
        else params.set(key, value)
      }
      // Filtro novo sempre volta para a primeira página.
      params.delete('page')
      const qs = params.toString()
      router.push(qs ? `${pathname}?${qs}` : pathname, { scroll: false })
    },
    [router, pathname, searchParams]
  )

  function handleSearchChange(event: React.ChangeEvent<HTMLInputElement>) {
    const value = event.target.value
    setSearchInput(value)
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(() => {
      const clean = value.replace(/\s+/g, ' ').trim()
      if (clean !== urlSearch) updateParams({ search: clean })
    }, 350)
  }

  function handleClear() {
    if (debounceRef.current) clearTimeout(debounceRef.current)
    setSearchInput('')
    const params = new URLSearchParams(searchParams.toString())
    for (const key of ['search', 'status', 'owner', 'from', 'to', 'page']) params.delete(key)
    const qs = params.toString()
    router.push(qs ? `${pathname}?${qs}` : pathname, { scroll: false })
  }

  return (
    <div
      className="flex flex-wrap items-end gap-3 rounded-[18px] p-3"
      style={{
        background: 'rgb(var(--pf-surface))',
        border: '1px solid rgb(var(--pf-line)/0.09)',
      }}
    >
      {/* Busca */}
      <div className="relative min-w-0 basis-full sm:basis-[240px] sm:flex-1">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate" />
        <Input
          placeholder="Buscar por nome, empresa, e-mail ou telefone..."
          aria-label="Buscar leads"
          className="h-11 pl-10"
          maxLength={100}
          value={searchInput}
          onChange={handleSearchChange}
        />
      </div>

      {/* Status */}
      <Select items={STATUS_ITEMS} value={status} onValueChange={(value) => updateParams({ status: value ?? 'all' })}>
        <SelectTrigger className="w-full sm:w-[200px]" aria-label="Filtrar por status">
          <SelectValue placeholder="Todos os status" />
        </SelectTrigger>
        <SelectContent>
          {STATUS_ITEMS.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      {/* Responsável (só para quem vê leads de todos) */}
      {owners.length > 1 && (
        <Select items={ownerItems} value={owner} onValueChange={(value) => updateParams({ owner: value ?? 'all' })}>
          <SelectTrigger className="w-full sm:w-[210px]" aria-label="Filtrar por responsável">
            <SelectValue placeholder="Todos os responsáveis" />
          </SelectTrigger>
          <SelectContent>
            {ownerItems.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}

      {/* Data de criação (dia no fuso do workspace) */}
      <div className="flex w-full items-center gap-2 sm:w-auto">
        <label className="sr-only" htmlFor="lead-filter-from">Criado a partir de</label>
        <Input
          id="lead-filter-from"
          type="date"
          lang="pt-BR"
          title="Criado a partir de"
          className="h-11 min-w-0 flex-1 sm:w-[150px] sm:flex-none"
          value={from}
          max={to || undefined}
          onChange={(event) => updateParams({ from: event.target.value })}
        />
        <span className="text-xs text-slate">até</span>
        <label className="sr-only" htmlFor="lead-filter-to">Criado até</label>
        <Input
          id="lead-filter-to"
          type="date"
          lang="pt-BR"
          title="Criado até"
          className="h-11 min-w-0 flex-1 sm:w-[150px] sm:flex-none"
          value={to}
          min={from || undefined}
          onChange={(event) => updateParams({ to: event.target.value })}
        />
      </div>

      {hasActiveFilters && (
        <Button
          variant="ghost"
          size="sm"
          onClick={handleClear}
          className="gap-1.5 text-slate hover:text-danger"
        >
          <X className="h-3.5 w-3.5" />
          Limpar filtros
        </Button>
      )}
    </div>
  )
}
