# syntax=docker/dockerfile:1
# Contêiner do WeNorth CRM para rodar numa VM (servidor próprio).
#
# As variáveis vêm de um arquivo de ambiente passado como segredo no build
# (nunca ficam gravadas na imagem):
#   docker build --secret id=env,src=CAMINHO/.env.producao -t wenorth-crm .
# As NEXT_PUBLIC_* são gravadas no código do navegador nesse momento, então o
# arquivo precisa ter o endereço final em NEXT_PUBLIC_APP_URL.
# Na hora de rodar, o mesmo arquivo entra como env_file (docker compose).

FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM node:22-bookworm-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1 NEXT_OUTPUT_STANDALONE=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN --mount=type=secret,id=env,required=true \
    set -a && . /run/secrets/env && set +a && npm run build

FROM node:22-bookworm-slim AS run
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
COPY --from=build --chown=node:node /app/public ./public
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/login').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.js"]
