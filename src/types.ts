export interface YotsapOptions {
  /** Key created in the Yotsap client area. It belongs to one number. Keep it on the server. */
  apiKey: string
  /** Default: https://api.yotsap.com */
  baseUrl?: string
  /** Default: 35000. Keep it above 30000: the API may answer up to then. */
  timeoutMs?: number
  /** Replaces the global fetch, for tests. */
  fetch?: typeof globalThis.fetch
}

/** Recipient: a phone number, or a chat identifier (needed for groups). */
export type Target =
  /** Digits only, with country code and without "+": 212600000000. */
  | { phone: string; chatId?: never }
  /** 212600000000@c.us, or a group ending in @g.us. */
  | { chatId: string; phone?: never }

export interface Reply {
  /** Identifier of the message to reply to, in the same chat. */
  replyTo?: string
}

export type SendTextParams = Target & Reply & { text: string }
export type SendPollParams = Target & Reply & { text: string /** 2 to 12 choices. */; options: string[] }

interface Media<Mimetype extends string> extends Reply {
  mimetype: Mimetype
  /** File content as bytes, or already encoded in base64. 512 KB at most before encoding. */
  data: Uint8Array | string
  /** Letters, digits, "_", "." and "-", 100 characters at most. */
  filename?: string
  /** Caption. */
  text?: string
}
export type SendImageParams = Target & Media<'image/png' | 'image/jpeg'>
export type SendVideoParams = Target & Media<'video/mp4'>
export type SendVoiceParams = Target & Media<'audio/ogg'>
export type SendFileParams = Target & Media<'application/pdf' | 'text/plain'>

export type SendLocationParams = Target & Reply & { latitude: number; longitude: number /** Title of the place. */; text?: string }
export type ReactionParams = Target & { /** Message to react to. */ id: string /** One emoji, or "" to remove the reaction. */; text: string }
export type TypingParams = Target & { active: boolean /** Seconds before "typing" stops by itself. */; duration?: number }

export interface SendOtpParams {
  /** International format, with "+": +212600000000. */
  phoneNumber: string
  /** Language of the message. Default: en. */
  locale?: 'fr' | 'en' | 'es' | 'ar' | null
  /** Name shown in the message. 40 characters at most, no link. */
  appName?: string | null
  /** IP address of the person, to limit abuse. */
  userIp?: string | null
}
export interface VerifyOtpParams {
  /** Identifier returned by sendOtp. */
  id: string
  /** The 6 digits typed by the person. */
  code: string
}

export interface Status {
  connected: boolean
}
export interface Message {
  id?: string
  /** Seconds since 1970. */
  timestamp?: number
  body?: string | null
  from?: string
  fromMe?: boolean
  ack?: number | null
}
export interface Chat {
  id: string
  name: string | null
  subject: string | null
}
export interface Exists {
  exists: boolean
}
export interface Sent {
  id: string | null
}
export interface Done {
  ok: boolean
}
export interface TypingResult {
  ok: boolean
  active: boolean
  stopsIn?: number
}
export interface OtpSent {
  id: string
  /** ISO 8601 date. */
  expiresAt: string
  /** Seconds to wait before sending another code. */
  resendAfter: number
}
export interface OtpVerified {
  verified: true
  phoneNumber: string
}

/** Codes returned by the API. */
export type ApiErrorCode =
  | 'invalid_request'
  | 'invalid_key'
  | 'scope_denied'
  | 'policy_denied'
  | 'contact_required'
  | 'not_found'
  | 'instance_unavailable'
  | 'not_connected'
  | 'otp_disabled'
  | 'payload_too_large'
  | 'wrong_code'
  | 'expired'
  | 'too_many_attempts'
  | 'already_used'
  | 'no_whatsapp'
  | 'sending_limit'
  | 'reaction_limit'
  | 'presence_limit'
  | 'otp_limit'
  | 'whatsapp_limited'
  | 'gateway_error'

/** API codes, plus those of this library. The API may add some: always handle the unknown ones. */
export type YotsapErrorCode =
  | ApiErrorCode
  /** Too many calls per minute, all routes together. */
  | 'rate_limited'
  | 'timeout'
  | 'network_error'
  /** The answer could not be read. */
  | 'invalid_response'
  | (string & {})

export interface WebhookEvent {
  /** Unique: skip an event whose id you have already handled. */
  id: string
  /** message, message.ack, otp.verified, session.status… */
  event: string
  instanceId: string
  /** ISO 8601 date. */
  createdAt: string
  payload: Record<string, unknown>
}
export interface VerifyWebhookParams {
  /** Raw request body, exactly as received. Never the parsed JSON. */
  body: string | Uint8Array
  /** Value of the x-yotsap-signature header. */
  signature: string | string[] | null | undefined
  /** Secret shown when the webhook was created. */
  secret: string
  /** Accepted age in seconds. Default: 300. */
  toleranceSeconds?: number
}
