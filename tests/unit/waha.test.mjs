// Rodar: npm run test:unit
// WhatsApp por QR code (WAHA): leitura dos avisos, assinatura e nomes de sessão.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import {
  ackToStatus,
  buildWahaMediaReference,
  describeSessionFailure,
  extractWahaMessage,
  isWahaShortId,
  normalizeWahaChatId,
  parseSessionStatus,
  parseWahaEvent,
  parseWahaMe,
  parseWahaMediaReference,
  parseWahaMessageId,
  phoneFromWahaChatId,
  sessionFailureReason,
  statusesReplaceableBy,
  verifyWahaSignature,
  wahaChatKind,
} from '../../lib/waha/payload.ts'
import { connectionIdFromSession, getWahaConfig, wahaSessionName } from '../../lib/waha/config.ts'

// ─── Assinatura ───────────────────────────────────────────────────────────────

// Exemplo publicado na documentação do WAHA ("Webhooks → HMAC authentication").
const DOC_BODY = '{"event":"message","session":"default","engine":"WEBJS"}'
const DOC_KEY = 'my-secret-key'
const DOC_HMAC =
  '208f8a55dde9e05519e898b10b89bf0d0b3b0fdf11fdbf09b6b90476301b98d8097c462b2b17a6ce93b6b47a136cf2e78a33a63f6752c2c1631777076153fa89'

test('assinatura: aceita o exemplo oficial do WAHA', () => {
  assert.equal(verifyWahaSignature(DOC_BODY, DOC_HMAC, 'sha512', DOC_KEY), true)
  assert.equal(verifyWahaSignature(DOC_BODY, DOC_HMAC.toUpperCase(), 'SHA512', DOC_KEY), true)
  assert.equal(verifyWahaSignature(DOC_BODY, DOC_HMAC, null, DOC_KEY), true, 'sem o cabeçalho do algoritmo vale sha512')
})

test('assinatura: recusa corpo alterado, segredo errado e cabeçalho ausente', () => {
  assert.equal(verifyWahaSignature(DOC_BODY + ' ', DOC_HMAC, 'sha512', DOC_KEY), false)
  assert.equal(verifyWahaSignature(DOC_BODY, DOC_HMAC, 'sha512', 'outro-segredo'), false)
  assert.equal(verifyWahaSignature(DOC_BODY, null, 'sha512', DOC_KEY), false)
  assert.equal(verifyWahaSignature(DOC_BODY, '', 'sha512', DOC_KEY), false)
  assert.equal(verifyWahaSignature(DOC_BODY, DOC_HMAC, 'sha512', ''), false)
  assert.equal(verifyWahaSignature(DOC_BODY, DOC_HMAC, 'sha512', undefined), false)
})

test('assinatura: recusa outro algoritmo e valor mal formado', () => {
  const sha256 = crypto.createHmac('sha256', DOC_KEY).update(DOC_BODY).digest('hex')
  assert.equal(verifyWahaSignature(DOC_BODY, sha256, 'sha256', DOC_KEY), false)
  assert.equal(verifyWahaSignature(DOC_BODY, DOC_HMAC, 'md5', DOC_KEY), false)
  assert.equal(verifyWahaSignature(DOC_BODY, DOC_HMAC.slice(0, 100), 'sha512', DOC_KEY), false)
  assert.equal(verifyWahaSignature(DOC_BODY, 'z'.repeat(128), 'sha512', DOC_KEY), false)
})

test('assinatura: corpo com acento e emoji é assinado como UTF-8', () => {
  const body = '{"payload":{"body":"Olá, tudo bem? 👋 ação"}}'
  const signature = crypto.createHmac('sha512', 'k').update(Buffer.from(body, 'utf8')).digest('hex')
  assert.equal(verifyWahaSignature(body, signature, 'sha512', 'k'), true)
})

// ─── Identificadores ──────────────────────────────────────────────────────────

test('endereço do chat: formato único', () => {
  assert.equal(normalizeWahaChatId('5511999998888@c.us'), '5511999998888@c.us')
  assert.equal(normalizeWahaChatId('5511999998888@s.whatsapp.net'), '5511999998888@c.us')
  assert.equal(normalizeWahaChatId('5511999998888:12@s.whatsapp.net'), '5511999998888@c.us')
  assert.equal(normalizeWahaChatId('123456789012345:3@lid'), '123456789012345@lid')
  assert.equal(normalizeWahaChatId(' 123456789012345@LID '), '123456789012345@lid')
  assert.equal(normalizeWahaChatId('sem-arroba'), null)
  assert.equal(normalizeWahaChatId(''), null)
  assert.equal(normalizeWahaChatId(null), null)
  assert.equal(normalizeWahaChatId(5511), null)
})

test('tipo do chat: só conversa individual entra no CRM', () => {
  assert.equal(wahaChatKind('5511999998888@c.us'), 'phone')
  assert.equal(wahaChatKind('123456789012345@lid'), 'lid')
  assert.equal(wahaChatKind('120363012345678901@g.us'), 'group')
  assert.equal(wahaChatKind('5511999998888-1600000000@g.us'), 'group')
  assert.equal(wahaChatKind('status@broadcast'), 'status')
  assert.equal(wahaChatKind('12345@broadcast'), 'broadcast')
  assert.equal(wahaChatKind('120363012345678901@newsletter'), 'newsletter')
  assert.equal(wahaChatKind('abc@c.us'), 'unknown')
  assert.equal(wahaChatKind('algo@outro.servidor'), 'unknown')
  assert.equal(wahaChatKind(null), 'unknown')
})

test('telefone só sai de endereço de telefone', () => {
  assert.equal(phoneFromWahaChatId('5511999998888@c.us'), '5511999998888')
  assert.equal(phoneFromWahaChatId('5511999998888:7@s.whatsapp.net'), '5511999998888')
  assert.equal(phoneFromWahaChatId('123456789012345@lid'), null)
  assert.equal(phoneFromWahaChatId('120363012345678901@g.us'), null)
  assert.equal(phoneFromWahaChatId(undefined), null)
})

test('id da mensagem: separa sentido, chat e id curto', () => {
  assert.deepEqual(parseWahaMessageId('false_5511999998888@c.us_3EB0A1B2C3D4E5F6A7B8'), {
    fromMe: false,
    chatId: '5511999998888@c.us',
    shortId: '3EB0A1B2C3D4E5F6A7B8',
  })
  assert.deepEqual(parseWahaMessageId('true_123456789012345@lid_AAAAAAAAAAAAAAAAAAAA'), {
    fromMe: true,
    chatId: '123456789012345@lid',
    shortId: 'AAAAAAAAAAAAAAAAAAAA',
  })
  // Grupo: 4º pedaço é quem escreveu.
  assert.equal(parseWahaMessageId('false_120363012345678901@g.us_ABCDEF123456_5511999998888@c.us')?.shortId, 'ABCDEF123456')
  assert.equal(parseWahaMessageId('ABCDEF123456'), null)
  assert.equal(parseWahaMessageId('talvez_5511999998888@c.us_ABCDEF123456'), null)
  assert.equal(parseWahaMessageId('false_semarroba_ABCDEF123456'), null)
  assert.equal(parseWahaMessageId("false_5511999998888@c.us_x' or 1=1"), null)
  assert.equal(parseWahaMessageId(null), null)
})

test('id curto', () => {
  assert.equal(isWahaShortId('3EB0A1B2C3D4E5F6A7B8'), true)
  assert.equal(isWahaShortId('abc'), false)
  assert.equal(isWahaShortId('com espaço 123'), false)
  assert.equal(isWahaShortId(123456), false)
})

// ─── Mensagens ────────────────────────────────────────────────────────────────

const textoRecebido = {
  id: 'false_123456789012345@lid_3EB0A1B2C3D4E5F6A7B8',
  timestamp: 1765200000,
  from: '123456789012345@lid',
  fromMe: false,
  source: 'app',
  to: '5511888887777@c.us',
  body: '  Olá, quero um orçamento  ',
  hasMedia: false,
  media: null,
  ack: 2,
  ackName: 'DEVICE',
  vCards: [],
  _data: { Info: { PushName: 'Maria Souza', IsFromMe: false, IsGroup: false }, Message: { conversation: 'Olá, quero um orçamento' } },
}

test('mensagem de texto recebida (GOWS)', () => {
  const message = extractWahaMessage(textoRecebido)
  assert.deepEqual(message, {
    shortId: '3EB0A1B2C3D4E5F6A7B8',
    chatId: '123456789012345@lid',
    fromMe: false,
    source: null,
    timestampMs: 1765200000000,
    kind: 'text',
    text: 'Olá, quero um orçamento',
    media: null,
    pushName: 'Maria Souza',
    phoneHint: null,
    lidHint: null,
    ack: 2,
  })
})

test('LID do contato em chat por telefone (SenderAlt / RecipientAlt)', () => {
  const recebida = extractWahaMessage({
    ...textoRecebido,
    id: 'false_5511999998888@c.us_CCCCCCCCCCCCCCCCCCCC',
    _data: { Info: { PushName: 'Maria', SenderAlt: '123456789012345:7@lid', RecipientAlt: '' } },
  })
  assert.equal(recebida.lidHint, '123456789012345@lid', 'sem o sufixo do aparelho')
  assert.equal(recebida.phoneHint, null, 'LID não é telefone')

  const enviada = extractWahaMessage({
    ...textoRecebido,
    id: 'true_5511999998888@c.us_DDDDDDDDDDDDDDDDDDDD',
    fromMe: true,
    _data: { Info: { SenderAlt: '999999999999@lid', RecipientAlt: '123456789012345@lid' } },
  })
  assert.equal(enviada.lidHint, '123456789012345@lid', 'na enviada vale o destinatário, não a própria conta')

  const semDica = extractWahaMessage({ ...textoRecebido, id: 'false_5511999998888@c.us_EEEEEEEEEEEEEEEEEEEE', _data: { Info: {} } })
  assert.equal(semDica.lidHint, null)
})

test('telefone do contato em chat por LID (SenderAlt / RecipientAlt)', () => {
  const recebida = extractWahaMessage({
    ...textoRecebido,
    _data: { Info: { PushName: 'Maria', SenderAlt: '5511999998888:3@s.whatsapp.net', RecipientAlt: '' } },
  })
  assert.equal(recebida.phoneHint, '5511999998888')

  const enviada = extractWahaMessage({
    ...textoRecebido,
    id: 'true_123456789012345@lid_AAAAAAAAAAAAAAAAAAAA',
    fromMe: true,
    _data: { Info: { SenderAlt: '5511888887777@s.whatsapp.net', RecipientAlt: '5511999998888@s.whatsapp.net' } },
  })
  assert.equal(enviada.phoneHint, '5511999998888', 'na enviada vale o destinatário, não o próprio número')

  const semDica = extractWahaMessage({ ...textoRecebido, _data: { Info: { SenderAlt: '', RecipientAlt: '' } } })
  assert.equal(semDica.phoneHint, null)
  const dicaLid = extractWahaMessage({ ...textoRecebido, _data: { Info: { SenderAlt: '999@lid' } } })
  assert.equal(dicaLid.phoneHint, null, 'outro LID não é telefone')
})

test('mensagem enviada pelo celular e pela API', () => {
  const pelocelular = extractWahaMessage({ ...textoRecebido, id: 'true_5511999998888@c.us_AAAAAAAAAAAAAAAAAAAA', fromMe: true, source: 'app' })
  assert.equal(pelocelular.fromMe, true)
  assert.equal(pelocelular.source, 'app')
  assert.equal(pelocelular.pushName, null, 'o nome da própria conta não vira nome do contato')

  const pelaApi = extractWahaMessage({ ...textoRecebido, id: 'true_5511999998888@c.us_BBBBBBBBBBBBBBBBBBBB', fromMe: true, source: 'api' })
  assert.equal(pelaApi.source, 'api')
})

test('o sentido vem do campo fromMe; sem ele, do id', () => {
  const semCampo = { ...textoRecebido, id: 'true_5511999998888@c.us_AAAAAAAAAAAAAAAAAAAA' }
  delete semCampo.fromMe
  assert.equal(extractWahaMessage(semCampo).fromMe, true)
})

test('imagem com legenda', () => {
  const message = extractWahaMessage({
    ...textoRecebido,
    id: 'false_5511999998888@c.us_IMG0000000000000001',
    body: 'Foto do produto',
    hasMedia: true,
    media: { url: 'http://127.0.0.1:3010/api/files/pf_x/IMG0000000000000001.jpeg', mimetype: 'image/jpeg', filename: null, error: null },
  })
  assert.equal(message.kind, 'image')
  assert.equal(message.text, 'Foto do produto')
  assert.deepEqual(message.media, {
    url: 'http://127.0.0.1:3010/api/files/pf_x/IMG0000000000000001.jpeg',
    mimetype: 'image/jpeg',
    filename: null,
    failed: false,
  })
})

test('áudio, vídeo e documento pelo tipo do arquivo', () => {
  const base = { ...textoRecebido, body: '', hasMedia: true }
  const kindOf = (mimetype, filename = null) =>
    extractWahaMessage({ ...base, media: { url: 'http://w/api/files/a', mimetype, filename } }).kind
  assert.equal(kindOf('audio/ogg; codecs=opus'), 'audio')
  assert.equal(kindOf('video/mp4'), 'video')
  assert.equal(kindOf('application/pdf', 'Proposta.pdf'), 'document')
  assert.equal(kindOf('image/webp'), 'image')
  assert.equal(kindOf('application/zip'), 'document')
})

test('mídia que o WAHA não baixou: tipo vem do conteúdo bruto', () => {
  const message = extractWahaMessage({
    ...textoRecebido,
    body: null,
    hasMedia: true,
    media: null,
    _data: { Info: { PushName: 'Maria' }, Message: { audioMessage: { seconds: 4, ptt: true } } },
  })
  assert.equal(message.kind, 'audio')
  assert.equal(message.text, null)
  assert.deepEqual(message.media, { url: null, mimetype: null, filename: null, failed: false })

  const comErro = extractWahaMessage({
    ...textoRecebido,
    body: null,
    hasMedia: true,
    media: { url: null, mimetype: 'video/mp4', error: { message: 'download failed' } },
  })
  assert.equal(comErro.kind, 'video')
  assert.equal(comErro.media.failed, true)
})

test('localização e contato viram texto legível', () => {
  const local = extractWahaMessage({ ...textoRecebido, body: '', location: { latitude: -23.55, longitude: -46.63, description: 'Escritório' } })
  assert.equal(local.kind, 'text')
  assert.match(local.text, /Localização: Escritório/)
  assert.match(local.text, /maps\.google\.com\/\?q=-23\.55,-46\.63/)

  const invalida = extractWahaMessage({ ...textoRecebido, body: '', location: { latitude: 'x', longitude: 500 } })
  assert.equal(invalida, null)

  const contato = extractWahaMessage({
    ...textoRecebido,
    body: '',
    vCards: ['BEGIN:VCARD\nVERSION:3.0\nFN:João da Silva\nTEL;type=CELL:+55 11 99999-8888\nEND:VCARD'],
  })
  // Desde 16/12 o telefone do cartão vem junto (antes só o nome; achado da simulação).
  assert.equal(contato.text, '👤 Contato: João da Silva: +55 11 99999-8888')
})

test('sem texto e sem mídia não vira mensagem', () => {
  assert.equal(extractWahaMessage({ ...textoRecebido, body: '' }), null)
  assert.equal(extractWahaMessage({ ...textoRecebido, body: '   ' }), null)
  assert.equal(extractWahaMessage({ ...textoRecebido, id: 'invalido' }), null)
  assert.equal(extractWahaMessage(null), null)
  assert.equal(extractWahaMessage('texto'), null)
  assert.equal(extractWahaMessage([]), null)
})

test('hora: segundos, milissegundos e ausente', () => {
  assert.equal(extractWahaMessage({ ...textoRecebido, timestamp: 1765200000 }).timestampMs, 1765200000000)
  assert.equal(extractWahaMessage({ ...textoRecebido, timestamp: 1765200000123 }).timestampMs, 1765200000123)
  assert.equal(extractWahaMessage({ ...textoRecebido, timestamp: '1765200000' }).timestampMs, 1765200000000)
  assert.equal(extractWahaMessage({ ...textoRecebido, timestamp: undefined }).timestampMs, null)
  assert.equal(extractWahaMessage({ ...textoRecebido, timestamp: -5 }).timestampMs, null)
})

test('texto muito longo é cortado', () => {
  const message = extractWahaMessage({ ...textoRecebido, body: 'a'.repeat(70_000) })
  assert.equal(message.text.length, 65_000)
})

test('referência de mídia: ida e volta, sem aceitar outra coisa', () => {
  const ref = buildWahaMediaReference('3EB0A1B2C3D4E5F6A7B8')
  assert.equal(ref, 'waha-media://3EB0A1B2C3D4E5F6A7B8')
  assert.equal(parseWahaMediaReference(ref), '3EB0A1B2C3D4E5F6A7B8')
  assert.equal(parseWahaMediaReference('https://exemplo.com/a.jpg'), null)
  assert.equal(parseWahaMediaReference('waha-media://../../etc'), null)
  assert.equal(parseWahaMediaReference('waha-media://'), null)
  assert.equal(parseWahaMediaReference(null), null)
})

// ─── Entrega e leitura ────────────────────────────────────────────────────────

test('ack vira estado da mensagem', () => {
  assert.equal(ackToStatus(-1), 'failed')
  assert.equal(ackToStatus(0), null, 'pendente não muda nada')
  assert.equal(ackToStatus(1), 'sent')
  assert.equal(ackToStatus(2), 'delivered')
  assert.equal(ackToStatus(3), 'read')
  assert.equal(ackToStatus(4), 'read')
  assert.equal(ackToStatus('3'), null)
  assert.equal(ackToStatus(undefined), null)
})

test('o estado só avança', () => {
  assert.deepEqual(statusesReplaceableBy('delivered'), ['sent'])
  assert.deepEqual(statusesReplaceableBy('read'), ['sent', 'delivered'])
  assert.deepEqual(statusesReplaceableBy('failed'), ['sent'])
  assert.deepEqual(statusesReplaceableBy('sent'), [])
  assert.equal(statusesReplaceableBy('delivered').includes('read'), false, 'lida não volta para entregue')
})

// ─── Sessão ───────────────────────────────────────────────────────────────────

test('estados da sessão', () => {
  for (const status of ['STOPPED', 'STARTING', 'SCAN_QR_CODE', 'PASSKEY_REQUIRED', 'PASSKEY_CONFIRMATION_REQUIRED', 'WORKING', 'FAILED']) {
    assert.equal(parseSessionStatus(status), status)
  }
  assert.equal(parseSessionStatus('working'), null)
  assert.equal(parseSessionStatus('OUTRO'), null)
  assert.equal(parseSessionStatus(null), null)
})

test('motivo da queda e explicação em português', () => {
  assert.equal(sessionFailureReason({ reason: { event: 'LoggedOut' } }), 'LoggedOut')
  assert.equal(sessionFailureReason({ reason: {} }), null)
  assert.equal(sessionFailureReason(null), null)
  assert.match(describeSessionFailure('LoggedOut'), /desconectado no celular/)
  assert.match(describeSessionFailure('TemporaryBan'), /restringiu este número/)
  assert.match(describeSessionFailure(null), /Conecte de novo/)
  assert.match(describeSessionFailure('QualquerOutro'), /Conecte de novo/)
})

test('conta conectada', () => {
  assert.deepEqual(parseWahaMe({ id: '5511888887777@c.us', pushName: 'Loja Exemplo', lid: '144444444444444@lid' }), {
    phone: '5511888887777',
    name: 'Loja Exemplo',
    lid: '144444444444444@lid',
  })
  assert.deepEqual(parseWahaMe({ id: '5511888887777:5@s.whatsapp.net' }), { phone: '5511888887777', name: null, lid: null })
  assert.deepEqual(parseWahaMe(null), { phone: null, name: null, lid: null })
  assert.deepEqual(parseWahaMe({ id: '123@lid' }), { phone: null, name: null, lid: null })
})

test('envelope do aviso', () => {
  const event = parseWahaEvent({ id: 'evt_1', event: 'message.any', session: 'pf_abc', payload: { id: 'x' }, me: { id: '5511888887777@c.us' } })
  assert.equal(event.event, 'message.any')
  assert.equal(event.session, 'pf_abc')
  assert.deepEqual(event.payload, { id: 'x' })
  assert.equal(parseWahaEvent({ event: 'message', session: 'pf_abc' }), null, 'sem payload')
  assert.equal(parseWahaEvent({ event: 'message', payload: {} }), null, 'sem sessão')
  assert.equal(parseWahaEvent({ session: 's', payload: {} }), null, 'sem evento')
  assert.equal(parseWahaEvent({ event: 'message', session: 's', payload: [] }), null)
  assert.equal(parseWahaEvent(null), null)
})

// ─── Configuração e nome de sessão ────────────────────────────────────────────

test('nome da sessão: ida e volta', () => {
  const id = '0f8fad5b-d9cb-469f-a165-70867728950e'
  const session = wahaSessionName(id)
  assert.equal(session, 'pf_0f8fad5bd9cb469fa16570867728950e')
  assert.match(session, /^[a-zA-Z0-9_-]{1,54}$/, 'formato aceito pelo WAHA')
  assert.equal(connectionIdFromSession(session), id)
  assert.equal(wahaSessionName(id.toUpperCase()), session)
  assert.throws(() => wahaSessionName('não é id'))
})

test('sessão de outro sistema não é nossa', () => {
  assert.equal(connectionIdFromSession('default'), null)
  assert.equal(connectionIdFromSession('pf_ensaio'), null)
  assert.equal(connectionIdFromSession('pf_0f8fad5bd9cb469fa16570867728950e_extra'), null)
  assert.equal(connectionIdFromSession('PF_0f8fad5bd9cb469fa16570867728950e'), null)
  assert.equal(connectionIdFromSession(null), null)
  assert.equal(connectionIdFromSession(42), null)
})

test('configuração: precisa das três variáveis e de um endereço válido', () => {
  const saved = { url: process.env.WAHA_API_URL, key: process.env.WAHA_API_KEY, hmac: process.env.WAHA_WEBHOOK_HMAC_KEY }
  try {
    delete process.env.WAHA_API_URL
    delete process.env.WAHA_API_KEY
    delete process.env.WAHA_WEBHOOK_HMAC_KEY
    assert.equal(getWahaConfig(), null)

    process.env.WAHA_API_URL = 'http://127.0.0.1:3010/'
    process.env.WAHA_API_KEY = 'chave'
    assert.equal(getWahaConfig(), null, 'sem o segredo dos avisos')

    process.env.WAHA_WEBHOOK_HMAC_KEY = 'segredo'
    assert.deepEqual(getWahaConfig(), { baseUrl: 'http://127.0.0.1:3010', apiKey: 'chave', webhookKey: 'segredo' })

    process.env.WAHA_API_URL = 'ftp://servidor'
    assert.equal(getWahaConfig(), null)
    process.env.WAHA_API_URL = 'isto não é endereço'
    assert.equal(getWahaConfig(), null)
  } finally {
    for (const [name, value] of [['WAHA_API_URL', saved.url], ['WAHA_API_KEY', saved.key], ['WAHA_WEBHOOK_HMAC_KEY', saved.hmac]]) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  }
})
