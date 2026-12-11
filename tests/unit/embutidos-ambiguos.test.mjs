// Quando duas tabelas têm MAIS DE UMA chave estrangeira entre si, o PostgREST
// recusa o select embutido sem dica ("more than one relationship", PGRST201) e
// o supabase-js devolve data = null. O código que só olha `data ?? []` segue
// como se a lista estivesse vazia: o defeito fica mudo.
// Já aconteceu duas vezes (deal_tags → tags no funil; messages → conversations
// nos avisos do WhatsApp). Este teste procura selects embutidos entre esses
// pares sem a dica `tabela!nome_da_chave(...)`.
//
// A lista de pares vem do banco (types/supabase.ts não traz todas as chaves).
// Ao criar uma segunda chave entre duas tabelas, rode a consulta abaixo e
// atualize a lista:
//   select least(conrelid::regclass::text, confrelid::regclass::text) || '|' ||
//          greatest(conrelid::regclass::text, confrelid::regclass::text)
//   from pg_constraint where contype = 'f' and connamespace = 'public'::regnamespace
//   group by 1 having count(*) > 1 order by 1;
//
// Limite: só enxerga `.from('tabela')` seguido de `.select('texto')` no mesmo
// trecho; select montado em variável não é analisado.
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')

/** Pares de tabelas com 2 chaves estrangeiras entre si (ordem alfabética dentro do par). */
const AMBIGUOUS_PAIRS = new Set([
  'conversations|messages',
  'dashboard_goals|pipelines',
  'dashboard_widgets|dashboards',
  'deal_activities|deals',
  'deal_history|deals',
  'deal_tags|deals',
  'deal_tags|tags',
  'deals|pipeline_stages',
  'deals|pipelines',
  'pipeline_members|pipelines',
  'playbook_activities|playbooks',
])

function sourceFiles(dir, found = []) {
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry.startsWith('.')) continue
    const full = path.join(dir, entry)
    if (statSync(full).isDirectory()) sourceFiles(full, found)
    else if (/\.(ts|tsx)$/.test(entry) && !entry.endsWith('.d.ts')) found.push(full)
  }
  return found
}

/** Relações embutidas de um select, com a tabela "mãe" de cada uma. */
function embeds(rootTable, select) {
  const found = []
  const stack = [rootTable]
  const pattern = /([A-Za-z_]\w*(?::[A-Za-z_]\w*)?)((?:![A-Za-z_]\w*)*)\s*\(|\)/g
  for (const match of select.matchAll(pattern)) {
    if (match[0] === ')') {
      if (stack.length > 1) stack.pop()
      continue
    }
    const table = match[1].includes(':') ? match[1].split(':')[1] : match[1]
    const hints = match[2].split('!').filter((part) => part && part !== 'inner' && part !== 'left')
    found.push({ parent: stack.at(-1), table, hinted: hints.length > 0 })
    stack.push(table)
  }
  return found
}

test('o analisador reconhece embutido com e sem dica', () => {
  assert.deepEqual(embeds('messages', 'id, conversations!inner(channel_connection_id)'), [
    { parent: 'messages', table: 'conversations', hinted: false },
  ])
  assert.deepEqual(embeds('messages', 'id, conversations!messages_conversation_id_fkey!inner(id, leads(name))'), [
    { parent: 'messages', table: 'conversations', hinted: true },
    { parent: 'conversations', table: 'leads', hinted: false },
  ])
  assert.deepEqual(embeds('deals', 'id, etapa:pipeline_stages(name)'), [{ parent: 'deals', table: 'pipeline_stages', hinted: false }])
})

test('nenhum select embutido entre tabelas com duas chaves fica sem dica', () => {
  const problems = []
  for (const dir of ['app', 'lib', 'components']) {
    for (const file of sourceFiles(path.join(ROOT, dir))) {
      const source = readFileSync(file, 'utf8')
      const query = /\.from\(\s*['"`](\w+)['"`]\s*\)\s*\.select\(\s*(['"`])([\s\S]*?)\2/g
      for (const match of source.matchAll(query)) {
        for (const embed of embeds(match[1], match[3])) {
          if (embed.hinted) continue
          if (AMBIGUOUS_PAIRS.has([embed.parent, embed.table].sort().join('|'))) {
            const line = source.slice(0, match.index).split('\n').length
            problems.push(`${path.relative(ROOT, file)}:${line}  ${embed.parent} → ${embed.table}`)
          }
        }
      }
    }
  }
  assert.deepEqual(problems, [], 'embutidos sem dica (use tabela!nome_da_chave(...))')
})
