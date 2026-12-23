'use client'

import { LogIn } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useEnterAccount } from '../useEnterAccount'

export function EnterButton({ accountId, accountName }: { accountId: string; accountName: string }) {
  const { enter, enteringId } = useEnterAccount()
  const entering = enteringId !== null
  return (
    <Button type="button" onClick={() => enter(accountId)} loading={entering} aria-label={`Entrar na conta ${accountName}`} className="flex-1 sm:flex-none">
      {!entering && <LogIn aria-hidden />}
      {entering ? 'Entrando…' : 'Entrar na conta'}
    </Button>
  )
}
