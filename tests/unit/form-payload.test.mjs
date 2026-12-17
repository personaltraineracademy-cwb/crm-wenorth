// Rodar: npm run test:unit
// Respostas de formulário: leitura do corpo, achatamento por formato, campos do contato e nota.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildAnswersNote,
  detectContactFields,
  extractTracking,
  flattenFormPayload,
  isValidFieldMapTarget,
  normalizeKey,
  parseTextBody,
  hasOriginData,
  parseUrlEncoded,
  splitTracking,
  withPageUrlParams,
} from '../../lib/services/form-payload.ts'

const values = (answers) => Object.fromEntries(answers.map((a) => [a.key, a.value]))
const labels = (answers) => Object.fromEntries(answers.map((a) => [a.key, a.label]))

// ─── Leitura do corpo ─────────────────────────────────────────────────────────

test('urlencoded: acentos, +, colchetes e chaves repetidas', () => {
  const body = 'nome=Jo%C3%A3o+Silva&a[b]=2&a[c][d]=3&t[]=x&t[]=y&r=1&r=2&vazio='
  assert.deepEqual(parseUrlEncoded(body), {
    nome: 'João Silva',
    a: { b: '2', c: { d: '3' } },
    t: ['x', 'y'],
    r: ['1', '2'],
    vazio: '',
  })
})

test('urlencoded: não aceita chave perigosa (__proto__)', () => {
  const out = parseUrlEncoded('__proto__[x]=1&ok=2')
  assert.equal(out.ok, '2')
  assert.equal({}.x, undefined)
})

test('texto: JSON em text/plain, urlencoded em text/plain, lixo e vazio', () => {
  assert.deepEqual(parseTextBody('{"a":1}', 'text/plain'), { ok: true, value: { a: 1 }, kind: 'json' })
  assert.deepEqual(parseTextBody('a=1&b=2', 'text/plain;charset=UTF-8'), { ok: true, value: { a: '1', b: '2' }, kind: 'urlencoded' })
  assert.deepEqual(parseTextBody('a=1', 'application/x-www-form-urlencoded'), { ok: true, value: { a: '1' }, kind: 'urlencoded' })
  assert.deepEqual(parseTextBody('{"a":1}', 'application/json; charset=utf-8'), { ok: true, value: { a: 1 }, kind: 'json' })
  assert.equal(parseTextBody('isto não é nada', 'text/plain').ok, false)
  assert.equal(parseTextBody('{quebrado', 'application/json').ok, false)
  assert.deepEqual(parseTextBody('   ', 'application/json'), { ok: true, value: {}, kind: 'json' })
})

// ─── Achatar ──────────────────────────────────────────────────────────────────

test('objeto simples: texto, número, lista, sim/não; vazio e nulo ficam de fora', () => {
  const { format, answers } = flattenFormPayload({
    nome: 'Ana',
    idade: 31,
    interesses: ['a', 'b'],
    aceita: true,
    recusa: false,
    vazio: '',
    nada: null,
  })
  assert.equal(format, 'generic')
  assert.deepEqual(values(answers), { nome: 'Ana', idade: '31', interesses: 'a, b', aceita: 'Sim', recusa: 'Não' })
})

test('objeto dentro de objeto vira chave com ponto; lista de um objeto é aberta', () => {
  const { answers } = flattenFormPayload([{ contato: { nome: 'Ana', endereco: { cidade: 'SP' } }, tags: ['x', 'y'] }])
  assert.deepEqual(values(answers), { 'contato.nome': 'Ana', 'contato.endereco.cidade': 'SP', tags: 'x, y' })
})

test('corpo que não é objeto vira uma única resposta', () => {
  const { answers } = flattenFormPayload('olá')
  assert.equal(answers.length, 1)
  assert.equal(answers[0].value, 'olá')
})

test('arquivos: só o nome fica registrado', () => {
  const { answers } = flattenFormPayload({ nome: 'Ana' }, [{ field: 'curriculo', name: 'cv.pdf' }])
  const file = answers.find((a) => a.key === 'curriculo')
  assert.ok(file)
  assert.match(file.value, /cv\.pdf/)
})

test('Meta Lead Ads: field_data direto', () => {
  const { format, answers } = flattenFormPayload({
    id: '123',
    created_time: '2026-12-01T10:00:00+0000',
    field_data: [
      { name: 'full_name', values: ['Maria Souza'] },
      { name: 'email', values: ['maria@exemplo.com'] },
      { name: 'phone_number', values: ['+5511999990000'] },
      { name: 'qual_o_seu_orçamento?', values: ['Até 1000', 'Mais de 1000'] },
    ],
  })
  assert.equal(format, 'meta')
  const v = values(answers)
  assert.equal(v.full_name, 'Maria Souza')
  assert.equal(v.email, 'maria@exemplo.com')
  assert.equal(v['qual_o_seu_orçamento?'], 'Até 1000, Mais de 1000')
  assert.equal(v.id, '123')
  assert.equal(labels(answers)['qual_o_seu_orçamento?'], 'qual o seu orçamento?')
})

test('Meta Lead Ads: dentro de entry[].changes[].value', () => {
  const { format, answers } = flattenFormPayload({
    object: 'page',
    entry: [{ id: '1', changes: [{ field: 'leadgen', value: { leadgen_id: '999', form_id: '7', field_data: [{ name: 'email', values: ['a@b.com'] }] } }] }],
  })
  assert.equal(format, 'meta')
  assert.equal(values(answers).email, 'a@b.com')
  assert.ok(answers.some((a) => a.value === '999'), 'o resto do que veio também fica')
})

test('Typeform: respostas tipadas, títulos da definição e campos ocultos', () => {
  const { format, answers } = flattenFormPayload({
    event_type: 'form_response',
    form_response: {
      definition: { fields: [{ id: 'f1', title: 'Qual é o seu nome?', ref: 'nome' }, { id: 'f2', title: 'Seu e-mail', ref: 'mail' }, { id: 'f3', title: 'Telefone' }, { id: 'f4', title: 'Plano' }, { id: 'f5', title: 'Extras' }, { id: 'f6', title: 'Aceita?' }, { id: 'f7', title: 'Quantos?' }] },
      hidden: { utm_source: 'google' },
      answers: [
        { type: 'text', text: 'Maria', field: { id: 'f1', ref: 'nome', type: 'short_text' } },
        { type: 'email', email: 'maria@exemplo.com', field: { id: 'f2', ref: 'mail', type: 'email' } },
        { type: 'phone_number', phone_number: '+5511999990000', field: { id: 'f3', type: 'phone_number' } },
        { type: 'choice', choice: { label: 'Pro' }, field: { id: 'f4', type: 'multiple_choice' } },
        { type: 'choices', choices: { labels: ['A', 'B'], other: 'C' }, field: { id: 'f5', type: 'multiple_choice' } },
        { type: 'boolean', boolean: true, field: { id: 'f6', type: 'yes_no' } },
        { type: 'number', number: 5, field: { id: 'f7', type: 'number' } },
      ],
    },
  })
  assert.equal(format, 'typeform')
  const v = values(answers)
  assert.equal(v.nome, 'Maria')
  assert.equal(v.mail, 'maria@exemplo.com')
  assert.equal(v.f3, '+5511999990000')
  assert.equal(v.f4, 'Pro')
  assert.equal(v.f5, 'A, B, C')
  assert.equal(v.f6, 'Sim')
  assert.equal(v.f7, '5')
  assert.equal(v.utm_source, 'google')
  assert.equal(labels(answers).nome, 'Qual é o seu nome?')
  assert.equal(answers.find((a) => a.key === 'f3').hint, 'phone')
  assert.equal(answers.find((a) => a.key === 'mail').hint, 'email')
})

test('Elementor em JSON: fields com título e valor, e a página de origem', () => {
  const { format, answers } = flattenFormPayload({
    form: { id: 'x', name: 'Contato' },
    fields: {
      name: { id: 'name', type: 'text', title: 'Nome', value: 'Carlos', raw_value: 'Carlos' },
      email: { id: 'email', type: 'email', title: 'E-mail', value: 'c@x.com' },
      msg: { id: 'msg', type: 'textarea', title: 'Sua mensagem', value: 'Oi' },
    },
    meta: { page_url: { title: 'Page URL', value: 'https://site.com/contato' } },
  })
  assert.equal(format, 'elementor')
  const v = values(answers)
  assert.equal(v.name, 'Carlos')
  assert.equal(v.msg, 'Oi')
  assert.equal(v.page_url, 'https://site.com/contato')
  assert.equal(labels(answers).msg, 'Sua mensagem')
})

test('Elementor/WordPress urlencoded: form_fields[...] e fields[id][title]', () => {
  const a = flattenFormPayload(parseUrlEncoded('post_id=5&form_id=abc&form_fields[name]=Carlos&form_fields[email]=c@x.com'))
  assert.equal(a.format, 'elementor')
  assert.equal(values(a.answers).name, 'Carlos')
  assert.equal(values(a.answers).email, 'c@x.com')
  assert.equal(values(a.answers).post_id, '5')

  const b = flattenFormPayload(parseUrlEncoded('fields[nome][title]=Nome&fields[nome][value]=Bia&fields[fone][title]=Telefone&fields[fone][value]=11999990000'))
  assert.equal(b.format, 'elementor')
  assert.equal(values(b.answers).nome, 'Bia')
  assert.equal(labels(b.answers).fone, 'Telefone')
})

test('Google Forms (Apps Script): objeto simples, responses e namedValues', () => {
  const a = flattenFormPayload({ 'Qual é o seu nome?': 'Davi', 'Seu e-mail': 'd@x.com' })
  assert.equal(values(a.answers)['Qual é o seu nome?'], 'Davi')

  const b = flattenFormPayload({ responses: { 'Qual é o seu nome?': 'Davi', Interesses: ['A', 'B'] } })
  assert.equal(b.format, 'google')
  assert.equal(values(b.answers)['Qual é o seu nome?'], 'Davi')
  assert.equal(values(b.answers).Interesses, 'A, B')

  const c = flattenFormPayload({ namedValues: { Nome: ['Davi'], Email: ['d@x.com'] } })
  assert.equal(c.format, 'google')
  assert.equal(values(c.answers).Nome, 'Davi')

  const d = flattenFormPayload({ responses: [{ question: 'Nome', answer: 'Davi' }, { question: 'Cidade', answer: 'Rio' }] })
  assert.equal(values(d.answers).Nome, 'Davi')
  assert.equal(values(d.answers).Cidade, 'Rio')
})

test('Tally: data.fields com label e opções', () => {
  const { format, answers } = flattenFormPayload({
    eventId: 'e1',
    eventType: 'FORM_RESPONSE',
    data: {
      formName: 'Contato',
      fields: [
        { key: 'question_a', label: 'Nome', type: 'INPUT_TEXT', value: 'Eva' },
        { key: 'question_b', label: 'E-mail', type: 'INPUT_EMAIL', value: 'e@x.com' },
        { key: 'question_c', label: 'Serviço', type: 'MULTIPLE_CHOICE', value: ['o2'], options: [{ id: 'o1', text: 'Site' }, { id: 'o2', text: 'Loja' }] },
        { key: 'question_d', label: 'Anexo', type: 'FILE_UPLOAD', value: [{ name: 'a.pdf', url: 'https://x/a.pdf' }] },
      ],
    },
  })
  assert.equal(format, 'tally')
  const v = values(answers)
  assert.equal(v.question_a, 'Eva')
  assert.equal(v.question_c, 'Loja')
  assert.match(v.question_d, /a\.pdf/)
  assert.equal(labels(answers).question_c, 'Serviço')
})

// ─── Campos do contato ────────────────────────────────────────────────────────

const detect = (payload, map = {}) => detectContactFields(flattenFormPayload(payload).answers, map)

test('apelidos de nome, e-mail, telefone, empresa, cargo, valor, produto e mensagem', () => {
  const r = detect({
    'Nome Completo': 'Ana Lima',
    'E-mail': 'ANA@X.com',
    WhatsApp: '11 98888-7777',
    Empresa: 'Acme',
    Cargo: 'Diretora',
    Valor: '1500',
    Produto: 'Plano A',
    Observações: 'Quero proposta',
  })
  assert.deepEqual(r.fields, {
    name: 'Ana Lima',
    email: 'ANA@X.com',
    phone: '11 98888-7777',
    company_name: 'Acme',
    job_title: 'Diretora',
    estimated_value: '1500',
    product: 'Plano A',
    notes: 'Quero proposta',
  })
})

test('mais apelidos, sem diferenciar maiúsculas, espaços, _ e -', () => {
  assert.equal(detect({ SEU_NOME: 'A' }).fields.name, 'A')
  assert.equal(detect({ full_name: 'A' }).fields.name, 'A')
  assert.equal(detect({ email_address: 'a@b.co' }).fields.email, 'a@b.co')
  assert.equal(detect({ 'seu-email': 'a@b.co' }).fields.email, 'a@b.co')
  assert.equal(detect({ phone_number: '1199990000' }).fields.phone, '1199990000')
  assert.equal(detect({ Celular: '1199990000' }).fields.phone, '1199990000')
  assert.equal(detect({ fone: '1199990000' }).fields.phone, '1199990000')
  assert.equal(detect({ tel: '1199990000' }).fields.phone, '1199990000')
  assert.equal(detect({ company: 'X' }).fields.company_name, 'X')
  assert.equal(detect({ company_name: 'X' }).fields.company_name, 'X')
  assert.equal(detect({ job_title: 'X' }).fields.job_title, 'X')
  assert.equal(detect({ profissão: 'X' }).fields.job_title, 'X')
  assert.equal(detect({ estimated_value: '9' }).fields.estimated_value, '9')
  assert.equal(detect({ product: 'X' }).fields.product, 'X')
  assert.equal(detect({ message: 'X' }).fields.notes, 'X')
  assert.equal(detect({ comentário: 'X' }).fields.notes, 'X')
  assert.equal(detect({ nome_completo: 'X' }).fields.name, 'X')
  assert.equal(normalizeKey('  Nome_Completo-Ação '), 'nomecompletoacao')
})

test('nome e sobrenome se juntam; nome completo vence', () => {
  assert.equal(detect({ first_name: 'Ana', last_name: 'Lima' }).fields.name, 'Ana Lima')
  assert.equal(detect({ primeiro_nome: 'Ana', Sobrenome: 'Lima' }).fields.name, 'Ana Lima')
  assert.equal(detect({ first_name: 'Ana' }).fields.name, 'Ana')
  assert.equal(detect({ nome: 'Ana Maria Lima', first_name: 'Ana', last_name: 'Lima' }).fields.name, 'Ana Maria Lima')
})

test('acha pelo último pedaço da chave e pela pergunta escrita', () => {
  assert.equal(detect({ contato: { email: 'a@b.co' } }).fields.email, 'a@b.co')
  const r = detect({ 'Qual é o seu e-mail?': 'a@b.co', 'Qual o seu WhatsApp?': '11 99999-0000', 'Qual é o seu nome completo?': 'Ana' })
  assert.equal(r.fields.email, 'a@b.co')
  assert.equal(r.fields.phone, '11 99999-0000')
  assert.equal(r.fields.name, 'Ana')
})

test('Typeform: o tipo da resposta acha e-mail e telefone mesmo com chave estranha', () => {
  const r = detectContactFields(
    [
      { key: 'x1', label: 'Pergunta 1', value: 'a@b.co', hint: 'email' },
      { key: 'x2', label: 'Pergunta 2', value: '+55 11 99999-0000', hint: 'phone' },
    ],
    {}
  )
  assert.equal(r.fields.email, 'a@b.co')
  assert.equal(r.fields.phone, '+55 11 99999-0000')
})

test('entre vários candidatos a e-mail, fica o que parece e-mail', () => {
  const r = detect({ 'Aceita receber e-mail?': 'Sim', email: 'a@b.co' })
  assert.equal(r.fields.email, 'a@b.co')
})

test('field_map vence o reconhecimento automático e aceita campo personalizado', () => {
  const r = detect(
    { nome: 'Automático', apelido: 'Manual', 'Qual seu plano?': 'Pro', cidade: 'SP', email: 'a@b.co' },
    { apelido: 'name', 'Qual seu plano?': 'custom:11111111-1111-1111-1111-111111111111', cidade: 'custom:22222222-2222-2222-2222-222222222222' }
  )
  assert.equal(r.fields.name, 'Manual')
  assert.equal(r.fields.email, 'a@b.co')
  assert.deepEqual(
    r.custom.map((c) => [c.fieldId, c.value]).sort(),
    [['11111111-1111-1111-1111-111111111111', 'Pro'], ['22222222-2222-2222-2222-222222222222', 'SP']]
  )
})

test('field_map casa pela pergunta ou pela chave, sem diferenciar maiúsculas', () => {
  const r = detectContactFields([{ key: 'q1', label: 'Qual é o seu Nome?', value: 'Zé' }], { 'qual é o seu nome?': 'name' })
  assert.equal(r.fields.name, 'Zé')
})

test('alvos válidos do mapeamento', () => {
  assert.equal(isValidFieldMapTarget('name'), true)
  assert.equal(isValidFieldMapTarget('first_name'), true)
  assert.equal(isValidFieldMapTarget('custom:11111111-1111-1111-1111-111111111111'), true)
  assert.equal(isValidFieldMapTarget('custom:abc'), false)
  assert.equal(isValidFieldMapTarget('workspace_id'), false)
})

// ─── Origem ───────────────────────────────────────────────────────────────────

test('UTMs, gclid, fbclid e página: do corpo e da URL do webhook', () => {
  const answers = flattenFormPayload({ nome: 'A', UTM_Source: 'google', 'utm-medium': 'cpc', gclid: 'g1', page_url: 'https://s.com/p', referrer: 'https://google.com' }).answers
  const t = extractTracking(answers, { utm_campaign: 'black', utm_source: 'ignorado', fbclid: 'f1' })
  assert.deepEqual(t, {
    utm_source: 'google',
    utm_medium: 'cpc',
    utm_campaign: 'black',
    gclid: 'g1',
    fbclid: 'f1',
    page_url: 'https://s.com/p',
    referrer: 'https://google.com',
  })
  assert.deepEqual(extractTracking([], {}), {})
})

// ─── Nota ─────────────────────────────────────────────────────────────────────

test('nota: título, pergunta e resposta, origem', () => {
  const answers = [
    { key: 'nome', label: 'Nome', value: 'Ana' },
    { key: 'msg', label: 'Mensagem', value: 'linha 1\nlinha 2' },
  ]
  const note = buildAnswersNote('Site', answers, { utm_source: 'google' })
  assert.match(note, /^Respostas do formulário Site\n/)
  assert.match(note, /Nome: Ana/)
  assert.match(note, /Mensagem: linha 1\n {2}linha 2/)
  assert.match(note, /Origem:\nutm_source: google/)
})

test('nota: nunca passa do limite e avisa quando corta', () => {
  const answers = Array.from({ length: 80 }, (_, i) => ({ key: `k${i}`, label: `Pergunta ${i}`, value: 'x'.repeat(400) }))
  const note = buildAnswersNote('Site', answers, {}, 5000)
  assert.ok(note.length <= 5000, `tamanho ${note.length}`)
  assert.match(note, /Pergunta 0:/)
  assert.match(note, /mais \d+ resposta/)
})

test('reconhece nomes comuns de campo (Contact Form 7 e variações)', async () => {
  const { detectContactFields } = await import('../../lib/services/form-payload.ts')
  const answers = [
    { key: 'nome_cliente', label: 'nome_cliente', value: 'Joana Prado' },
    { key: 'whats', label: 'whats', value: '11977776666' },
    { key: 'email-456', label: 'email-456', value: 'joana@exemplo.com' },
    { key: 'your-message', label: 'your-message', value: 'Quero saber o preço' },
  ]
  const { fields } = detectContactFields(answers, {})
  assert.equal(fields.name, 'Joana Prado')
  assert.equal(fields.phone, '11977776666')
  assert.equal(fields.email, 'joana@exemplo.com')
  assert.equal(fields.notes, 'Quero saber o preço')
  const cf7 = detectContactFields([{ key: 'tel-123', label: 'tel-123', value: '(11) 97777-6666' }], {})
  assert.equal(cf7.fields.phone, '(11) 97777-6666')
})

test('telefone com texto junto: fica o primeiro número', async () => {
  const { cleanFormPhone } = await import('../../lib/services/form-payload.ts')
  assert.equal(cleanFormPhone('11977776666 (whatsapp)'), '11977776666')
  assert.equal(cleanFormPhone('11977775555 / 1133334444'), '11977775555')
  assert.equal(cleanFormPhone('(11) 97777-6666'), '(11) 97777-6666')
  assert.equal(cleanFormPhone('não tenho'), 'não tenho')
})

// ─── Origem: placement, página, extras (histórico de cadastros) ──────────────

test('placement, utm_track, gbraid/wbraid e outros parâmetros de anúncio', () => {
  const answers = flattenFormPayload({
    nome: 'A',
    utm_placement: 'Instagram_Stories',
    utm_track: 't1',
    utm_id: '123',
    site_source_name: 'ig',
    gbraid: 'gb',
    wbraid: 'wb',
  }).answers
  assert.deepEqual(extractTracking(answers, {}), {
    utm_placement: 'Instagram_Stories',
    utm_track: 't1',
    utm_id: '123',
    site_source_name: 'ig',
    gbraid: 'gb',
    wbraid: 'wb',
  })
  // "placement" sozinho também vale como placement
  assert.deepEqual(extractTracking(flattenFormPayload({ placement: 'Facebook_Mobile_Feed' }).answers, {}), { utm_placement: 'Facebook_Mobile_Feed' })
})

test('página: "url" e "pagina" só contam se forem endereço http(s); page_url explícito vence', () => {
  const t = (body) => extractTracking(flattenFormPayload(body).answers, {})
  assert.deepEqual(t({ url: 'https://www.site.com.br/?utm_source=x' }), { page_url: 'https://www.site.com.br/?utm_source=x' })
  assert.deepEqual(t({ pagina: 'http://site.com/lp' }), { page_url: 'http://site.com/lp' })
  assert.deepEqual(t({ url: 'meu site' }), {})
  assert.deepEqual(t({ url: 'https://a.com/1', page_url: 'https://b.com/2' }), { page_url: 'https://b.com/2' })
})

test('separa o que vira coluna do que fica como extra', () => {
  const { columns, extra } = splitTracking({
    utm_source: 'facebook',
    utm_placement: 'Instagram_Feed',
    page_url: 'https://s.com',
    gclid: 'g',
    utm_id: '9',
    site_source_name: 'ig',
  })
  assert.equal(columns.utm_source, 'facebook')
  assert.equal(columns.utm_placement, 'Instagram_Feed')
  assert.equal(columns.page_url, 'https://s.com')
  assert.equal(columns.gclid, 'g')
  assert.equal(columns.utm_medium, null)
  assert.deepEqual(extra, { utm_id: '9', site_source_name: 'ig' })
  assert.equal(hasOriginData({ gclid: 'g' }), false)
  assert.equal(hasOriginData({ page_url: 'https://s.com' }), true)
  assert.equal(hasOriginData({ utm_placement: 'x' }), true)
})

test('UTMs, placement e cliques que vêm só dentro do endereço da página também são lidos', () => {
  const url = 'https://www.site.com.br/lp?utm_source=facebook&utm_medium=paid&utm_campaign=c1&utm_placement=Instagram_Stories&fbclid=FB1&utm_id=77&gclid=G1'
  const t = withPageUrlParams(extractTracking(flattenFormPayload({ nome: 'Ana', url }).answers, {}))
  assert.equal(t.page_url, url)
  assert.equal(t.utm_source, 'facebook')
  assert.equal(t.utm_medium, 'paid')
  assert.equal(t.utm_campaign, 'c1')
  assert.equal(t.utm_placement, 'Instagram_Stories')
  assert.equal(t.fbclid, 'FB1')
  assert.equal(t.gclid, 'G1')
  assert.equal(t.utm_id, '77')
})

test('campo enviado no corpo vence o que está no endereço da página', () => {
  const t = withPageUrlParams(extractTracking(flattenFormPayload({
    url: 'https://s.com/?utm_source=url&utm_placement=Feed',
    utm_source: 'corpo',
  }).answers, {}))
  assert.equal(t.utm_source, 'corpo')
  assert.equal(t.utm_placement, 'Feed')
})

test('endereço sem parâmetros, inválido ou ausente não muda nada', () => {
  assert.deepEqual(withPageUrlParams({ page_url: 'https://s.com/lp' }), { page_url: 'https://s.com/lp' })
  assert.deepEqual(withPageUrlParams({ page_url: 'não é endereço', utm_source: 'x' }), { page_url: 'não é endereço', utm_source: 'x' })
  assert.deepEqual(withPageUrlParams({ utm_source: 'x' }), { utm_source: 'x' })
})

test('endereço longo da página é guardado inteiro (até 2000 caracteres)', () => {
  const url = 'https://s.com/lp?utm_source=x&fbclid=' + 'a'.repeat(1500)
  assert.equal(extractTracking(flattenFormPayload({ url }).answers, {}).page_url, url)
  assert.equal(extractTracking(flattenFormPayload({ page_url: url }).answers, {}).page_url, url)
})

test('caractere nulo é removido da origem', () => {
  const t = extractTracking(flattenFormPayload({ utm_source: 'face\u0000book', page_url: 'https://s.com/\u0000x' }).answers, {})
  assert.equal(t.utm_source, 'facebook')
  assert.equal(t.page_url, 'https://s.com/x')
})
