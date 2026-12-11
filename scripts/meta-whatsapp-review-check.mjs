#!/usr/bin/env node

const GRAPH_VERSION = process.env.META_GRAPH_VERSION || 'v25.0'
const GRAPH_BASE_URL = `https://graph.facebook.com/${GRAPH_VERSION}`

function getArg(name) {
  const index = process.argv.indexOf(`--${name}`)
  if (index === -1) return undefined
  return process.argv[index + 1]
}

function getRequiredValue(name, envName = name.toUpperCase()) {
  const cliValue = getArg(name)
  const envValue = process.env[envName]
  const value = cliValue || envValue

  if (!value) {
    throw new Error(`Missing required value: --${name} or ${envName}`)
  }

  return value
}

function getOptionalValue(name, envName = name.toUpperCase()) {
  return getArg(name) || process.env[envName]
}

async function graphRequest({ path, method = 'GET', token, body }) {
  const url = new URL(`${GRAPH_BASE_URL}${path}`)
  const response = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  })

  const text = await response.text()
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch {
    parsed = text
  }

  return {
    ok: response.ok,
    status: response.status,
    data: parsed,
  }
}

async function runMessagingCheck() {
  const token = getRequiredValue('token', 'META_TEST_TOKEN')
  const phoneNumberId = getRequiredValue('phone-number-id', 'META_TEST_PHONE_NUMBER_ID')
  const recipient = getRequiredValue('to', 'META_TEST_RECIPIENT')
  const messageText = getOptionalValue('message', 'META_TEST_MESSAGE') || 'Teste PipeFlow'

  const result = await graphRequest({
    path: `/${phoneNumberId}/messages`,
    method: 'POST',
    token,
    body: {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: recipient,
      type: 'text',
      text: { body: messageText },
    },
  })

  console.log(JSON.stringify({ check: 'messaging', ...result }, null, 2))
}

async function runTemplateMessagingCheck() {
  const token = getRequiredValue('token', 'META_TEST_TOKEN')
  const phoneNumberId = getRequiredValue('phone-number-id', 'META_TEST_PHONE_NUMBER_ID')
  const recipient = getRequiredValue('to', 'META_TEST_RECIPIENT')
  const templateName = getOptionalValue('template-name', 'META_TEST_TEMPLATE_NAME') || 'hello_world'
  const languageCode = getOptionalValue('language-code', 'META_TEST_LANGUAGE_CODE') || 'en_US'

  const result = await graphRequest({
    path: `/${phoneNumberId}/messages`,
    method: 'POST',
    token,
    body: {
      messaging_product: 'whatsapp',
      to: recipient,
      type: 'template',
      template: {
        name: templateName,
        language: { code: languageCode },
      },
    },
  })

  console.log(JSON.stringify({ check: 'template_messaging', ...result }, null, 2))
}

async function runManagementCheck() {
  const token = getRequiredValue('token', 'META_TEST_TOKEN')
  const wabaId = getRequiredValue('waba-id', 'META_TEST_WABA_ID')

  const [templates, subscribedApps] = await Promise.all([
    graphRequest({
      path: `/${wabaId}/message_templates?limit=5&fields=id,name,status,language,category`,
      token,
    }),
    graphRequest({
      path: `/${wabaId}/subscribed_apps`,
      token,
    }),
  ])

  console.log(
    JSON.stringify(
      {
        check: 'management',
        subscribedApps,
        templates,
      },
      null,
      2
    )
  )
}

async function runPhoneNumberCheck() {
  const token = getRequiredValue('token', 'META_TEST_TOKEN')
  const phoneNumberId = getRequiredValue('phone-number-id', 'META_TEST_PHONE_NUMBER_ID')

  const result = await graphRequest({
    path: `/${phoneNumberId}?fields=id,display_phone_number,verified_name,quality_rating`,
    token,
  })

  console.log(JSON.stringify({ check: 'phone_number', ...result }, null, 2))
}

async function main() {
  const check = getRequiredValue('check', 'META_TEST_CHECK')

  switch (check) {
    case 'messaging':
      await runMessagingCheck()
      break
    case 'template_messaging':
      await runTemplateMessagingCheck()
      break
    case 'management':
      await runManagementCheck()
      break
    case 'phone_number':
      await runPhoneNumberCheck()
      break
    default:
      throw new Error(
        `Unsupported check "${check}". Use one of: messaging, template_messaging, management, phone_number`
      )
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
