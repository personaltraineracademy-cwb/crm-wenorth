// A biblioteca do banco liga, em cada cliente criado no servidor, um relógio que
// renova a sessão a cada 30 s e nunca para. O cliente de serviço nasce a cada
// clique e não tem sessão: com o relógio ligado, nenhum sai da memória, e a
// produção caiu duas vezes em 22/12/2026 por isso ("heap out of memory").
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import test from 'node:test'

const root = new URL('../../', import.meta.url)
const sources = ['middleware.ts', ...['lib', 'app'].flatMap((dir) =>
  readdirSync(new URL(dir, root), { recursive: true }).filter((f) => /\.tsx?$/.test(f)).map((f) => `${dir}/${f}`)
)].map((file) => ({ file, text: readFileSync(new URL(file, root), 'utf8') }))

test('todo cliente sem sessão desliga o relógio de renovação', () => {
  const makers = sources.filter((s) => /import\s*\{[^}]*\bcreateClient\b[^}]*\}\s*from\s*'@supabase\/supabase-js'/.test(s.text))
  assert.ok(makers.length >= 3, 'achou os arquivos que criam o cliente de serviço')
  for (const { file, text } of makers) {
    assert.match(text, /auth:\s*\{[^}]*autoRefreshToken:\s*false[^}]*\}/, `${file} precisa de autoRefreshToken: false`)
  }
})

test('cliente de serviço não deixa relógio ligado', async () => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://127.0.0.1:9'
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'chave-de-teste'
  const original = globalThis.setInterval
  let started = 0
  globalThis.setInterval = (...args) => { started += 1; return original(...args) }
  try {
    const { createServiceClient } = await import('../../lib/supabase/service.ts')
    for (let i = 0; i < 5; i++) createServiceClient()
    await new Promise((resolve) => setTimeout(resolve, 100))
  } finally {
    globalThis.setInterval = original
  }
  assert.equal(started, 0)
})
