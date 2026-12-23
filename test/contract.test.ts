import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { type ApiErrorCode, Yotsap } from 'yotsap-node'
import contract from './contract.json' with { type: 'json' }
import { json, KEY, simulate } from './helpers.ts'

const phone = '212600000000'
const chatId = `${phone}@c.us`
const replyTo = `true_${chatId}_3EB0B2`
const bytes = new Uint8Array([1, 2, 3])

/** Every method, called with every parameter it accepts. */
const calls: Record<keyof typeof contract.operations, (y: Yotsap) => Promise<unknown>> = {
  status: (y) => y.status(),
  messages: (y) => y.messages({ phone }),
  chats: (y) => y.chats(),
  groups: (y) => y.groups(),
  exists: (y) => y.exists({ phone }),
  sendText: (y) => y.sendText({ phone, text: 'Hello', replyTo }),
  sendPoll: (y) => y.sendPoll({ phone, text: 'Tomorrow?', options: ['Yes', 'No'], replyTo }),
  sendImage: (y) => y.sendImage({ phone, mimetype: 'image/png', filename: 'a.png', data: bytes, text: 'Photo', replyTo }),
  sendVideo: (y) => y.sendVideo({ phone, mimetype: 'video/mp4', filename: 'a.mp4', data: bytes, text: 'Video', replyTo }),
  sendVoice: (y) => y.sendVoice({ phone, mimetype: 'audio/ogg', filename: 'a.ogg', data: bytes, text: 'Voice', replyTo }),
  sendFile: (y) => y.sendFile({ phone, mimetype: 'application/pdf', filename: 'a.pdf', data: bytes, text: 'File', replyTo }),
  sendLocation: (y) => y.sendLocation({ phone, latitude: 33.5, longitude: -7.5, text: 'Casablanca', replyTo }),
  reaction: (y) => y.reaction({ phone, id: replyTo, text: '👍' }),
  seen: (y) => y.seen({ phone }),
  typing: (y) => y.typing({ phone, active: true, duration: 10 }),
  sendOtp: (y) => y.sendOtp({ phoneNumber: `+${phone}`, locale: 'fr', appName: 'Example', userIp: '203.0.113.7' }),
  verifyOtp: (y) => y.verifyOtp({ id: '00000000-0000-4000-8000-0000000000c0', code: '123456' }),
}

for (const [name, operation] of Object.entries(contract.operations)) {
  test(`${name} matches the API`, async (t) => {
    const { client, calls: received } = await simulate(t, [json(200, { ok: true })])
    assert.deepEqual(await calls[name as keyof typeof calls](client), { ok: true })
    assert.equal(received.length, 1)
    const [call] = received
    assert.equal(call?.method, operation.method)
    assert.equal(call?.path, operation.path)
    assert.equal(call?.headers['x-api-key'], KEY)
    assert.match(call?.headers['user-agent'] ?? '', /^yotsap-node\/\d/)
    const sent = Object.keys((call?.method === 'GET' ? call.query : call?.body) as object).sort()
    // phone or chatId: one of the two.
    assert.deepEqual(
      sent,
      operation.params.filter((p) => p !== 'chatId'),
    )
  })
}

test('no public method is missing from the API, and the reverse', () => {
  const methods = Object.getOwnPropertyNames(Yotsap.prototype).filter((n) => n !== 'constructor')
  assert.deepEqual(methods.sort(), Object.keys(contract.operations).sort())
})

test('error codes are those of the API', () => {
  const codes: Record<ApiErrorCode, true> = {
    invalid_request: true,
    invalid_key: true,
    scope_denied: true,
    policy_denied: true,
    contact_required: true,
    not_found: true,
    instance_unavailable: true,
    not_connected: true,
    otp_disabled: true,
    payload_too_large: true,
    wrong_code: true,
    expired: true,
    too_many_attempts: true,
    already_used: true,
    no_whatsapp: true,
    sending_limit: true,
    reaction_limit: true,
    presence_limit: true,
    otp_limit: true,
    whatsapp_limited: true,
    gateway_error: true,
  }
  assert.deepEqual(Object.keys(codes).sort(), Object.keys(contract.errors).sort())
})

test('the version sent to the API is that of the package', async (t) => {
  const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  const { client, calls: received } = await simulate(t, [json(200, { connected: true })])
  await client.status()
  assert.equal(received[0]?.headers['user-agent'], `yotsap-node/${version}`)
})
