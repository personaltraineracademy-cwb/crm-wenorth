import { FlowBackground } from '@/components/auth/FlowBackground'

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden p-4">
      <FlowBackground />
      <div className="relative z-10 w-full">{children}</div>
    </div>
  )
}
