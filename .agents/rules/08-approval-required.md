# Política de Aprovação Humana Obrigatória

Para evitar regressões graves e perda de estabilidade, o Gemini/Antigravity deve **PARAR** a execução e pedir permissão explícita (confirmação do usuário) ANTES de realizar qualquer uma das seguintes ações:

## Ações de Risco Crítico
1. **Instalar ou Remover Dependências**: Modificar `package.json` ou apagar arquivos de lock (`package-lock.json`).
2. **Modificar Esquema de Banco de Dados**: Criar tabelas, modificar colunas, ou rodar comandos que gerem novas migrations (`supabase migration new`).
3. **Deploys**: Tentar enviar código para produção ou invocar gatilhos de Vercel/Netlify.
4. **Variáveis de Ambiente**: Solicitar para gravar chaves de produção em arquivos `.env`.
5. **Apagar Código em Massa**: Deletar diretórios inteiros (como `app/` ou `components/`).
6. **Modificar Ecossistema Legado**: Alterar, apagar ou editar `CLAUDE.md` e a pasta `.claude/`.

## Comandos que Exigem Permissão
Não execute silenciosamente:
- `npm install` (ou pnpm/yarn equivalentes)
- `npm run build` (como tarefa autônoma destrutiva sem aviso)
- Comandos destrutivos de CLI do Supabase (ex: `supabase db reset`)

*Ao atingir esses pontos, escreva: "Aguardando confirmação do usuário para prosseguir com a ação destrutiva."*
