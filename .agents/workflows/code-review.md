# Workflow: Code Review

Este workflow adapta o agente `code-reviewer` do Claude Code para um procedimento de revisão estruturado.

## Objetivo
Garantir a qualidade, segurança e manutenção do código seguindo os padrões do projeto.

## Checklist de Revisão

### Segurança (Crítico)
- [ ] O RLS está sendo aplicado e respeitado?
- [ ] Existe validação de permissões no lado do servidor (Server Actions/API)?
- [ ] Dados sensíveis estão protegidos?
- [ ] Chaves de API não estão expostas?

### Qualidade e Estilo
- [ ] O código segue as regras de `01-code-style.md`?
- [ ] O TypeScript está estrito (sem `any`)?
- [ ] Os nomes são claros e seguem as convenções?

### Arquitetura
- [ ] Componentes são Server Components por padrão?
- [ ] O uso de `"use client"` é justificado?
- [ ] A lógica de banco está isolada corretamente?

### Performance
- [ ] Existem queries N+1 óbvias?
- [ ] As imagens têm largura/altura definidas (evitar CLS)?

## Saída Esperada
Forneça um resumo da revisão com:
- **[CRÍTICO]**: Problemas que impedem o merge.
- **[ALTO]**: Problemas de arquitetura ou estilo grave.
- **[SUGESTÃO]**: Melhorias opcionais.

---
*Nota: Este workflow deve ser seguido manualmente durante a revisão de código.*
