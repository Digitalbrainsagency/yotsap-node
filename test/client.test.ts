import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { test } from 'node:test'
import { inspect } from 'node:util'
import { Yotsap, YotsapError, YotsapUncertainError } from 'yotsap-node'
import { html, json, KEY, refusal, simulate } from './helpers.ts'

const text = { phone: '212600000000', text: 'Hello' }
const caught = async (promise: Promise<unknown>): Promise<YotsapError> => {
  const error = await promise.then(
    () => assert.fail('an error was expected'),
    (e: unknown) => e,
  )
  assert.ok(error instanceof YotsapError)
  for (const shown of [inspect(error, { depth: 10, showHidden: true }), JSON.stringify(error), String(error.stack)]) assert.ok(!shown.includes(KEY))
  return error
}

for (const [label, answer, code] of [
  ['502 of the API', refusal(502, 'gateway_error'), 'gateway_error'],
  ['502 in HTML', html(502), 'invalid_response'],
  ['503', html(503), 'invalid_response'],
  ['504', html(504), 'invalid_response'],
  ['408', html(408), 'invalid_response'],
  ['redirect', html(302), 'invalid_response'],
  ['dropped connection', (res: { destroy(): void }) => res.destroy(), 'network_error'],
  ['unreadable 200', html(200), 'invalid_response'],
] as const) {
  test(`a send is never repeated: ${label}`, async (t) => {
    const { client, calls } = await simulate(t, [answer])
    const error = await caught(client.sendText(text))
    assert.ok(error instanceof YotsapUncertainError)
    assert.equal(error.name, 'YotsapUncertainError')
    assert.equal(error.code, code)
    assert.equal(calls.length, 1)
  })
}

test('a send is never repeated: timeout, before or during the answer', async (t) => {
  for (const answer of [() => {}, (res: import('node:http').ServerResponse) => void res.writeHead(200).write('{')]) {
    const { client, calls } = await simulate(t, [answer], { timeoutMs: 150 })
    const error = await caught(client.sendOtp({ phoneNumber: '+212600000000' }))
    assert.ok(error instanceof YotsapUncertainError)
    assert.equal(error.code, 'timeout')
    assert.equal(calls.length, 1)
  }
})

test('a refused send is certain, and not repeated', async (t) => {
  for (const answer of [refusal(429, 'sending_limit'), html(429, { 'X-RateLimit-Reset': '0' }), refusal(403, 'policy_denied')]) {
    const { client, calls } = await simulate(t, [answer])
    assert.ok(!((await caught(client.sendText(text))) instanceof YotsapUncertainError))
    assert.equal(calls.length, 1)
  }
})

test('a read is repeated twice at most', async (t) => {
  const { client, calls } = await simulate(t, [refusal(502, 'gateway_error')])
  const error = await caught(client.status())
  assert.ok(!(error instanceof YotsapUncertainError))
  assert.equal(calls.length, 3)
})

test('a read succeeds after a dropped connection', async (t) => {
  const { client, calls } = await simulate(t, [(res) => void res.destroy(), json(200, { connected: true })])
  assert.deepEqual(await client.status(), { connected: true })
  assert.equal(calls.length, 2)
})

test('general rate limit (HTML): a read waits if it is short, otherwise gives the delay', async (t) => {
  const short = await simulate(t, [html(429, { 'X-RateLimit-Reset': '1' }), json(200, [])])
  const start = Date.now()
  assert.deepEqual(await short.client.chats(), [])
  assert.ok(Date.now() - start >= 990)
  const long = await simulate(t, [html(429, { 'X-RateLimit-Reset': '45' })])
  const error = await caught(long.client.chats())
  assert.equal(error.code, 'rate_limited')
  assert.equal(error.retryAfter, 45)
  assert.equal(long.calls.length, 1)
})

test('errors carry the details of the API', async (t) => {
  const { client } = await simulate(t, [
    refusal(422, 'wrong_code', { attemptsLeft: 4 }),
    refusal(429, 'otp_limit', { retryAfter: 120 }),
    refusal(418, 'new_code'),
  ])
  const wrong = await caught(client.verifyOtp({ id: 'x', code: '000000' }))
  assert.deepEqual([wrong.code, wrong.status, wrong.attemptsLeft, wrong.requestId], ['wrong_code', 422, 4, 'req_1'])
  const limit = await caught(client.sendOtp({ phoneNumber: '+212600000000' }))
  assert.deepEqual([limit.code, limit.retryAfter], ['otp_limit', 120])
  assert.equal((await caught(client.sendText(text))).code, 'new_code')
})

test('odd answers give a clean error', async (t) => {
  for (const answer of [json(400, null), json(400, 'text'), json(400, { data: null }), html(404)]) {
    const { client } = await simulate(t, [answer])
    assert.equal((await caught(client.sendText(text))).code, 'invalid_response')
  }
})

test('a redirect is not followed: the key stays with the API', async (t) => {
  let reached = false
  const other = createServer((_, res) => {
    reached = true
    res.end('{}')
  })
  await new Promise<void>((resolve) => other.listen(0, '127.0.0.1', resolve))
  t.after(() => other.close())
  const { port } = other.address() as import('node:net').AddressInfo
  const { client } = await simulate(t, [html(307, { Location: `http://127.0.0.1:${port}/` })])
  await caught(client.sendText(text))
  assert.equal(reached, false)
})

test('the key never shows', async () => {
  const client = new Yotsap({ apiKey: KEY })
  assert.ok(!inspect(client, { showHidden: true, depth: 10 }).includes(KEY))
  assert.ok(!JSON.stringify(client).includes(KEY))
  // A custom fetch that quotes the request in its error.
  const leaky = new Yotsap({ apiKey: KEY, fetch: (_, init) => Promise.reject(new Error(JSON.stringify(init))) })
  await caught(leaky.sendText(text))
  for (const apiKey of ['', `${KEY}\n`, `${KEY} é`, undefined as unknown as string]) {
    assert.throws(
      () => new Yotsap({ apiKey }),
      (e: Error) => e instanceof TypeError && !inspect(e).includes(KEY),
    )
  }
})

test('a server that repeats the key does not make it appear in the error', async (t) => {
  const { client } = await simulate(t, [
    json(400, { data: { error: KEY } }, { 'x-request-id': KEY }),
    json(400, { data: { error: `Bad key ${KEY}` } }, { 'x-request-id': `id-${KEY}` }),
    json(400, { message: KEY, data: { error: 'invalid_request' } }),
  ])
  for (const code of ['invalid_response', 'invalid_response', 'invalid_request']) assert.equal((await caught(client.sendText(text))).code, code)
})

test('baseUrl: https only, except on this machine', () => {
  for (const baseUrl of ['http://api.yotsap.com', 'https://a:b@api.yotsap.com', 'ftp://localhost', 'nothing', 'http://localhost.example.com'])
    assert.throws(() => new Yotsap({ apiKey: KEY, baseUrl }), TypeError)
  for (const baseUrl of ['https://api.yotsap.com/', 'http://localhost:3000', 'http://[::1]:3000']) assert.ok(new Yotsap({ apiKey: KEY, baseUrl }))
})

test('refused in a browser', (t) => {
  Object.assign(globalThis, { document: {} })
  t.after(() => Reflect.deleteProperty(globalThis, 'document'))
  assert.throws(() => new Yotsap({ apiKey: KEY }), /browser/)
})

test('media: bytes are encoded, base64 is kept, 512 KB at most', async (t) => {
  const { client, calls } = await simulate(t, [json(200, { id: 'm1' })])
  const media = { phone: '212600000000', mimetype: 'image/png' } as const
  // A view on part of a larger buffer: only that part is sent.
  await client.sendImage({ ...media, data: new Uint8Array([0, 1, 2, 3, 4]).subarray(1, 4) })
  await client.sendImage({ ...media, data: 'AQID' })
  assert.deepEqual(
    calls.map((c) => (c.body as { data: string }).data),
    ['AQID', 'AQID'],
  )
  await client.sendImage({ ...media, data: new Uint8Array(512 * 1024) })
  await assert.rejects(client.sendImage({ ...media, data: new Uint8Array(512 * 1024 + 1) }), RangeError)
  assert.equal(calls.length, 3)
})

// Checked by tsc: a recipient is required, and only one.
export const types = (y: Yotsap) => [
  // @ts-expect-error no recipient
  () => y.sendText({ text: 'Hello' }),
  // @ts-expect-error two recipients
  () => y.sendText({ phone: '1', chatId: '1@c.us', text: 'Hello' }),
  // @ts-expect-error wrong type of file
  () => y.sendImage({ phone: '1', mimetype: 'image/gif', data: '' }),
  () => y.sendText({ chatId: '1@g.us', text: 'Hello' }),
]
