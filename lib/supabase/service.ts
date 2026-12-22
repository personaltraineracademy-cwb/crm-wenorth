import { createClient } from '@supabase/supabase-js'
import type { Database } from '@/types/supabase'

// Service role client: bypasses RLS — use only in Server Actions for trusted ops.
// Never expose this client to the browser.
export function createServiceClient() {
  return createClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    {
      // Sem o relógio que renova a sessão: aqui não há sessão, e ele nunca para.
      // Ligado, prende na memória um cliente por clique até o servidor cair.
      auth: { persistSession: false, autoRefreshToken: false },
      global: {
        // O Next 14 guarda em cache (por 1 ano) todo fetch GET feito em rota que não
        // usa cookies: tarefas agendadas, avisos de outros sistemas e a API pública.
        // `dynamic = 'force-dynamic'` não desliga isso. O banco nunca pode ser lido
        // do cache: a tarefa passaria a enxergar uma lista antiga para sempre.
        fetch: (input: RequestInfo | URL, init?: RequestInit) => fetch(input, { ...init, cache: 'no-store' }),
      },
    }
  )
}
