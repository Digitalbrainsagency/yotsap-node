import { createServer, type IncomingHttpHeaders, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { TestContext } from 'node:test'
import { Yotsap, type YotsapOptions } from 'yotsap-node'

export const KEY = 'test_key_never_real'
export interface Call {
  method: string
  path: string
  query: Record<string, string>
  headers: IncomingHttpHeaders
  body: unknown
}
type Answer = (res: ServerResponse, count: number) => void

export const json =
  (status: number, body: unknown, headers: Record<string, string> = {}): Answer =>
  (res) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'x-request-id': 'req_1', ...headers }).end(JSON.stringify(body))
  }
export const refusal = (status: number, error: string, extra: object = {}) =>
  json(status, { error: true, statusCode: status, data: { error, ...extra } })
export const html =
  (status: number, headers: Record<string, string> = {}): Answer =>
  (res) => {
    res.writeHead(status, { 'Content-Type': 'text/html', ...headers }).end('<html></html>')
  }

/** Simulated API: gives the answers in order, then repeats the last one. */
export async function simulate(t: TestContext, answers: Answer[], options: Partial<YotsapOptions> = {}) {
  const calls: Call[] = []
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = []
    for await (const chunk of req) chunks.push(chunk as Buffer)
    const url = new URL(req.url ?? '/', 'http://localhost')
    const text = Buffer.concat(chunks).toString()
    calls.push({
      method: req.method ?? '',
      path: url.pathname,
      query: Object.fromEntries(url.searchParams),
      headers: req.headers,
      body: text ? JSON.parse(text) : undefined,
    })
    answers[Math.min(calls.length, answers.length) - 1]?.(res, calls.length)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  return { calls, baseUrl, client: new Yotsap({ apiKey: KEY, baseUrl, ...options }) }
}
