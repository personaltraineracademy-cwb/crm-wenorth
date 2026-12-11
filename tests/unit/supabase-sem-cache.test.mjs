// O Next 14 guarda em cache (por 1 ano) todo fetch GET feito numa rota que não
// usa cookies: tarefas agendadas e avisos de outros sistemas. O cliente de
// serviço lê o banco nessas rotas, então toda chamada dele precisa ir com
// cache: 'no-store'. Sem isso, a tarefa agendada passa a enxergar uma lista
// de canais antiga para sempre (foi o defeito achado na conferência do WhatsApp).
import assert from 'node:assert/strict'
import test from 'node:test'

test('cliente de serviço nunca lê o banco do cache do Next', async () => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://127.0.0.1:9'
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'chave-de-teste'

  const calls = []
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (input, init) => {
    calls.push({ url: String(input instanceof Request ? input.url : input), cache: init?.cache })
    return new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } })
  }

  try {
    const { createServiceClient } = await import('../../lib/supabase/service.ts')
    const supabase = createServiceClient()
    await supabase.from('channel_connections').select('id').eq('provider', 'whatsapp_waha')
    await supabase.from('messages').update({ status: 'read' }).eq('id', '00000000-0000-0000-0000-000000000000')
    await supabase.rpc('route_new_conversation', { p_conversation_id: '00000000-0000-0000-0000-000000000000' })
  } finally {
    globalThis.fetch = originalFetch
  }

  assert.equal(calls.length, 3, 'as três chamadas passaram pelo fetch do cliente')
  for (const call of calls) {
    assert.equal(call.cache, 'no-store', `sem cache em ${call.url}`)
  }
})
