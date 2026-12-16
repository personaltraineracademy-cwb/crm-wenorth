// Endereço público do app (links de e-mail, convites, webhooks). Na Vercel, se
// NEXT_PUBLIC_APP_URL não foi informado, usa o domínio de produção do projeto.
const vercelProductionHost = process.env.VERCEL_PROJECT_PRODUCTION_URL
const appUrl = process.env.NEXT_PUBLIC_APP_URL || (vercelProductionHost ? `https://${vercelProductionHost}` : '')

/** @type {import('next').NextConfig} */
const nextConfig = {
  env: appUrl ? { NEXT_PUBLIC_APP_URL: appUrl } : {},
  // Permite rodar o servidor de desenvolvimento numa pasta separada do build
  // de produção (NEXT_DIST_DIR=.next-dev), sem um atrapalhar o outro.
  distDir: process.env.NEXT_DIST_DIR || '.next',
  // Pacote enxuto (server.js + só os módulos usados) para rodar em contêiner
  // numa VM (veja o Dockerfile). Na Vercel a variável não existe e nada muda.
  ...(process.env.NEXT_OUTPUT_STANDALONE === '1' ? { output: 'standalone' } : {}),
  // Só afeta `npm run dev`. Com o modo estrito do React 18, a lista de opções do
  // @base-ui/react 1.4 perde a referência aos itens (o efeito roda duas vezes e o
  // React 18 não repete os `ref`), e nenhum seletor do app aceita a escolha no
  // modo de desenvolvimento. O build de produção nunca foi afetado. Pode voltar
  // para `true` quando o projeto subir para o React 19.
  reactStrictMode: false,
  // Comprime as respostas HTML/JSON do servidor (gzip).
  compress: true,
  // Source maps no client custam build e banda em produção sem benefício ao usuário final.
  productionBrowserSourceMaps: false,
  // Evita carregar bibliotecas inteiras (barrel imports). Só os módulos usados
  // entram no bundle — reduz o JS baixado/parseado em cada página.
  // Cabeçalhos de segurança em todas as respostas: o CRM não pode ser aberto
  // dentro de um iframe de outro site (golpe de clique), o navegador não
  // adivinha o tipo de arquivo e o endereço completo não vaza para sites de fora.
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'Content-Security-Policy', value: "frame-ancestors 'self'" },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        ],
      },
    ]
  },
  experimental: {
    optimizePackageImports: [
      'lucide-react',
      'date-fns',
      'recharts',
      '@radix-ui/react-label',
      'sonner',
    ],
  },
};

export default nextConfig;
