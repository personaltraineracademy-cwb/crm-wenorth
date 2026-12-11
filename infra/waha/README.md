# Servidor do WhatsApp por QR code (WAHA)

O PipeFlow conecta o WhatsApp do cliente por QR code usando o [WAHA](https://waha.devlike.pro/),
um servidor de código aberto que fala com o WhatsApp como se fosse o WhatsApp Web.
Esta pasta sobe esse servidor. O CRM conversa com ele por HTTP e recebe os avisos
(mensagem nova, entregue, lida, editada, apagada, sessão caiu) em `/api/webhooks/waha`.

- Um servidor WAHA atende todos os workspaces: cada canal conectado é uma "sessão".
- A versão usada é a gratuita (WAHA Core), com o motor GOWS, que não abre navegador.
- É uma conexão não oficial. O WhatsApp pode bloquear números que disparam mensagens
  em massa ou para quem nunca falou com o número. Para esse uso existe o canal
  "WhatsApp oficial (Cloud API)".

## O que precisa

- Uma máquina Linux com Docker, ligada o tempo todo (a Vercel não serve: o WAHA
  mantém conexões abertas com o WhatsApp). O motor GOWS é o mais leve do WAHA;
  acompanhe memória e CPU conforme o número de canais conectados crescer.
- Um endereço com HTTPS para o WAHA (ex.: `https://waha.seu-dominio.com`), porque
  o CRM em produção fala com ele pela internet.

## Subir

```bash
cd infra/waha
cp .env.example .env
```

Preencha o `.env` (os comandos para gerar a chave e o segredo estão dentro dele):

| Variável | O que é |
|---|---|
| `WAHA_API_KEY` | O **hash** `sha512:...` da chave da API. A chave em texto vai só no CRM. |
| `WHATSAPP_HOOK_URL` | Endereço do CRM que recebe os avisos: `https://SEU-CRM/api/webhooks/waha`. |
| `WHATSAPP_HOOK_HMAC_KEY` | Segredo que assina cada aviso. O mesmo valor vai no CRM. |
| `WAHA_BASE_URL` | Endereço público deste WAHA (ex.: `https://waha.seu-dominio.com`). |

```bash
docker compose up -d
docker compose ps        # deve mostrar "healthy" depois de ~40 s
```

A porta fica aberta só para a própria máquina (`127.0.0.1:3010`). Para o CRM
alcançar, ponha um proxy com HTTPS na frente. Exemplo com Caddy:

```
waha.seu-dominio.com {
    reverse_proxy 127.0.0.1:3010
}
```

Toda chamada exige a chave da API; só `/ping` e `/health` respondem sem ela.

## Ligar o CRM

No ambiente do CRM (Vercel → Settings → Environment Variables, ou `.env.local`):

| Variável | Valor |
|---|---|
| `WAHA_API_URL` | Endereço do WAHA, sem barra no final. |
| `WAHA_API_KEY` | A chave da API **em texto** (não o hash). |
| `WAHA_WEBHOOK_HMAC_KEY` | O mesmo segredo de `WHATSAPP_HOOK_HMAC_KEY`. |

Sem as três, o cartão "WhatsApp (QR code)" não aparece em Configurações → Canais.

No banco, rode as migrações `20261208000010` e `20261208000011`. A segunda também
agenda a conferência a cada 5 minutos (`/api/cron/waha-sync`), que usa os segredos
`app_base_url` e `vercel_cron_secret` do Vault, como as outras tarefas agendadas.

## Conferir

1. Em Configurações → Canais, clique em **Conectar canal** no cartão "WhatsApp (QR code)".
2. Leia o QR code com o celular (WhatsApp → Dispositivos conectados → Conectar dispositivo).
3. Mande uma mensagem de outro número para o número conectado: ela aparece na caixa
   de entrada e vira um lead e um negócio no funil escolhido em "Novas conversas".
4. Responda pelo CRM e confira no celular.

## Como funciona

- **Sessão:** uma por canal, com o nome `pf_<id do canal sem hífens>`. Sessões com
  outros nomes (de outro sistema no mesmo WAHA) são ignoradas.
- **Avisos:** cada aviso vem assinado (HMAC-SHA512 do corpo, cabeçalho
  `X-Webhook-Hmac`). Sem assinatura válida, o CRM responde 401 e não grava nada.
  O WAHA repete o aviso até 8 vezes quando o CRM não responde 2xx; repetição não
  duplica mensagem.
- **Só o que é novo:** ao parear, o CRM guarda o horário e ignora o que é anterior.
  Grupos, status, canais e listas de transmissão não entram.
- **Arquivos:** imagem, áudio, vídeo e documento são copiados para o armazenamento
  do CRM assim que chegam; no WAHA ficam só 1 hora.
- **Conferência periódica:** a cada 5 minutos o CRM acerta o estado dos canais,
  tenta religar sessão que caiu sem perder o pareamento, apaga QR code abandonado
  e busca mensagens que chegaram enquanto o CRM estava fora do ar. A busca vai da
  mais antiga para a mais nova e continua de onde parou na execução seguinte, então
  uma fila grande não deixa mensagem para trás.
- **Novas conversas:** cada conversa nova vira lead e negócio no funil escolhido em
  Configurações → Canais → "Novas conversas". Isso vale também para conversas que
  a pessoa começa pelo próprio celular. Quem não quiser, desliga a opção ali.
- **Mesmo contato, dois endereços:** o WhatsApp identifica a mesma pessoa ora pelo
  telefone, ora por um código interno (LID). O CRM procura a conversa pelos dois
  antes de criar outra, para não duplicar conversa, lead e negócio.
- **Queda de sessão:** se o celular desconectar o dispositivo, ou o WhatsApp
  encerrar a sessão, o canal aparece com erro em Configurações → Canais e pede um
  novo QR code. As conversas continuam na caixa de entrada.

## Limites conhecidos

- **Conta com chave de acesso (passkey):** quando o WhatsApp exige a chave de acesso
  para ligar um aparelho novo, a etapa só funciona no site do próprio WhatsApp. Essa
  conta não conecta por QR code aqui; a tela avisa e cancela o pedido.
- **Plano Free (1 canal conectado):** se o WhatsApp voltar de uma queda e o
  workspace já tiver outro canal conectado, a sessão fica parada (sem deslogar o
  celular). Ao liberar o limite, é só clicar em conectar de novo, sem novo QR code.
- **Duas conversas antigas da mesma pessoa:** se, por falha do WhatsApp em informar
  o telefone, a mesma pessoa já tiver ficado com duas conversas, o CRM não junta as
  duas sozinho; as mensagens novas passam a cair na conversa do telefone.
- **Trocar o número do canal:** as conversas do número antigo continuam no mesmo
  canal, junto com as do número novo.
- **Arquivo acima de 25 MB** não é copiado para o CRM.

## Cuidados

- **Backup de `dados/sessions`:** é o pareamento de todos os números. Sem essa pasta,
  todos precisam ler o QR code de novo.
- **Atualização:** a imagem tem versão fixa no `docker-compose.yml`. Antes de trocar
  a tag, leia o [changelog do WAHA](https://waha.devlike.pro/docs/overview/changelog/)
  e teste com um número de teste.
- **Nunca** rode `docker compose down -v` nem apague `dados/`.
- A chave da API e o segredo de assinatura ficam só no `.env` (fora do git) e nas
  variáveis do CRM.
