import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { test } from 'node:test'
import { verifyWebhook, YotsapWebhookError } from 'yotsap-node'

const secret = 'test_secret'
const event = { id: 'evt_1', event: 'message', instanceId: 'i', createdAt: '2026-12-22T10:00:00.000Z', payload: { body: 'Bonjour é 👍' } }
const body = JSON.stringify(event)
const now = () => Math.floor(Date.now() / 1000)
const sign = (t = now(), raw = body, key = secret) => `t=${t},v1=${createHmac('sha256', key).update(`${t}.${raw}`).digest('hex')}`

test('an authentic webhook is returned, as text or bytes', () => {
  assert.deepEqual(verifyWebhook({ body, signature: sign(), secret }), event)
  assert.deepEqual(verifyWebhook({ body: Buffer.from(body), signature: sign(), secret }), event)
  assert.deepEqual(verifyWebhook({ body: new TextEncoder().encode(body), signature: sign(), secret }), event)
})

test('anything else is refused', () => {
  const signature = sign()
  for (const [params, reason] of [
    [{ body: `${body} `, signature }, /wrong/],
    [{ body, signature: sign(now(), body, 'other') }, /wrong/],
    [{ body, signature: sign(now() - 400) }, /too old/],
    [{ body, signature: sign(now() + 400) }, /too old/],
    [{ body, signature, toleranceSeconds: Number.NaN }, /too old/],
    [{ body, signature: undefined }, /missing/],
    [{ body, signature: [signature, signature] }, /missing/],
    [{ body, signature: `${signature}00` }, /malformed/],
  ] as const) {
    assert.throws(
      () => verifyWebhook({ secret, ...params, signature: params.signature as string }),
      (e) => e instanceof YotsapWebhookError && reason.test(e.message),
    )
  }
})

test('mistakes in the code are explained', () => {
  assert.throws(() => verifyWebhook({ body, signature: sign(), secret: '' }), /secret is missing/)
  assert.throws(() => verifyWebhook({ body: event as unknown as string, signature: sign(), secret }), /raw request body/)
})
