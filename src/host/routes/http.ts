/**
 * HTTP plumbing shared by every route: body reading, JSON replies, and the
 * loopback trust fence.
 *
 * The fence matters because these routes can rewrite and delete files. Only a
 * request that arrived over loopback, addressed to a loopback host, without any
 * forwarding header, and with matching-or-absent browser origin markers is
 * admitted. A request behind a proxy is refused outright: both its socket
 * address and its Host header describe the proxy, not the user.
 *
 * @module dsh-plugin-manager/host/routes/http
 */

import type { IncomingMessage, ServerResponse } from 'node:http'

/** Four decimal octets whose first is 127. */
function isIPv4Loopback(value: string): boolean {
  const parts = value.split('.')
  return parts.length === 4 && parts[0] === '127'
    && parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255)
}

/** Whether a socket address names loopback. */
export function isLoopbackAddress(address: string | undefined): boolean {
  if (address === undefined) return false
  const normalized = address.toLowerCase()
  if (normalized === '::1') return true
  if (normalized.startsWith('::ffff:')) return isIPv4Loopback(normalized.slice(7))
  return isIPv4Loopback(normalized)
}

/** Whether a URL hostname names loopback. */
function isLoopbackHostname(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '[::1]' || isIPv4Loopback(hostname)
}

/**
 * Whether this request may enter the plugin's routes.
 *
 * @param request - the incoming request.
 * @returns true when the request is a plain local one.
 */
export function isLoopbackRequest(request: IncomingMessage): boolean {
  if (!isLoopbackAddress(request.socket?.remoteAddress)) return false
  // A forwarding header means a proxy sat in front; refuse rather than trust it.
  if (request.headers['cf-connecting-ip'] !== undefined) return false
  if (request.headers['x-forwarded-for'] !== undefined) return false

  const host = request.headers.host
  if (typeof host !== 'string') return false
  let hostUrl: URL
  try {
    hostUrl = new URL(`http://${host}`)
  } catch {
    return false
  }
  if (!isLoopbackHostname(hostUrl.hostname)) return false
  if (request.headers['sec-fetch-site'] === 'cross-site') return false

  const origin = request.headers.origin
  if (origin === undefined) return true
  try {
    return new URL(origin).host === hostUrl.host
  } catch {
    return false
  }
}

/** Write one JSON response. */
export function writeJson(response: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body)
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(payload),
  })
  response.end(payload)
}

/**
 * Read a bounded JSON object body.
 *
 * @param request - the incoming request.
 * @param maxBytes - ceiling; exceeding it yields null rather than buffering more.
 * @returns the parsed object, or null when the body is unusable.
 */
export async function readJsonBody(request: IncomingMessage, maxBytes: number): Promise<Record<string, unknown> | null> {
  const chunks: Buffer[] = []
  let total = 0
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string)
    total += buffer.length
    if (total > maxBytes) return null
    chunks.push(buffer)
  }
  if (total === 0) return null
  try {
    const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null
    return parsed as Record<string, unknown>
  } catch {
    return null
  }
}

/** Read one query parameter, treating empty as absent. */
export function queryParam(parameter: URLSearchParams, name: string): string | undefined {
  const value = parameter.get(name)
  return value === null || value === '' ? undefined : value
}

/** An error carrying the HTTP status the route should answer with. */
export class RouteError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'RouteError'
    this.status = status
  }
}

/** Readable message from an unknown thrown value. */
export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
