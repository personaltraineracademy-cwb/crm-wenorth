'use client'

import { useFormStatus } from 'react-dom'
import { LogOut } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { signOut } from '@/lib/actions/auth'

function Submit() {
  const { pending } = useFormStatus()
  return (
    <Button type="submit" variant="ghost" size="sm" loading={pending}>
      {!pending && <LogOut aria-hidden />}
      Sair
    </Button>
  )
}

export function SignOutButton() {
  return (
    <form action={signOut}>
      <Submit />
    </form>
  )
}
