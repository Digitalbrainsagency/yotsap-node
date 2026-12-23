import { setTimeout as sleep } from 'node:timers/promises'
import { YotsapError, type YotsapErrorDetails, YotsapUncertainError } from './errors.js'
import type {
  Chat,
  Done,
  Exists,
  Message,
  OtpSent,
  OtpVerified,
  ReactionParams,
  SendFileParams,
  SendImageParams,
  SendLocationParams,
  SendOtpParams,
  SendPollParams,
  SendTextParams,
  SendVideoParams,
  SendVoiceParams,
  Sent,
  Status,
  Target,
  TypingParams,
  TypingResult,
  VerifyOtpParams,
  YotsapErrorCode,
  YotsapOptions,
} from './types.js'

export const VERSION = '0.1.0'
const MEDIA_MAX_BYTES = 512 * 1024
const READ_RETRIES = 2
/** A read waits at most this long for the rate limit to reset; beyond, the error is returned. */
const MAX_WAIT_S = 10

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]']

function parseBaseUrl(value: string): string {
  const url = URL.canParse(value) ? new URL(value) : null
  if (!url || url.username || url.password || url.search || url.hash) throw new TypeError('Yotsap: baseUrl is not valid')
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && LOCAL_HOSTS.includes(url.hostname))) {
    throw new TypeError('Yotsap: baseUrl must use https')
  }
  return url.href.replace(/\/+$/, '')
}

/** Bytes → base64. The API refuses larger files: checked here to avoid a useless upload. */
function encodeMedia<P extends { data: Uint8Array | string }>(params: P): Omit<P, 'data'> & { data: string } {
  const { data } = params
  const base64 = typeof data === 'string' ? data : Buffer.from(data.buffer, data.byteOffset, data.byteLength).toString('base64')
  if (Buffer.byteLength(base64, 'base64') > MEDIA_MAX_BYTES) throw new RangeError('Yotsap: the file exceeds 512 KB')
  return { ...params, data: base64 }
}

const seconds = (value: unknown): number | undefined => {
  const n = typeof value === 'string' && value.trim() ? Number(value) : value
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : undefined
}

export class Yotsap {
  // Private fields: never shown by console.log, JSON.stringify or an error report.
  readonly #apiKey: string
  readonly #baseUrl: string
  readonly #timeoutMs: number
  readonly #fetch: typeof globalThis.fetch

  constructor(options: YotsapOptions) {
    if ('document' in globalThis) {
      throw new Error('Yotsap: do not use this library in a browser, your API key would be public. Call it from your server.')
    }
    const { apiKey, baseUrl = 'https://api.yotsap.com', timeoutMs = 35_000, fetch = globalThis.fetch } = options
    // Checked here because fetch quotes an invalid header value, and so the key, in its own error.
    if (typeof apiKey !== 'string' || !/^[\x21-\x7e]+$/.test(apiKey)) {
      throw new TypeError('Yotsap: apiKey is missing or contains spaces or unexpected characters')
    }
    if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2_147_483_647) throw new TypeError('Yotsap: timeoutMs is not valid')
    this.#apiKey = apiKey
    this.#baseUrl = parseBaseUrl(baseUrl)
    this.#timeoutMs = timeoutMs
    this.#fetch = fetch
  }

  /** Is the number connected? */
  status(): Promise<Status> {
    return this.#read('status')
  }
  /** The 20 latest messages of a chat. */
  messages(params: Target): Promise<Message[]> {
    return this.#read('messages', { ...params })
  }
  chats(): Promise<Chat[]> {
    return this.#read('chats')
  }
  groups(): Promise<Chat[]> {
    return this.#read('groups')
  }
  /** Does this phone number have WhatsApp? */
  exists(params: { phone: string }): Promise<Exists> {
    return this.#read('exists', { ...params })
  }

  sendText(params: SendTextParams): Promise<Sent> {
    return this.#write('sendText', params)
  }
  sendPoll(params: SendPollParams): Promise<Sent> {
    return this.#write('sendPoll', params)
  }
  async sendImage(params: SendImageParams): Promise<Sent> {
    return this.#write('sendImage', encodeMedia(params))
  }
  async sendVideo(params: SendVideoParams): Promise<Sent> {
    return this.#write('sendVideo', encodeMedia(params))
  }
  async sendVoice(params: SendVoiceParams): Promise<Sent> {
    return this.#write('sendVoice', encodeMedia(params))
  }
  async sendFile(params: SendFileParams): Promise<Sent> {
    return this.#write('sendFile', encodeMedia(params))
  }
  sendLocation(params: SendLocationParams): Promise<Sent> {
    return this.#write('sendLocation', params)
  }

  reaction(params: ReactionParams): Promise<Done> {
    return this.#write('reaction', params)
  }
  /** Marks a chat as read. */
  seen(params: Target): Promise<Done> {
    return this.#write('seen', params)
  }
  /** Shows or hides "typing…". */
  typing(params: TypingParams): Promise<TypingResult> {
    return this.#write('typing', params)
  }

  /** Sends a 6-digit verification code. */
  sendOtp(params: SendOtpParams): Promise<OtpSent> {
    return this.#write('sendOtp', params)
  }
  /** Checks the code typed by the person. A wrong code throws YotsapError (wrong_code, expired…). */
  verifyOtp(params: VerifyOtpParams): Promise<OtpVerified> {
    return this.#write('verifyOtp', params)
  }

  async #read<T>(name: string, query: Record<string, string | undefined> = {}): Promise<T> {
    const search = new URLSearchParams(Object.entries(query).filter((entry): entry is [string, string] => entry[1] !== undefined))
    const path = search.size ? `${name}?${search}` : name
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.#call<T>('GET', path)
      } catch (error) {
        const wait = error instanceof YotsapError && attempt < READ_RETRIES ? retryDelay(error, attempt) : null
        if (wait === null) throw error
        await sleep(wait)
      }
    }
  }

  /** One single call, whatever happens: the API cannot recognise a repeated message. */
  #write<T>(name: string, params: object): Promise<T> {
    return this.#call<T>('POST', name, JSON.stringify(params))
  }

  async #call<T>(method: 'GET' | 'POST', path: string, body?: string): Promise<T> {
    const fail = (uncertain: boolean, reason: string, code: YotsapErrorCode, details?: YotsapErrorDetails) =>
      uncertain && method === 'POST'
        ? new YotsapUncertainError(`Yotsap: ${reason}. The outcome is unknown: check before trying again.`, code, details)
        : new YotsapError(`Yotsap: ${reason}`, code, details)

    let response: Response
    let text: string
    try {
      response = await this.#fetch(`${this.#baseUrl}/v1/${path}`, {
        method,
        headers: {
          'X-Api-Key': this.#apiKey,
          Accept: 'application/json',
          'User-Agent': `yotsap-node/${VERSION}`,
          ...(body !== undefined && { 'Content-Type': 'application/json' }),
        },
        ...(body !== undefined && { body }),
        // A redirect would carry the key to another address.
        redirect: 'manual',
        signal: AbortSignal.timeout(this.#timeoutMs),
      })
      text = await response.text()
    } catch (error) {
      // The original error is not attached: it may describe the request, and so the key.
      const timeout = error instanceof Error && error.name === 'TimeoutError'
      throw timeout ? fail(true, `no answer after ${this.#timeoutMs} ms`, 'timeout') : fail(true, 'the connection failed', 'network_error')
    }

    const { status, headers } = response
    // Text from the server is only repeated in an error if it has the expected form and does not contain the key.
    const safe = (value: unknown, form: RegExp) =>
      typeof value === 'string' && form.test(value) && !value.includes(this.#apiKey) ? value : undefined
    const requestId = safe(headers.get('x-request-id'), /^[\w-]{1,64}$/)
    let json: unknown
    try {
      json = JSON.parse(text)
    } catch {
      json = undefined
    }

    if (response.ok) {
      if (typeof json === 'object' && json !== null) return json as T
      throw fail(true, `unreadable answer (HTTP ${status})`, 'invalid_response', { status, requestId })
    }

    const data = (json as { data?: { error?: unknown; attemptsLeft?: unknown; retryAfter?: unknown } } | null | undefined)?.data
    const code = safe(data?.error, /^[a-z][a-z0-9_]{0,63}$/)
    // Only a 4xx is a refusal. Anything else may come after the message was accepted.
    const uncertain = status < 400 || status >= 500 || status === 408
    if (code) {
      throw fail(uncertain, `${code} (HTTP ${status})`, code, {
        status,
        requestId,
        attemptsLeft: seconds(data?.attemptsLeft),
        retryAfter: seconds(data?.retryAfter) ?? seconds(headers.get('retry-after')),
      })
    }
    // Refused before reaching the application (HTML page): nothing was sent.
    if (status === 429) {
      const retryAfter = seconds(headers.get('x-ratelimit-reset')) ?? seconds(headers.get('retry-after'))
      throw fail(false, 'too many calls per minute (HTTP 429)', 'rate_limited', { status, requestId, retryAfter })
    }
    throw fail(uncertain, `unexpected answer (HTTP ${status})`, 'invalid_response', { status, requestId })
  }
}

/** Milliseconds before reading again, or null when trying again is useless. */
function retryDelay({ code, status, retryAfter }: YotsapError, attempt: number): number | null {
  if (code === 'rate_limited') return retryAfter !== undefined && retryAfter <= MAX_WAIT_S ? retryAfter * 1000 : null
  if (code === 'network_error' || status === 502 || status === 503 || status === 504) return 250 * 2 ** attempt * (1 + Math.random())
  return null
}
