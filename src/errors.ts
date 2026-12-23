import type { YotsapErrorCode } from './types.js'

export interface YotsapErrorDetails {
  status?: number | undefined
  requestId?: string | undefined
  attemptsLeft?: number | undefined
  retryAfter?: number | undefined
}

/** The API refused the call, or could not be reached. */
export class YotsapError extends Error {
  /** Stable code to test in your application. */
  readonly code: YotsapErrorCode
  /** HTTP status. Absent when no response was received. */
  readonly status: number | undefined
  /** Identifier to give to support. */
  readonly requestId: string | undefined
  /** Attempts left after a wrong verification code. */
  readonly attemptsLeft: number | undefined
  /** Seconds to wait before trying again. */
  readonly retryAfter: number | undefined

  constructor(message: string, code: YotsapErrorCode, details: YotsapErrorDetails = {}) {
    super(message)
    this.name = new.target.name
    this.code = code
    this.status = details.status
    this.requestId = details.requestId
    this.attemptsLeft = details.attemptsLeft
    this.retryAfter = details.retryAfter
  }
}

/**
 * The outcome is unknown: the message may already have been sent.
 * Check before sending again, or the recipient may get it twice.
 */
export class YotsapUncertainError extends YotsapError {}

/** The webhook did not come from Yotsap, or is too old. Answer with HTTP 401 and ignore the body. */
export class YotsapWebhookError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'YotsapWebhookError'
  }
}
