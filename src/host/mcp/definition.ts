/**
 * Definition normalization and repository ↔ `mcpServers` conversion.
 *
 * The repository stores the form-friendly `McpDefinition`; the global and
 * workspace config files store the harness-facing `mcpServers` entries. Both
 * directions are lossless for every field the plugin edits, so a server enabled
 * through a file can be read back into the panel and an edited definition is
 * written back in the same shape.
 *
 * @module dsh-plugin-manager/host/mcp/definition
 */

import {
  MCP_DEFAULT_TOOL_LOADING,
  MCP_SERVERS_KEY,
  credentialRefOf,
  isMcpName,
} from '../../shared/mcp-constants.js'
import type {
  McpAuthMode,
  McpConfigSnapshot,
  McpDefinition,
  McpKeyValue,
  McpToolLoading,
  McpTransport,
} from '../../shared/mcp-types.js'

/** Trim a string value, or return the empty string. */
export function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

/** True when a value names a transport. */
function isTransport(value: unknown): value is McpTransport {
  return value === 'stdio' || value === 'streamable-http'
}

/** True when a value names an auth mode. */
function isAuthMode(value: unknown): value is McpAuthMode {
  return value === 'none' || value === 'token' || value === 'oauth'
}

/** True when a value names a tool-loading policy. */
function isToolLoading(value: unknown): value is McpToolLoading {
  return value === 'eager' || value === 'on-demand'
}

/** Normalize one key/value row. */
function keyValueOf(raw: unknown): McpKeyValue | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined
  const record = raw as Record<string, unknown>
  const key = text(record['key'])
  if (key === '') return undefined
  const secret = record['secret'] === true
  return {
    key,
    value: typeof record['value'] === 'string' ? record['value'] : '',
    ...(secret ? { secret: true } : {}),
  }
}

/** Normalize a key/value row list, dropping empty keys and duplicate keys. */
export function keyValuesOf(raw: unknown): McpKeyValue[] {
  if (!Array.isArray(raw)) return []
  const rows: McpKeyValue[] = []
  const seen = new Set<string>()
  for (const entry of raw) {
    const row = keyValueOf(entry)
    if (row === undefined) continue
    if (seen.has(row.key)) continue
    seen.add(row.key)
    rows.push(row)
  }
  return rows
}

/** Normalize an argument list, dropping empty entries. */
function argsOf(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const args: string[] = []
  for (const entry of raw) {
    if (typeof entry !== 'string') continue
    const value = entry.trim()
    if (value !== '') args.push(value)
  }
  return args
}

/** True when a string is an http(s) URL. */
export function isHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

/**
 * Normalize one definition, keeping only fields its transport can use.
 *
 * @param raw - the definition as the client sent it or the repository stored it.
 * @returns the normalized definition, or null when it is unusable.
 */
export function normalizeDefinition(raw: unknown): McpDefinition | null {
  if (typeof raw !== 'object' || raw === null) return null
  const record = raw as Record<string, unknown>
  let transportValue = record['transport']
  // Accept a manual config that spells the transport as `type` (common in
  // other MCP clients) or omits it, inferring it from the connection fields.
  if (!isTransport(transportValue)) {
    if (transportValue === 'http' || transportValue === 'streamableHttp') transportValue = 'streamable-http'
    else if (record['url'] !== undefined) transportValue = 'streamable-http'
    else if (record['command'] !== undefined) transportValue = 'stdio'
  }
  if (!isTransport(transportValue)) return null
  const toolLoading = isToolLoading(record['toolLoading']) ? record['toolLoading'] : undefined

  if (transportValue === 'stdio') {
    const command = text(record['command'])
    if (command === '') return null
    const cwd = text(record['cwd'])
    return {
      transport: 'stdio',
      command,
      args: argsOf(record['args']),
      env: keyValuesOf(record['env']),
      cwd,
      ...(toolLoading !== undefined ? { toolLoading } : {}),
    }
  }

  const url = text(record['url'])
  if (url === '' || !isHttpUrl(url)) return null
  const auth = isAuthMode(record['auth']) ? record['auth'] : 'none'
  const tokenRef = text(record['tokenRef'])
  if (auth === 'token' && tokenRef === '') return null
  const clientId = text(record['clientId'])
  const scope = text(record['scope'])
  return {
    transport: 'streamable-http',
    url,
    headers: keyValuesOf(record['headers']),
    auth,
    ...(auth === 'token' && tokenRef !== '' ? { tokenRef } : {}),
    ...(auth === 'oauth' && clientId !== '' ? { clientId } : {}),
    ...(auth === 'oauth' && scope !== '' ? { scope } : {}),
    ...(toolLoading !== undefined ? { toolLoading } : {}),
  }
}

/** Map key/value rows to the harness string map, spelling secrets as references. */
function entryMap(rows: readonly McpKeyValue[] | undefined): Record<string, string> {
  const map: Record<string, string> = {}
  for (const row of rows ?? []) {
    const key = row.key.trim()
    if (key === '') continue
    map[key] = row.secret === true
      ? `\${credential:${credentialRefOf(key)}}`
      : row.value
  }
  return map
}

/**
 * Convert one repository definition to the entry written into an `mcpServers` file.
 *
 * @param name - the server name, used for the OAuth credential key.
 * @param definition - the repository definition.
 * @returns the plain config entry.
 */
export function entryFromDefinition(name: string, definition: McpDefinition): Record<string, unknown> {
  const toolLoading = definition.toolLoading ?? MCP_DEFAULT_TOOL_LOADING
  const common: Record<string, unknown> = {
    ...(toolLoading !== 'eager' ? { toolLoading } : {}),
  }
  if (definition.transport === 'stdio') {
    return {
      transport: 'stdio',
      command: definition.command ?? '',
      args: [...(definition.args ?? [])],
      env: entryMap(definition.env),
      ...((definition.cwd ?? '') !== '' ? { cwd: definition.cwd } : {}),
      ...common,
    }
  }
  const headers = entryMap(definition.headers)
  if (definition.auth === 'token' && (definition.tokenRef ?? '') !== '') {
    headers['Authorization'] = `Bearer \${credential:${definition.tokenRef}}`
  }
  if (definition.auth === 'oauth') {
    return {
      transport: 'streamable-http',
      url: definition.url ?? '',
      headers,
      oauth: {
        credentialKey: `mcp-client/${name}`,
        ...((definition.clientId ?? '') !== '' ? { clientId: definition.clientId } : {}),
        ...((definition.scope ?? '') !== '' ? { scope: definition.scope } : {}),
      },
      ...common,
    }
  }
  return {
    transport: 'streamable-http',
    url: definition.url ?? '',
    headers,
    ...common,
  }
}

const SECRET_EXACT = /^\$\{credential:([A-Za-z_][A-Za-z0-9_]*)\}$/
const BEARER_EXACT = /^Bearer \$\{credential:([A-Za-z_][A-Za-z0-9_]*)\}$/

/** Convert a harness string map to key/value rows, recognizing whole-value references. */
function rowsFromMap(raw: unknown): McpKeyValue[] {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return []
  const rows: McpKeyValue[] = []
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value !== 'string') continue
    const secret = SECRET_EXACT.exec(value)
    rows.push(secret === null
      ? { key, value }
      : { key, value: '', secret: true })
  }
  return rows
}

/**
 * Convert one `mcpServers` entry to the repository definition.
 *
 * @param raw - the file entry.
 * @returns the definition, or null when the entry is not a usable server.
 */
export function definitionFromEntry(raw: unknown): McpDefinition | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null
  const record = raw as Record<string, unknown>
  let transportValue = record['transport'] ?? record['type']
  if (transportValue === 'http' || transportValue === 'streamableHttp') transportValue = 'streamable-http'
  if (!isTransport(transportValue)) {
    if (record['url'] !== undefined) transportValue = 'streamable-http'
    else if (record['command'] !== undefined) transportValue = 'stdio'
  }
  if (!isTransport(transportValue)) return null
  const toolLoading = isToolLoading(record['toolLoading']) ? record['toolLoading'] : undefined

  if (transportValue === 'stdio') {
    const command = text(record['command'])
    if (command === '') return null
    const args = Array.isArray(record['args'])
      ? record['args'].filter((item): item is string => typeof item === 'string')
      : []
    const cwd = text(record['cwd'])
    return {
      transport: 'stdio',
      command,
      args,
      env: rowsFromMap(record['env']),
      cwd,
      ...(toolLoading !== undefined ? { toolLoading } : {}),
    }
  }

  const url = text(record['url'])
  if (url === '' || !isHttpUrl(url)) return null
  const headers = typeof record['headers'] === 'object' && record['headers'] !== null && !Array.isArray(record['headers'])
    ? record['headers'] as Record<string, unknown>
    : {}
  let auth: McpAuthMode = 'none'
  let tokenRef: string | undefined
  const authorizationKey = Object.keys(headers).find((key) => key.toLowerCase() === 'authorization')
  const authorization = authorizationKey === undefined ? '' : headers[authorizationKey]
  const bearer = typeof authorization === 'string' ? BEARER_EXACT.exec(authorization) : null
  if (bearer !== null) {
    auth = 'token'
    tokenRef = bearer[1]
  }
  const rawOauth = typeof record['oauth'] === 'object' && record['oauth'] !== null && !Array.isArray(record['oauth'])
    ? record['oauth'] as Record<string, unknown>
    : undefined
  if (rawOauth !== undefined) auth = 'oauth'
  const headerRows: McpKeyValue[] = []
  for (const [key, value] of Object.entries(headers)) {
    if (typeof value !== 'string') continue
    if (bearer !== null && key === authorizationKey) continue
    const secret = SECRET_EXACT.exec(value)
    headerRows.push(secret === null ? { key, value } : { key, value: '', secret: true })
  }
  const clientId = text(rawOauth?.['clientId'])
  const scope = text(rawOauth?.['scope'])
  return {
    transport: 'streamable-http',
    url,
    headers: headerRows,
    auth,
    ...(auth === 'token' && tokenRef !== undefined ? { tokenRef } : {}),
    ...(auth === 'oauth' && clientId !== '' ? { clientId } : {}),
    ...(auth === 'oauth' && scope !== '' ? { scope } : {}),
    ...(toolLoading !== undefined ? { toolLoading } : {}),
  }
}

/**
 * Parse one MCP config file's text (`{ "mcpServers": { name: entry } }`).
 *
 * Invalid entries are skipped with a warning; an invalid root throws so a write
 * operation never silently overwrites a document it could not understand.
 *
 * @param text - the file text.
 * @returns the parsed entries plus any skipped-entry warnings.
 */
export function parseConfigText(text_: string): { readonly servers: Record<string, McpDefinition>; readonly warnings: string[] } {
  let parsed: unknown
  try {
    parsed = JSON.parse(text_)
  } catch (error) {
    throw new Error(`invalid JSON: ${error instanceof Error ? error.message : String(error)}`)
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error(`expected a JSON object with an "${MCP_SERVERS_KEY}" map`)
  }
  const rawServers = (parsed as Record<string, unknown>)[MCP_SERVERS_KEY]
  if (rawServers === undefined) {
    // An empty object is treated as "no servers"; anything else is a format error.
    if (Object.keys(parsed as Record<string, unknown>).length === 0) return { servers: {}, warnings: [] }
    throw new Error(`missing "${MCP_SERVERS_KEY}" object`)
  }
  if (typeof rawServers !== 'object' || rawServers === null || Array.isArray(rawServers)) {
    throw new Error(`"${MCP_SERVERS_KEY}" must be an object`)
  }
  const servers: Record<string, McpDefinition> = {}
  const warnings: string[] = []
  for (const [name, entry] of Object.entries(rawServers as Record<string, unknown>)) {
    if (!isMcpName(name)) {
      warnings.push(`skipped "${name}": server names must match [A-Za-z0-9_-]{1,32}`)
      continue
    }
    const definition = definitionFromEntry(entry)
    if (definition === null) {
      warnings.push(`skipped "${name}": incomplete or invalid ${MCP_SERVERS_KEY} entry`)
      continue
    }
    servers[name] = definition
  }
  return { servers, warnings }
}

/** Serialize one config file with the given definitions, preserving insertion order. */
export function serializeConfig(servers: ReadonlyMap<string, McpDefinition> | Readonly<Record<string, McpDefinition>>): string {
  const mcpServers: Record<string, unknown> = {}
  const entries = servers instanceof Map ? [...servers.entries()] : Object.entries(servers)
  for (const [name, definition] of entries) {
    if (!isMcpName(name)) continue
    mcpServers[name] = entryFromDefinition(name, definition)
  }
  return `${JSON.stringify({ [MCP_SERVERS_KEY]: mcpServers }, null, 2)}\n`
}

/** An empty config snapshot. */
export function emptyConfigSnapshot(): McpConfigSnapshot {
  return { exists: false, servers: {}, warnings: [], error: null }
}
