import Link from 'next/link'
import { DocSidebar } from '@/components/docs/DocSidebar'
import { PipeFlowLogo } from '@/components/layout/PipeFlowLogo'

export default function DevelopersLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-50 border-b border-border/30 bg-background/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <Link href="/" aria-label="WeNorth CRM — página inicial" className="shrink-0">
              <span className="sm:hidden"><PipeFlowLogo compact /></span>
              <span className="hidden sm:inline"><PipeFlowLogo /></span>
            </Link>
            <span className="hidden text-muted-foreground/60 sm:inline">/</span>
            <Link href="/developers" className="truncate text-sm font-medium text-muted-foreground hover:text-foreground">
              Desenvolvedores
            </Link>
          </div>
          <div className="flex shrink-0 items-center gap-3">
            <a href="/api/openapi.json" target="_blank" rel="noopener noreferrer" className="hidden text-xs text-muted-foreground hover:text-foreground sm:inline">
              OpenAPI
            </a>
            <Link
              href="/settings/developers"
              className="rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90"
            >
              Meus tokens
            </Link>
          </div>
        </div>
      </header>

      <div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 py-6 sm:px-6 lg:flex-row lg:gap-10 lg:py-8">
        <DocSidebar />
        <main className="min-w-0 flex-1">{children}</main>
      </div>
    </div>
  )
}
