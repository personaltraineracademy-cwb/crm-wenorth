import { FlowBackground } from '@/components/auth/FlowBackground'

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="force-dark relative flex min-h-screen items-center justify-center overflow-hidden bg-background p-4 text-foreground">
      <FlowBackground />
      <div className="relative z-10 w-full">{children}</div>
    </div>
  )
}
