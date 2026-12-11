import type { Metadata, Viewport } from 'next'
import { JetBrains_Mono, Space_Grotesk } from 'next/font/google'
import './globals.css'
import { ThemeProvider } from '@/components/providers/theme-provider'
import { Toaster } from '@/components/ui/sonner'
import { getAppUrl } from '@/lib/app-url'

const spaceGrotesk = Space_Grotesk({ subsets: ['latin'], variable: '--font-sans' })
const jetBrainsMono = JetBrains_Mono({ subsets: ['latin'], variable: '--font-mono' })

const SITE_NAME = 'WeNorth CRM'
const SITE_DESCRIPTION =
  'CRM para pequenas e médias empresas: funil de vendas em Kanban, leads, calendário de atividades, painel de resultados e caixa de conversas do WhatsApp e do Instagram.'

/** Endereço público do site. Se a variável de ambiente estiver malformada, não derruba o app inteiro. */
function getMetadataBase(): URL | undefined {
  try {
    return new URL(getAppUrl())
  } catch {
    return undefined
  }
}

export const metadata: Metadata = {
  metadataBase: getMetadataBase(),
  applicationName: SITE_NAME,
  title: {
    template: `%s · ${SITE_NAME}`,
    default: SITE_NAME,
  },
  description: SITE_DESCRIPTION,
  openGraph: {
    type: 'website',
    siteName: SITE_NAME,
    locale: 'pt_BR',
    title: SITE_NAME,
    description: SITE_DESCRIPTION,
  },
  twitter: {
    card: 'summary_large_image',
    title: SITE_NAME,
    description: SITE_DESCRIPTION,
  },
}

export const viewport: Viewport = {
  themeColor: '#050606',
  colorScheme: 'dark',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" className={`${spaceGrotesk.variable} ${jetBrainsMono.variable} dark`} suppressHydrationWarning>
      <body className="antialiased">
        <ThemeProvider
          attribute="class"
          defaultTheme="dark"
          enableSystem={false}
          disableTransitionOnChange
        >
          {/* Antes do conteúdo: assim os avisos disparados quando a página abre não se perdem. */}
          <Toaster position="top-right" closeButton duration={5000} />
          {children}
        </ThemeProvider>
      </body>
    </html>
  )
}
