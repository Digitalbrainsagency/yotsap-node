import { createHmac, timingSafeEqual } from 'node:crypto'
import { YotsapWebhookError } from './errors.js'
import type { VerifyWebhookParams, WebhookEvent } from './types.js'

/** Checks the signature and the age of a webhook, then returns its content. Throws YotsapWebhookError if it is not authentic. */
export function verifyWebhook({ body, signature, secret, toleranceSeconds = 300 }: VerifyWebhookParams): WebhookEvent {
  if (typeof secret !== 'string' || !secret) throw new TypeError('Yotsap: the webhook secret is missing')
  if (typeof body !== 'string' && !(body instanceof Uint8Array)) {
    throw new TypeError('Yotsap: pass the raw request body (string or bytes), not the parsed JSON')
  }
  const [, timestamp, received] = /^t=([0-9]{9,12}),v1=([0-9a-f]{64})$/.exec(typeof signature === 'string' ? signature : '') ?? []
  if (!timestamp || !received) throw new YotsapWebhookError('Yotsap: webhook signature missing or malformed')
  // Written so that an invalid tolerance (NaN) refuses the webhook.
  if (!(Math.abs(Date.now() / 1000 - Number(timestamp)) <= toleranceSeconds)) throw new YotsapWebhookError('Yotsap: webhook too old')
  const expected = createHmac('sha256', secret).update(`${timestamp}.`).update(body).digest()
  if (!timingSafeEqual(Buffer.from(received, 'hex'), expected)) throw new YotsapWebhookError('Yotsap: wrong webhook signature')
  return JSON.parse(typeof body === 'string' ? body : new TextDecoder().decode(body)) as WebhookEvent
}
