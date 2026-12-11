# Arquivos e Pastas Protegidos

A integridade do projeto e da convivência entre IA e desenvolvedor depende da preservação estrita destes arquivos. **NÃO modifique** nenhum dos itens abaixo sem aprovação prévia do usuário (ver `08-approval-required.md`).

## Arquivos de Ecossistema de IA Legado
- `CLAUDE.md`: O núcleo de contexto do Claude Code.
- `.claude/` (e todo o seu conteúdo): Workflows, agentes e configurações nativas do Claude.

## Arquivos Estruturais e de Deploy
- `package.json`
- `package-lock.json`
- `next.config.*`
- `postcss.config.*`
- `tailwind.config.*`

## Banco de Dados
- `supabase/migrations/`: Nunca apague, renomeie ou modifique migrations antigas. 

## Segurança e Segredos
- `.env*`: (Ex: `.env.local`, `.env.example`).
- Chaves literais no código ou URLs de banco.

*Regra de Ouro: Na dúvida, peça permissão.*
