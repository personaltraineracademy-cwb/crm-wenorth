// Rodar: npm run test:unit
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  appRouteTarget,
  chooseActiveWorkspace,
  loadPlatformAccess,
  openEntryWorkspaceId,
  pickDefaultOwner,
  postLoginTarget,
} from '../../lib/platform/rules.ts'

const NOW = Date.parse('2026-12-22T15:00:00Z')
const HOUR = 3_600_000
const at = (ms) => new Date(NOW + ms).toISOString()

const CLIENTE = 'conta-do-cliente'
const PROPRIA = 'conta-propria'
const ENTRADA = 'entrada-1'

// ─── Entrada aberta ──────────────────────────────────────────────────────────

test('a entrada vale até a hora marcada; vencida, encerrada ou de conta apagada não vale', () => {
  const entry = (over) => ({ workspace_id: CLIENTE, expires_at: at(HOUR), ...over })
  assert.equal(openEntryWorkspaceId(entry({}), NOW), CLIENTE)
  assert.equal(openEntryWorkspaceId(entry({ expires_at: at(1) }), NOW), CLIENTE)
  assert.equal(openEntryWorkspaceId(entry({ expires_at: at(0) }), NOW), null)
  assert.equal(openEntryWorkspaceId(entry({ expires_at: at(-HOUR) }), NOW), null)
  assert.equal(openEntryWorkspaceId(entry({ workspace_id: null }), NOW), null)
  assert.equal(openEntryWorkspaceId(entry({ expires_at: 'data estragada' }), NOW), null)
  assert.equal(openEntryWorkspaceId(null, NOW), null)
})

// ─── Leitura no banco ────────────────────────────────────────────────────────

/** Banco de mentira: guarda o que foi consultado e devolve a resposta combinada por tabela. */
function fakeDb(answers) {
  const calls = []
  return {
    calls,
    from(table) {
      const call = { table, filters: [] }
      calls.push(call)
      const query = {
        select: () => query,
        eq: (column, value) => { call.filters.push([column, value]); return query },
        is: (column, value) => { call.filters.push([column, value]); return query },
        maybeSingle: async () => {
          const answer = answers[table]
          if (answer instanceof Error) throw answer
          return answer
        },
      }
      return query
    },
  }
}

const found = (data) => ({ data, error: null })
const failed = { data: null, error: { code: '42P01', message: 'tabela não existe' } }

test('usuário comum: uma consulta só, e nada de acesso mestre', async () => {
  const db = fakeDb({ platform_admins: found(null), platform_access_sessions: found({ id: ENTRADA, workspace_id: CLIENTE, expires_at: at(HOUR) }) })
  assert.deepEqual(await loadPlatformAccess(db, 'u1', null, NOW), { isPlatformAdmin: false, activeWorkspaceId: null })
  assert.deepEqual(db.calls.map((c) => c.table), ['platform_admins'])
  assert.deepEqual(db.calls[0].filters, [['user_id', 'u1']])
})

test('usuário comum que forja o cookie da entrada continua sem acesso', async () => {
  const db = fakeDb({ platform_admins: found(null), platform_access_sessions: found({ id: ENTRADA, workspace_id: CLIENTE, expires_at: at(HOUR) }) })
  assert.deepEqual(await loadPlatformAccess(db, 'u1', ENTRADA, NOW), { isPlatformAdmin: false, activeWorkspaceId: null })
})

test('mestre: com entrada aberta traz a conta; sem entrada, só diz que é mestre', async () => {
  const open = fakeDb({ platform_admins: found({ user_id: 'm1' }), platform_access_sessions: found({ id: ENTRADA, workspace_id: CLIENTE, expires_at: at(HOUR) }) })
  assert.deepEqual(await loadPlatformAccess(open, 'm1', ENTRADA, NOW), { isPlatformAdmin: true, activeWorkspaceId: CLIENTE })
  // Só a entrada dele, e só a que ainda não foi encerrada.
  assert.deepEqual(open.calls[1].filters, [['admin_id', 'm1'], ['ended_at', null]])

  const none = fakeDb({ platform_admins: found({ user_id: 'm1' }), platform_access_sessions: found(null) })
  assert.deepEqual(await loadPlatformAccess(none, 'm1', ENTRADA, NOW), { isPlatformAdmin: true, activeWorkspaceId: null })

  const expired = fakeDb({ platform_admins: found({ user_id: 'm1' }), platform_access_sessions: found({ id: ENTRADA, workspace_id: CLIENTE, expires_at: at(-1) }) })
  assert.deepEqual(await loadPlatformAccess(expired, 'm1', ENTRADA, NOW), { isPlatformAdmin: true, activeWorkspaceId: null })
})

test('a entrada só vale no navegador que entrou: outro aparelho não herda nem mistura as contas', async () => {
  // Computador entrou na conta A (entrada-1); o celular, com o mesmo login, entrou na B (entrada-2).
  const db = () => fakeDb({ platform_admins: found({ user_id: 'm1' }), platform_access_sessions: found({ id: 'entrada-2', workspace_id: 'conta-b', expires_at: at(HOUR) }) })
  const outside = { isPlatformAdmin: true, activeWorkspaceId: null }
  assert.deepEqual(await loadPlatformAccess(db(), 'm1', 'entrada-1', NOW), outside)
  assert.deepEqual(await loadPlatformAccess(db(), 'm1', null, NOW), outside)
  assert.deepEqual(await loadPlatformAccess(db(), 'm1', '', NOW), outside)
  assert.deepEqual(await loadPlatformAccess(db(), 'm1', 'entrada-2', NOW), { isPlatformAdmin: true, activeWorkspaceId: 'conta-b' })
})

test('erro no banco nunca dá acesso', async () => {
  const none = { isPlatformAdmin: false, activeWorkspaceId: null }
  assert.deepEqual(await loadPlatformAccess(fakeDb({ platform_admins: failed }), 'm1', ENTRADA, NOW), none)
  assert.deepEqual(await loadPlatformAccess(fakeDb({ platform_admins: new Error('sem rede') }), 'm1', ENTRADA, NOW), none)
  assert.deepEqual(
    await loadPlatformAccess(fakeDb({ platform_admins: found({ user_id: 'm1' }), platform_access_sessions: failed }), 'm1', ENTRADA, NOW),
    none
  )
})

// ─── Conta ativa ─────────────────────────────────────────────────────────────

const who = (over) => ({ entryWorkspaceId: null, cookieWorkspaceId: null, firstWorkspaceId: null, isPlatformAdmin: false, ...over })

test('usuário comum: o cookie conferido vale, senão a primeira conta, senão o cadastro da empresa', () => {
  assert.deepEqual(chooseActiveWorkspace(who({ cookieWorkspaceId: 'b', firstWorkspaceId: 'a' })), { workspaceId: 'b' })
  assert.deepEqual(chooseActiveWorkspace(who({ firstWorkspaceId: 'a' })), { workspaceId: 'a' })
  assert.deepEqual(chooseActiveWorkspace(who({})), { redirectTo: '/onboarding' })
})

test('a entrada mestre aberta vence o cookie, mesmo para quem também tem conta própria', () => {
  assert.deepEqual(
    chooseActiveWorkspace(who({ isPlatformAdmin: true, entryWorkspaceId: CLIENTE, cookieWorkspaceId: PROPRIA, firstWorkspaceId: PROPRIA })),
    { workspaceId: CLIENTE }
  )
  assert.deepEqual(chooseActiveWorkspace(who({ isPlatformAdmin: true, entryWorkspaceId: CLIENTE })), { workspaceId: CLIENTE })
})

test('mestre sem entrada aberta: usa a conta própria se tiver; senão painel mestre, nunca o cadastro da empresa', () => {
  assert.deepEqual(chooseActiveWorkspace(who({ isPlatformAdmin: true, cookieWorkspaceId: PROPRIA })), { workspaceId: PROPRIA })
  assert.deepEqual(chooseActiveWorkspace(who({ isPlatformAdmin: true, firstWorkspaceId: PROPRIA })), { workspaceId: PROPRIA })
  assert.deepEqual(chooseActiveWorkspace(who({ isPlatformAdmin: true })), { redirectTo: '/master' })
})

// ─── Para onde o middleware manda ────────────────────────────────────────────

const visitor = (over) => ({ isMember: false, isPlatformAdmin: false, hasOpenEntry: false, ...over })
const comum = visitor({ isMember: true })
const novo = visitor({})
const mestre = visitor({ isPlatformAdmin: true })
const mestreDentro = visitor({ isPlatformAdmin: true, hasOpenEntry: true })
const mestreComConta = visitor({ isPlatformAdmin: true, isMember: true })

test('telas do app: entra quem é da equipe ou tem entrada aberta; mestre sem entrada vai ao painel', () => {
  assert.equal(appRouteTarget('app', comum), null)
  assert.equal(appRouteTarget('app', novo), '/onboarding')
  assert.equal(appRouteTarget('app', mestre), '/master')
  assert.equal(appRouteTarget('app', mestreDentro), null)
  assert.equal(appRouteTarget('app', mestreComConta), null)
})

test('cadastro da empresa: só para quem não tem conta nenhuma e não é mestre', () => {
  assert.equal(appRouteTarget('onboarding', comum), '/dashboard')
  assert.equal(appRouteTarget('onboarding', novo), null)
  assert.equal(appRouteTarget('onboarding', mestre), '/master')
  assert.equal(appRouteTarget('onboarding', mestreDentro), '/dashboard')
  assert.equal(appRouteTarget('onboarding', mestreComConta), '/dashboard')
})

test('entrada vencida no meio do uso: o botão clicado recebe a resposta da ação, não um desvio de tela', () => {
  assert.equal(appRouteTarget('app', mestre, { isServerAction: true }), null)
  assert.equal(appRouteTarget('app', mestre, { isServerAction: false }), '/master')
  // Vale também para quem não é mestre e acabou de ficar sem conta.
  assert.equal(appRouteTarget('app', novo, { isServerAction: true }), null)
  assert.equal(appRouteTarget('app', comum, { isServerAction: true }), null)
})

test('nenhum caso fica rodando entre as telas', () => {
  for (const person of [comum, novo, mestre, mestreDentro, mestreComConta]) {
    for (const start of ['app', 'onboarding']) {
      let area = start
      let hops = 0
      for (;;) {
        const target = appRouteTarget(area, person)
        if (target === null || target === '/master') break
        area = target === '/onboarding' ? 'onboarding' : 'app'
        hops += 1
        assert.ok(hops <= 1, `laço a partir de ${start}: ${JSON.stringify(person)}`)
      }
    }
  }
})

// ─── Depois do login ─────────────────────────────────────────────────────────

test('depois do login: mestre no painel; os demais como sempre', () => {
  assert.equal(postLoginTarget({ next: null, isMember: true, isPlatformAdmin: false }), '/dashboard')
  assert.equal(postLoginTarget({ next: '/leads?x=1', isMember: true, isPlatformAdmin: false }), '/leads?x=1')
  assert.equal(postLoginTarget({ next: '/leads', isMember: false, isPlatformAdmin: false }), '/onboarding')
  assert.equal(postLoginTarget({ next: null, isMember: false, isPlatformAdmin: true }), '/master')
  assert.equal(postLoginTarget({ next: '/leads', isMember: false, isPlatformAdmin: true }), '/master')
  assert.equal(postLoginTarget({ next: '/leads', isMember: true, isPlatformAdmin: true }), '/master')
})

// ─── Responsável padrão ──────────────────────────────────────────────────────

test('responsável padrão na conta do cliente: o dono, se for da equipe; senão o admin mais antigo', () => {
  const m = (user_id, role, joined_at) => ({ user_id, role, joined_at })
  const equipe = [m('novo', 'admin', at(-1 * HOUR)), m('vendedor', 'member', at(-9 * HOUR)), m('antigo', 'admin', at(-5 * HOUR))]
  assert.equal(pickDefaultOwner('dono', [...equipe, m('dono', 'admin', at(0))]), 'dono')
  assert.equal(pickDefaultOwner('dono', equipe), 'antigo')
  assert.equal(pickDefaultOwner(null, equipe), 'antigo')
  // Sem nenhum admin na equipe não há a quem passar.
  assert.equal(pickDefaultOwner('dono', [m('vendedor', 'member', at(0))]), null)
  assert.equal(pickDefaultOwner('dono', []), null)
})

test('gravação de uma tela de outra conta é recusada; sem o cabeçalho não há o que conferir', async () => {
  const { isScreenOfWorkspace } = await import('../../lib/workspace-screen.ts')
  assert.equal(isScreenOfWorkspace('conta-a', 'conta-a'), true)
  assert.equal(isScreenOfWorkspace('conta-a', 'conta-b'), false)
  assert.equal(isScreenOfWorkspace(null, 'conta-b'), true)
})

test('botão clicado por quem perdeu o acesso não é desviado: a ação responde com aviso', () => {
  const semConta = { isMember: false, isPlatformAdmin: false, hasOpenEntry: false }
  assert.equal(appRouteTarget('app', semConta, { isServerAction: true }), null)
  assert.equal(appRouteTarget('app', semConta), '/onboarding')
})
