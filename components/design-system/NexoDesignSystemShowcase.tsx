import {
  Bell,
  CalendarDays,
  ChevronDown,
  CircleAlert,
  LayoutDashboard,
  Plus,
  Search,
  Settings,
  Users,
} from 'lucide-react'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'

const colorTokens = [
  { name: 'Bunker', token: 'bg-primary', hex: 'rgb(var(--pf-bunker))', className: 'bg-bunker' },
  { name: 'Ebony Clay', token: 'bg-secondary', hex: 'rgb(var(--pf-surface-strong))', className: 'bg-ebony' },
  { name: 'Canary', token: 'accent-primary', hex: '#0e5a3c', className: 'bg-canary' },
  { name: 'Tidal', token: 'accent-secondary', hex: 'rgb(var(--pf-tidal))', className: 'bg-tidal' },
  { name: 'Geyser', token: 'text-brand-light', hex: 'rgb(var(--pf-geyser))', className: 'bg-geyser' },
  { name: 'Slate Gray', token: 'text-muted', hex: 'rgb(var(--pf-slate))', className: 'bg-slate' },
]

const spacingScale = [4, 8, 12, 16, 20, 24, 32, 40, 48, 64, 80, 96, 128]

const tableRows = [
  { lead: 'Juliana Castro', company: 'Pixel Haus', status: 'Novo Lead', owner: 'Wesley', value: 'R$ 18.500' },
  { lead: 'Henrique Dias', company: 'Clara Foods', status: 'Proposta', owner: 'João', value: 'R$ 42.000' },
  { lead: 'Larissa Souza', company: 'Vetor Solar', status: 'Ganho', owner: 'Wesley', value: 'R$ 31.200' },
]

export function NexoDesignSystemShowcase() {
  return (
    <div className="space-y-10">
      <ShowcaseHero />
      <FoundationSection />
      <ComponentsSection />
      <NavigationSection />
      <DataSection />
      <ContextSection />
    </div>
  )
}

function ShowcaseHero() {
  return (
    <section className="overflow-hidden rounded-[24px] border border-slate/10 bg-ebony">
      <div className="grid min-h-[360px] gap-8 p-8 lg:grid-cols-[0.85fr_1.15fr] lg:p-10">
        <div className="flex flex-col justify-between gap-10">
          <div>
            <Badge variant="default">Nexo Digital</Badge>
            <h1 className="mt-6 max-w-xl text-4xl font-bold leading-[1.05] tracking-[-0.01em] text-geyser lg:text-5xl">
              Design System WeNorth CRM
            </h1>
            <p className="mt-5 max-w-lg text-sm leading-6 text-slate">
              Fonte interna para aplicar a identidade Nexo no CRM com componentes densos,
              consistentes e prontos para operação comercial.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <MetricMini label="Rotas" value="6" />
            <MetricMini label="Tokens" value="24" />
            <MetricMini label="Base" value="Dark" />
          </div>
        </div>

        <div className="relative min-h-[300px] rounded-2xl border border-slate/10 bg-bunker p-4">
          <div className="absolute right-6 top-6 h-24 w-24 rounded-full bg-brand-light/10 blur-2xl" />
          <div className="relative flex h-full flex-col gap-4">
            <div className="flex items-center justify-between rounded-2xl border border-slate/10 bg-ebony p-4">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-canary text-white">
                  <LayoutDashboard className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-geyser">Dashboard</p>
                  <p className="text-xs text-slate">Visão geral comercial</p>
                </div>
              </div>
              <Button size="sm">
                <Plus className="h-4 w-4" />
                Novo lead
              </Button>
            </div>

            <div className="grid flex-1 gap-4 md:grid-cols-2">
              <Card>
                <CardHeader>
                  <CardDescription>Receita ganha</CardDescription>
                  <CardTitle className="text-3xl">R$ 84.300</CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="h-2 rounded-full bg-bunker">
                    <div className="h-full w-[68%] rounded-full bg-canary" />
                  </div>
                  <p className="mt-3 text-xs text-slate">68% da meta mensal</p>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardDescription>Atividades atrasadas</CardDescription>
                  <CardTitle className="text-3xl">18</CardTitle>
                </CardHeader>
                <CardContent>
                  <Badge variant="destructive">Precisa atenção</Badge>
                </CardContent>
              </Card>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}

function FoundationSection() {
  return (
    <section className="grid gap-6 xl:grid-cols-[0.8fr_1.2fr]">
      <SectionIntro
        eyebrow="Foundation"
        title="Tokens, grid e espaçamento"
        description="A referência visual do PDF organiza o sistema por fundações antes dos componentes. Aqui a mesma lógica é aplicada com a identidade Nexo."
      />

      <div className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Color palette</CardTitle>
            <CardDescription>Uso controlado do Canary como ponto focal.</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {colorTokens.map((color) => (
                <div key={color.hex} className="rounded-2xl border border-slate/10 bg-bunker p-3">
                  <div className={`h-16 rounded-xl ${color.className}`} />
                  <p className="mt-3 text-sm font-semibold text-geyser">{color.name}</p>
                  <p className="text-xs text-slate">{color.token}</p>
                  <p className="mt-2 font-mono text-xs text-slate">{color.hex}</p>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Grid system</CardTitle>
              <CardDescription>12 colunas, gutters consistentes e container amplo.</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-12 gap-2">
                {Array.from({ length: 12 }).map((_, index) => (
                  <div key={index} className="h-32 rounded-md border border-brand-light/20 bg-brand-light/10" />
                ))}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Spacing system</CardTitle>
              <CardDescription>Escala baseada em 4px para telas densas.</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-2">
                {spacingScale.slice(0, 9).map((space) => (
                  <div key={space} className="flex items-center gap-3">
                    <span className="w-10 font-mono text-xs text-slate">{space}px</span>
                    <div className="h-3 rounded-full bg-brand-light/25" style={{ width: space * 2 }} />
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </section>
  )
}

function ComponentsSection() {
  return (
    <section className="space-y-6">
      <SectionIntro
        eyebrow="Components"
        title="Matriz de componentes"
        description="Variações, tamanhos e estados devem aparecer juntos para evitar inconsistências quando forem aplicados nas telas reais."
      />

      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Buttons</CardTitle>
            <CardDescription>Primary, secondary, ghost, destructive e icon-only.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <ComponentRow label="Default">
              <Button>Salvar</Button>
              <Button variant="secondary">Duplicar</Button>
              <Button variant="outline">Cancelar</Button>
              <Button variant="ghost">Ver detalhes</Button>
              <Button variant="destructive">Excluir</Button>
            </ComponentRow>
            <ComponentRow label="With icon">
              <Button>
                <Plus className="h-4 w-4" />
                Novo Lead
              </Button>
              <Button variant="secondary">
                <Settings className="h-4 w-4" />
                Configurar
              </Button>
            </ComponentRow>
            <ComponentRow label="Icon only">
              <Button size="icon" aria-label="Buscar">
                <Search className="h-4 w-4" />
              </Button>
              <Button size="icon" variant="secondary" aria-label="Notificações">
                <Bell className="h-4 w-4" />
              </Button>
              <Button size="icon" variant="ghost" aria-label="Configurações">
                <Settings className="h-4 w-4" />
              </Button>
            </ComponentRow>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Inputs</CardTitle>
            <CardDescription>Campos básicos, busca, erro e estados desabilitados.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <FieldExample label="Nome">
              <Input placeholder="Nome do lead" />
            </FieldExample>
            <FieldExample label="Busca">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate" />
                <Input className="pl-9" placeholder="Buscar empresa..." />
              </div>
            </FieldExample>
            <FieldExample label="Select visual">
              <button className="flex h-10 w-full items-center justify-between rounded-[10px] border border-slate/30 bg-bunker px-3 text-sm text-geyser">
                Funil Principal
                <ChevronDown className="h-4 w-4 text-slate" />
              </button>
            </FieldExample>
            <FieldExample label="Erro">
              <Input aria-invalid placeholder="E-mail inválido" />
              <p className="mt-2 text-xs text-destructive">Informe um e-mail válido.</p>
            </FieldExample>
            <FieldExample className="sm:col-span-2" label="Observações">
              <Textarea placeholder="Notas comerciais, objeções e próximos passos..." />
            </FieldExample>
          </CardContent>
        </Card>
      </div>
    </section>
  )
}

function NavigationSection() {
  return (
    <section className="space-y-6">
      <SectionIntro
        eyebrow="Navigation"
        title="Sidebar, topbar e tabs"
        description="A navegação segue hierarquia clara: marca, módulos, grupos de configuração, busca global e usuário."
      />

      <div className="grid gap-6 xl:grid-cols-[280px_1fr]">
        <Card className="p-0">
          <div className="border-b border-slate/10 p-5">
            <p className="text-lg font-bold text-geyser">NEXO</p>
            <p className="text-xs uppercase tracking-[0.18em] text-slate">CRM</p>
          </div>
          <div className="space-y-1 p-3">
            <NavMockItem active icon={LayoutDashboard} label="Dashboard" />
            <NavMockItem icon={Users} label="Leads" />
            <NavMockItem icon={CalendarDays} label="Funis de Vendas" />
            <p className="px-4 pt-5 text-[11px] font-medium uppercase tracking-[0.18em] text-slate">
              Configurações
            </p>
            <NavMockItem icon={Settings} label="Configurações" />
          </div>
        </Card>

        <Card>
          <CardContent className="space-y-6 pt-0">
            <div className="flex items-center justify-between rounded-2xl border border-slate/10 bg-bunker p-4">
              <div>
                <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-slate">WeNorth CRM</p>
                <p className="text-sm font-semibold text-geyser">Leads</p>
              </div>
              <div className="hidden h-10 w-80 items-center gap-3 rounded-[10px] border border-slate/20 bg-ebony px-3 text-sm text-slate md:flex">
                <Search className="h-4 w-4" />
                Buscar leads, empresas ou negócios...
              </div>
              <Avatar>
                <AvatarFallback>WM</AvatarFallback>
              </Avatar>
            </div>

            <Tabs defaultValue="leads">
              <TabsList>
                <TabsTrigger value="leads">Leads</TabsTrigger>
                <TabsTrigger value="companies">Empresas</TabsTrigger>
                <TabsTrigger value="activities">Atividades</TabsTrigger>
              </TabsList>
              <TabsContent value="leads">
                <p className="text-sm text-slate">Tabs segmentam uma tela operacional sem trocar contexto visual.</p>
              </TabsContent>
              <TabsContent value="companies">
                <p className="text-sm text-slate">Empresas compartilham tabela, filtros e ações com leads.</p>
              </TabsContent>
              <TabsContent value="activities">
                <p className="text-sm text-slate">Atividades ficam como visão de produtividade.</p>
              </TabsContent>
            </Tabs>
          </CardContent>
        </Card>
      </div>
    </section>
  )
}

function DataSection() {
  return (
    <section className="space-y-6">
      <SectionIntro
        eyebrow="Data"
        title="Tabela system"
        description="A estrutura do PDF separa tabela, filtros e componentes de coluna. Esse padrão será aplicado em Leads e Empresas."
      />

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle>Lista comercial</CardTitle>
              <CardDescription>Header, linhas, status, owner e valor.</CardDescription>
            </div>
            <div className="flex gap-2">
              <Input className="w-64" placeholder="Buscar..." />
              <Button>
                <Plus className="h-4 w-4" />
                Novo
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Lead</TableHead>
                <TableHead>Empresa</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Responsável</TableHead>
                <TableHead className="text-right">Valor</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {tableRows.map((row) => (
                <TableRow key={row.lead}>
                  <TableCell>
                    <div className="flex items-center gap-3">
                      <Avatar size="sm">
                        <AvatarFallback>{row.lead.slice(0, 2).toUpperCase()}</AvatarFallback>
                      </Avatar>
                      <span className="font-semibold text-geyser">{row.lead}</span>
                    </div>
                  </TableCell>
                  <TableCell className="text-slate">{row.company}</TableCell>
                  <TableCell>
                    <Badge variant={row.status === 'Ganho' ? 'default' : 'secondary'}>{row.status}</Badge>
                  </TableCell>
                  <TableCell className="text-slate">{row.owner}</TableCell>
                  <TableCell className="text-right font-mono text-geyser">{row.value}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </section>
  )
}

function ContextSection() {
  return (
    <section className="space-y-6">
      <SectionIntro
        eyebrow="UI kit"
        title="Componentes em contexto"
        description="O sistema precisa provar que funciona em telas reais: dashboard, agenda, cards e estados vazios."
      />

      <div className="grid gap-6 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardDescription>Pipeline aberto</CardDescription>
            <CardTitle className="text-3xl">R$ 333.750</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {['Novo Lead', 'Contato', 'Proposta'].map((stage, index) => (
              <div key={stage}>
                <div className="mb-1 flex justify-between text-xs text-slate">
                  <span>{stage}</span>
                  <span>{[45, 62, 28][index]}%</span>
                </div>
                <div className="h-2 rounded-full bg-bunker">
                  <div className="h-full rounded-full bg-canary" style={{ width: `${[45, 62, 28][index]}%` }} />
                </div>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Estado vazio</CardTitle>
            <CardDescription>Mensagem curta e ação clara.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col items-center py-8 text-center">
            <CircleAlert className="h-10 w-10 text-slate" />
            <p className="mt-4 text-sm font-semibold text-geyser">Sem atividades no período</p>
            <p className="mt-2 max-w-56 text-sm text-slate">Crie uma próxima ação para manter o negócio em movimento.</p>
            <Button className="mt-5" size="sm">
              <Plus className="h-4 w-4" />
              Criar atividade
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Loading</CardTitle>
            <CardDescription>Skeletons discretos no dark mode.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <Skeleton className="h-8 w-2/3" />
            <Skeleton className="h-24 w-full" />
            <div className="grid grid-cols-3 gap-3">
              <Skeleton className="h-16" />
              <Skeleton className="h-16" />
              <Skeleton className="h-16" />
            </div>
          </CardContent>
        </Card>
      </div>
    </section>
  )
}

function SectionIntro({
  eyebrow,
  title,
  description,
}: {
  eyebrow: string
  title: string
  description: string
}) {
  return (
    <div>
      <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-brand-light">{eyebrow}</p>
      <h2 className="mt-2 text-2xl font-bold tracking-[-0.01em] text-geyser">{title}</h2>
      <p className="mt-3 max-w-2xl text-sm leading-6 text-slate">{description}</p>
    </div>
  )
}

function MetricMini({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-slate/10 bg-bunker p-4">
      <p className="font-mono text-2xl font-bold text-geyser">{value}</p>
      <p className="mt-1 text-[11px] font-medium uppercase tracking-[0.12em] text-slate">{label}</p>
    </div>
  )
}

function ComponentRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="mb-2 text-[11px] font-medium uppercase tracking-[0.12em] text-slate">{label}</p>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  )
}

function FieldExample({
  label,
  className,
  children,
}: {
  label: string
  className?: string
  children: React.ReactNode
}) {
  return (
    <div className={className}>
      <Label>{label}</Label>
      <div className="mt-2">{children}</div>
    </div>
  )
}

function NavMockItem({
  active,
  icon: Icon,
  label,
}: {
  active?: boolean
  icon: React.ElementType
  label: string
}) {
  return (
    <div
      className={`relative flex items-center gap-3 rounded-[10px] px-4 py-2.5 text-sm font-medium ${
        active ? 'text-geyser' : 'text-slate'
      }`}
    >
      {active && <span className="absolute inset-y-2 left-0 w-[3px] rounded-full bg-canary" />}
      <Icon className={`h-5 w-5 ${active ? 'text-brand-light' : 'text-slate'}`} />
      {label}
    </div>
  )
}
