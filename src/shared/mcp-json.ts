/**
 * The MCP server document: conversion, validation and JSON text support.
 *
 * The official Connectors page is the single owner of custom MCP server rows.
 * Its Browser Remote (`connectors.saveServer`) accepts a `ServerDraft`, and its
 * server row config is the entry shape under `@deepseek-ai/dsh-mcp-manager/server`
 * (a `serverName` plus the entry fields, without `enabled`). This module copies
 * those conversion rules locally so the JSON view, the form view and the official
 * page all agree on what a server means, without importing any official package.
 *
 * JSON text is parsed by a strict recursive-descent parser so a syntax error
 * carries a line and column instead of only a raw message. Semantic checks reuse
 * the official draft rules and add the limits of the official write path: a
 * preserved field (one the form does not edit, such as `toolLoading`) must keep
 * its previous value, a new server cannot set one, an existing server cannot be
 * renamed, and a credential reference the entry did not already use must be the
 * derived reference named after the server (`MCP_<NAME>_ENV_<KEY>`,
 * `MCP_<NAME>_HEADER_<KEY>`, `MCP_<NAME>_TOKEN`).
 *
 * Secrets never appear in the document: a secret value is written as
 * `${credential:REF}`, and the credential value is submitted separately.
 *
 * @module dsh-plugin-manager/shared/mcp-json
 */

import type {
  McpDraftEntry,
  McpDraftProblem,
  McpDraftRow,
  McpJsonValue,
  McpRawEntry,
  McpServerDraft,
  McpTransport,
} from './mcp-types.js'

/** Longest document the editor accepts, in characters. */
export const MCP_JSON_MAX = 64 * 1024

/** The official `serverName` grammar. */
export const MCP_SERVER_NAME_RE = /^[A-Za-z0-9_-]{1,32}$/

/** The name form an OAuth grant's credential key accepts (`mcp-client/<name>`). */
export const MCP_OAUTH_NAME_RE = /^[a-z][a-z0-9-]*$/

const SECRET_VALUE = /^\$\{credential:([A-Za-z_][A-Za-z0-9_]*)\}$/
const BEARER_VALUE = /^Bearer \$\{credential:([A-Za-z_][A-Za-z0-9_]*)\}$/
const CREDENTIAL_TOKEN = /\$\{credential:([A-Za-z_][A-Za-z0-9_]*)\}/g
const SUSPECT = /\$\{[^}]*\}/g
const TOKEN_EXACT = /^\$\{credential:[A-Za-z_][A-Za-z0-9_]*\}$/
const EXPRESSION_KEY = '__jsExpr'

/** Fields the official form writes on save. Keep in sync with official `FORM_FIELDS`. */
const FORM_FIELDS: readonly string[] = [
  'serverName', 'transport', 'url', 'headers', 'command', 'args', 'env', 'cwd', 'enabled', 'oauth',
]
const FORM_FIELD_SET = new Set(FORM_FIELDS)

/** Fields of an `oauth` object the form edits; the rest are preserved from the previous entry. */
const OAUTH_FORM_FIELDS: readonly string[] = ['clientId', 'scope']

const MAX_DEPTH = 64

/** The translation keys this module can produce. */
export type McpProblemKey =
  | 'mcp.problem.name-invalid'
  | 'mcp.problem.name-taken'
  | 'mcp.problem.url-invalid'
  | 'mcp.problem.command-missing'
  | 'mcp.problem.token-missing'
  | 'mcp.problem.row-key-missing'
  | 'mcp.problem.row-key-duplicate'
  | 'mcp.problem.row-key-reserved'
  | 'mcp.problem.row-secret-missing'
  | 'mcp.problem.authorization-header'
  | 'mcp.problem.name-oauth'
  | 'mcp.problem.rename'
  | 'mcp.problem.ref-shared'
  | 'mcp.problem.oauth-key-shared'
  | 'mcp.problem.secret-ref-new'
  | 'mcp.problem.secret-value-missing'
  | 'mcp.problem.json-empty'
  | 'mcp.problem.json-too-long'
  | 'mcp.problem.json-shape'
  | 'mcp.problem.json-type'
  | 'mcp.problem.json-missing'
  | 'mcp.problem.transport'
  | 'mcp.problem.enabled'
  | 'mcp.problem.other-transport'
  | 'mcp.problem.preserved-new'
  | 'mcp.problem.preserved-change'
  | 'mcp.problem.preserved-missing'
  | 'mcp.problem.oauth-field'
  | 'mcp.problem.oauth-key'
  | 'mcp.problem.oauth-header-conflict'
  | 'mcp.problem.expression'
  | 'mcp.problem.template'
  | 'mcp.problem.syntax-unexpected-token'
  | 'mcp.problem.syntax-unterminated-string'
  | 'mcp.problem.syntax-invalid-escape'
  | 'mcp.problem.syntax-invalid-number'
  | 'mcp.problem.syntax-unexpected-end'
  | 'mcp.problem.syntax-trailing'
  | 'mcp.problem.syntax-duplicate-key'
  | 'mcp.problem.syntax-control-char'
  | 'mcp.problem.syntax-too-deep'

/** One reason a JSON document or a draft cannot be saved. */
export interface McpProblem {
  /** Stable machine-readable identifier (the message key for most cases). */
  readonly code: string
  /** Translation key for the sentence. */
  readonly messageKey: McpProblemKey
  /** JSON path, e.g. `headers.X-Api-Key` or `args[0]`. */
  readonly path?: string | undefined
  /** 1-based line of the offending value, when known. */
  readonly line?: number | undefined
  /** 1-based column of the offending value, when known. */
  readonly column?: number | undefined
  /** Values interpolated by the sentence. */
  readonly args?: Readonly<Record<string, string>> | undefined
}

/** The server rows the editor validates against. */
export interface McpSaveContext {
  /** The row's previous entry when editing; absent for a new server. */
  readonly previous?: McpRawEntry | undefined
  /** The official name of the row being edited; a draft cannot rename an existing row. */
  readonly rowName?: string | undefined
  /** Names of the other server rows, so a duplicate is caught before the Host. */
  readonly takenNames: readonly string[]
  /** Readable configs of the other rows, for credential-reference ownership checks. */
  readonly otherRaws: readonly McpRawEntry[]
}

/** The result of checking a draft before calling the official save. */
export interface McpDraftCheck {
  readonly ok: boolean
  readonly problems: readonly McpProblem[]
  /** The entry `entryFromDraft` produces; present for inspection even when `ok` is false. */
  readonly entry: McpRawEntry
}

/** One credential value the editor submits alongside the draft. */
export interface McpSecretSlot {
  readonly ref: string
  readonly kind: 'token' | 'header' | 'env'
  readonly key?: string | undefined
  /** Whether the previous entry already used this reference (leaving the value empty keeps it). */
  readonly stored: boolean
  /** Whether the reference is the derived reference for its field. */
  readonly derived: boolean
  readonly path: string
  readonly line?: number | undefined
  readonly column?: number | undefined
}

/** The outcome of validating one JSON document for save. */
export type McpJsonValidationResult =
  | {
    readonly ok: true
    readonly draft: McpServerDraft
    readonly entry: McpRawEntry
    readonly slots: readonly McpSecretSlot[]
  }
  | { readonly ok: false; readonly problems: readonly McpProblem[] }

// ------------------------------------------------------------------ helpers

function isRecord(value: unknown): value is Record<string, McpJsonValue> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function hasOwn(value: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(value, key)
}

/** Define an own property safely, including the special `__proto__` key. */
function setOwn(target: Record<string, McpJsonValue>, key: string, value: McpJsonValue): void {
  Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true })
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function recordOf(value: unknown): Record<string, McpJsonValue> {
  return isRecord(value) ? value : {}
}

function deepEqualJson(left: unknown, right: unknown): boolean {
  if (left === right) return true
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false
    return left.every((item, index) => deepEqualJson(item, right[index]))
  }
  if (isRecord(left) && isRecord(right)) {
    const leftKeys = Object.keys(left)
    const rightKeys = Object.keys(right)
    if (leftKeys.length !== rightKeys.length) return false
    return leftKeys.every((key) => hasOwn(right, key) && deepEqualJson(left[key], right[key]))
  }
  return false
}

function cloneJsonValue(value: McpJsonValue): McpJsonValue {
  if (Array.isArray(value)) return value.map((item) => cloneJsonValue(item))
  if (isRecord(value)) {
    return Object.fromEntries(Object.keys(value).map((key) => [key, cloneJsonValue(value[key] as McpJsonValue)]))
  }
  return value
}

/** Parse a URL the way the official form does: http or https only. */
function isHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

/**
 * Format JSON path segments for display and position lookup.
 *
 * @param segments - keys and array indices from the document root.
 * @returns e.g. `serverName`, `headers.X-Api-Key`, `args[0]`, or `$` for the root.
 */
export function formatJsonPath(segments: readonly (string | number)[]): string {
  let out = '$'
  for (const segment of segments) {
    if (typeof segment === 'number') {
      out += `[${segment}]`
    } else if (/^[A-Za-z_$][A-Za-z0-9_$-]*$/.test(segment)) {
      out += `.${segment}`
    } else {
      out += `[${JSON.stringify(segment)}]`
    }
  }
  return out
}

// ---------------------------------------------------- official form rules

/**
 * The draft of a new server.
 *
 * @returns a remote server without authentication.
 */
export function emptyDraft(): McpServerDraft {
  return {
    name: '', transport: 'streamable-http', url: '', headers: [], command: '', args: [], env: [], cwd: '',
    auth: 'none', token: '', clientId: '', scope: '',
  }
}

/**
 * Name the credential reference of one field; names that differ only in case, `-`, or `_` map to the same reference.
 *
 * @param server - the server name.
 * @param field - the field, such as `TOKEN` or `HEADER_<key>`.
 * @returns the reference, an identifier the credentials service accepts.
 */
export function credentialRef(server: string, field: string): string {
  return `MCP_${server}_${field}`.toUpperCase().replace(/[^A-Z0-9_]/g, '_')
}

/**
 * Tell whether a value holds a `!!js` expression, which the Loader evaluates when the server row starts.
 *
 * @param value - an entry or one of its values.
 * @returns whether the value, or a value nested in it, is a map with a string under `__jsExpr`.
 */
export function holdsExpression(value: McpJsonValue | undefined): boolean {
  if (Array.isArray(value)) return value.some((item) => holdsExpression(item))
  const fields = recordOf(value)
  return typeof fields[EXPRESSION_KEY] === 'string' || Object.values(fields).some((item) => holdsExpression(item))
}

function rowsFromValues(values: Readonly<Record<string, McpJsonValue>>): McpDraftRow[] {
  return Object.entries(values).map(([key, raw]) => {
    const value = textOf(raw)
    const secret = SECRET_VALUE.exec(value)
    return secret === null ? { key, value, secret: false } : { key, value: '', secret: true, ref: secret[1] as string }
  })
}

/**
 * Read an entry into a draft; an `Authorization: Bearer ${credential:REF}` header becomes the header token.
 *
 * @param name - the server name.
 * @param raw - the entry.
 * @returns the draft, with secret rows keeping their references and empty values.
 */
export function draftFromEntry(name: string, raw: Readonly<Record<string, McpJsonValue>>): McpServerDraft {
  const headers = recordOf(raw['headers'])
  const authorization = Object.keys(headers).find((key) => key.toLowerCase() === 'authorization')
  const bearer = authorization === undefined ? null : BEARER_VALUE.exec(textOf(headers[authorization]))
  const oauth = recordOf(raw['oauth'])
  const otherHeaders = Object.fromEntries(Object.entries(headers).filter(([key]) => bearer === null || key !== authorization))
  const rawArgs = raw['args']
  return {
    name,
    transport: raw['transport'] === 'stdio' ? 'stdio' : 'streamable-http',
    url: textOf(raw['url']),
    headers: rowsFromValues(otherHeaders),
    command: textOf(raw['command']),
    args: Array.isArray(rawArgs) ? rawArgs.map(textOf) : [],
    env: rowsFromValues(recordOf(raw['env'])),
    cwd: textOf(raw['cwd']),
    auth: bearer !== null ? 'token' : raw['oauth'] !== undefined ? 'oauth' : 'none',
    token: '',
    ...(bearer?.[1] !== undefined ? { tokenRef: bearer[1] } : {}),
    clientId: textOf(oauth['clientId']),
    scope: textOf(oauth['scope']),
  }
}

/** The reference a secret row stores its value under: the one it keeps, or a new one named after the server and key. */
function rowRef(name: string, prefix: string, row: McpDraftRow): string {
  return row.ref ?? credentialRef(name, `${prefix}_${row.key.trim()}`)
}

/**
 * List why a draft cannot be saved, mirroring the official form's rules.
 *
 * @param draft - the draft.
 * @param taken - the names of the other servers.
 * @param raw - the previous entry, if any.
 * @returns the problems, empty when the draft can be saved.
 */
export function validateDraft(
  draft: McpServerDraft,
  taken: readonly string[],
  raw: Readonly<Record<string, McpJsonValue>> = {},
): McpDraftProblem[] {
  const problems: McpDraftProblem[] = []
  if (!MCP_SERVER_NAME_RE.test(draft.name)) {
    problems.push('name-invalid')
  } else if (taken.some((other) => credentialRef(other, '') === credentialRef(draft.name, ''))) {
    problems.push('name-taken')
  }
  const keyed = draft.transport === 'stdio' ? draft.env : draft.headers
  if (keyed.some((row) => row.key.trim() === '')) problems.push('row-key-missing')
  if (keyed.some((row) => row.key.trim() === EXPRESSION_KEY)) problems.push('row-key-reserved')
  const prefix = draft.transport === 'stdio' ? 'ENV' : 'HEADER'
  const refs = keyed.filter((row) => row.secret).map((row) => rowRef(draft.name, prefix, row))
  if (draft.transport !== 'stdio' && draft.auth === 'token') refs.push(draft.tokenRef ?? credentialRef(draft.name, 'TOKEN'))
  const normalizedKeys = keyed.map((row) => credentialRef('', row.key.trim()))
  if (new Set(normalizedKeys).size !== keyed.length || new Set(refs).size !== refs.length) {
    problems.push('row-key-duplicate')
  }
  if (keyed.some((row) => row.secret && row.value === '' && row.ref === undefined)) problems.push('row-secret-missing')
  if (draft.transport === 'stdio') {
    if (draft.command.trim() === '') problems.push('command-missing')
    return problems
  }
  if (!isHttpUrl(draft.url)) problems.push('url-invalid')
  if (draft.auth === 'token' && draft.token === '' && draft.tokenRef === undefined) problems.push('token-missing')
  const named = draft.auth === 'oauth' && recordOf(raw['oauth'])['credentialKey'] === undefined
  if (named && MCP_SERVER_NAME_RE.test(draft.name) && !MCP_OAUTH_NAME_RE.test(draft.name)) problems.push('name-oauth')
  if (draft.auth !== 'none' && draft.headers.some((row) => row.key.trim().toLowerCase() === 'authorization')) {
    problems.push('authorization-header')
  }
  return problems
}

function unedited(saved: Readonly<Record<string, McpJsonValue>>, edited: readonly string[]): Record<string, McpJsonValue> {
  return Object.fromEntries(Object.entries(saved).filter(([key]) => !edited.includes(key)))
}

function rowValues(
  name: string,
  prefix: string,
  draftRows: readonly McpDraftRow[],
  secrets: { ref: string; value: string }[],
): Record<string, string> {
  return Object.fromEntries(draftRows.map((row) => {
    const key = row.key.trim()
    if (!row.secret) return [key, row.value]
    const ref = rowRef(name, prefix, row)
    if (row.value !== '') secrets.push({ ref, value: row.value })
    return [key, `\${credential:${ref}}`]
  }))
}

/**
 * Write a draft as an entry, keeping the fields of the previous entry that the form does not edit.
 *
 * @param draft - the draft.
 * @param raw - the previous entry, if any.
 * @returns the entry, which names the server in `serverName`, and the secret values entered in the form.
 */
export function entryFromDraft(
  draft: McpServerDraft,
  raw: Readonly<Record<string, McpJsonValue>> = {},
): McpDraftEntry {
  const kept: Record<string, McpJsonValue> = { serverName: draft.name, ...unedited(raw, FORM_FIELDS) }
  const secrets: { ref: string; value: string }[] = []
  if (draft.transport === 'stdio') {
    const args = draft.args.map((arg) => arg.trim()).filter((arg) => arg !== '')
    const entry: Record<string, McpJsonValue> = {
      ...kept,
      transport: 'stdio',
      command: draft.command.trim(),
      args,
      env: rowValues(draft.name, 'ENV', draft.env, secrets),
    }
    if (draft.cwd.trim() !== '') entry['cwd'] = draft.cwd.trim()
    return { entry, secrets }
  }
  const headers = rowValues(draft.name, 'HEADER', draft.headers, secrets)
  if (draft.auth === 'token') {
    const ref = draft.tokenRef ?? credentialRef(draft.name, 'TOKEN')
    if (draft.token !== '') secrets.push({ ref, value: draft.token })
    headers['Authorization'] = `Bearer \${credential:${ref}}`
  }
  if (draft.auth !== 'oauth') {
    return { entry: { ...kept, transport: 'streamable-http', url: draft.url.trim(), headers }, secrets }
  }
  const rawOauth = recordOf(raw['oauth'])
  const oauth: Record<string, McpJsonValue> = {
    credentialKey: `mcp-client/${draft.name}`,
    ...unedited(rawOauth, OAUTH_FORM_FIELDS),
  }
  if (draft.clientId.trim() !== '') oauth['clientId'] = draft.clientId.trim()
  if (draft.scope.trim() !== '') oauth['scope'] = draft.scope.trim()
  return { entry: { ...kept, transport: 'streamable-http', url: draft.url.trim(), headers, oauth }, secrets }
}

/**
 * List the credential references an entry uses in the values the MCP manager expands.
 *
 * @param raw - the entry.
 * @returns the references, each once.
 */
export function entryRefs(raw: Readonly<Record<string, McpJsonValue>>): string[] {
  const args = raw['args']
  const values: unknown[] = [
    raw['url'], ...Object.values(recordOf(raw['headers'])),
    raw['command'], ...Array.isArray(args) ? args : [], ...Object.values(recordOf(raw['env'])), raw['cwd'],
  ]
  return [...new Set(values.flatMap((value) => [...textOf(value).matchAll(CREDENTIAL_TOKEN)].map((token) => token[1] as string)))]
}

/**
 * List the credential references a server's entry uses under the server's own prefix.
 *
 * @param name - the server name.
 * @param raw - the entry.
 * @returns the references, each once.
 */
export function ownedRefs(name: string, raw: Readonly<Record<string, McpJsonValue>>): string[] {
  const prefix = credentialRef(name, '')
  return entryRefs(raw).filter((ref) => ref.startsWith(prefix))
}

// ------------------------------------------------------- path / auth helpers

function draftProblemPath(code: McpDraftProblem, draft: McpServerDraft): string {
  switch (code) {
    case 'name-invalid':
    case 'name-taken':
    case 'name-oauth':
      return formatJsonPath(['serverName'])
    case 'url-invalid':
      return formatJsonPath(['url'])
    case 'command-missing':
      return formatJsonPath(['command'])
    case 'token-missing':
    case 'authorization-header':
    case 'row-key-missing':
    case 'row-key-duplicate':
    case 'row-key-reserved':
    case 'row-secret-missing':
    default:
      return draft.transport === 'stdio' ? formatJsonPath(['env']) : formatJsonPath(['headers'])
  }
}

/** Locate where an entry uses `ref`, for a message that names the field. */
function refPath(entry: Readonly<Record<string, McpJsonValue>>, ref: string): string | undefined {
  const token = `\${credential:${ref}}`
  const candidates: Array<[string, unknown]> = []
  const headers = recordOf(entry['headers'])
  for (const key of Object.keys(headers)) candidates.push([formatJsonPath(['headers', key]), headers[key]])
  const env = recordOf(entry['env'])
  for (const key of Object.keys(env)) candidates.push([formatJsonPath(['env', key]), env[key]])
  const args = entry['args']
  if (Array.isArray(args)) args.forEach((item, index) => candidates.push([formatJsonPath(['args', index]), item]))
  candidates.push([formatJsonPath(['url']), entry['url']])
  candidates.push([formatJsonPath(['command']), entry['command']])
  candidates.push([formatJsonPath(['cwd']), entry['cwd']])
  const hit = candidates.find(([, value]) => textOf(value).includes(token))
  return hit?.[0]
}

/** Validate a draft for an official save, including checks the Host performs beyond the form. */
export function validateDraftForSave(draft: McpServerDraft, context: McpSaveContext): McpDraftCheck {
  const problems: McpProblem[] = []
  const add = (
    code: string,
    messageKey: McpProblemKey,
    args: Record<string, string> | undefined,
    path: string | undefined,
  ): void => {
    problems.push({
      code,
      messageKey,
      ...(path === undefined ? {} : { path }),
      ...(args === undefined ? {} : { args }),
    })
  }
  if (context.rowName !== undefined && draft.name !== context.rowName) {
    add('mcp.problem.rename', 'mcp.problem.rename', { name: context.rowName }, formatJsonPath(['serverName']))
  }
  for (const code of validateDraft(draft, context.takenNames, context.previous ?? {})) {
    const messageKey = `mcp.problem.${code}` as McpProblemKey
    add(messageKey, messageKey, undefined, draftProblemPath(code, draft))
  }
  const { entry } = entryFromDraft(draft, context.previous ?? {})
  const foreign = new Set(context.otherRaws.flatMap((raw) => entryRefs(raw)))
  for (const ref of ownedRefs(draft.name, entry)) {
    if (!foreign.has(ref)) continue
    add(
      'mcp.problem.ref-shared',
      'mcp.problem.ref-shared',
      { ref },
      refPath(entry, ref) ?? (draft.transport === 'stdio' ? formatJsonPath(['env']) : formatJsonPath(['headers'])),
    )
  }
  return { ok: problems.length === 0, problems, entry }
}

// -------------------------------------------------------------- JSON text

class JsonSyntaxError extends Error {
  constructor(readonly problem: McpProblem) {
    super(problem.messageKey)
  }
}

class JsonTextParser {
  private pos = 0
  private readonly positions = new Map<string, { readonly line: number; readonly column: number }>()
  private readonly lineStarts: number[] = [0]

  constructor(private readonly text: string) {
    for (let index = 0; index < text.length; index++) {
      if (text.charCodeAt(index) === 10) this.lineStarts.push(index + 1)
    }
  }

  /** Read the document; positions are exposed through {@link result}. */
  parse(): { readonly value: McpJsonValue; readonly positions: Map<string, { readonly line: number; readonly column: number }> } {
    this.skipWhitespace()
    if (this.pos >= this.text.length) this.fail(this.pos, 'mcp.problem.json-empty')
    const value = this.parseValue([], 0)
    this.skipWhitespace()
    if (this.pos < this.text.length) {
      this.fail(this.pos, 'mcp.problem.syntax-trailing', { token: this.snippet(this.pos) })
    }
    return { value, positions: this.positions }
  }

  private positionOf(offset: number): { readonly line: number; readonly column: number } {
    let low = 0
    let high = this.lineStarts.length - 1
    while (low < high) {
      const middle = (low + high + 1) >> 1
      if ((this.lineStarts[middle] ?? 0) <= offset) low = middle
      else high = middle - 1
    }
    const start = this.lineStarts[low] ?? 0
    return { line: low + 1, column: offset - start + 1 }
  }

  private fail(offset: number, messageKey: McpProblemKey, args?: Record<string, string>, path?: string): never {
    const point = this.positionOf(offset)
    throw new JsonSyntaxError({
      code: messageKey,
      messageKey,
      ...(path === undefined ? {} : { path }),
      line: point.line,
      column: point.column,
      ...(args === undefined ? {} : { args }),
    })
  }

  private snippet(offset: number): string {
    const rest = this.text.slice(offset, offset + 16).replace(/\s/g, ' ')
    return rest.length > 0 ? rest : 'end of input'
  }

  private skipWhitespace(): void {
    while (this.pos < this.text.length) {
      const code = this.text.charCodeAt(this.pos)
      if (code === 32 || code === 9 || code === 10 || code === 13) {
        this.pos++
      } else if (this.pos === 0 && code === 0xfeff) {
        this.pos++
      } else {
        break
      }
    }
  }

  private parseValue(segments: readonly (string | number)[], depth: number): McpJsonValue {
    this.skipWhitespace()
    if (depth > MAX_DEPTH) this.fail(this.pos, 'mcp.problem.syntax-too-deep')
    if (this.pos >= this.text.length) this.fail(this.pos, 'mcp.problem.syntax-unexpected-end')
    const path = formatJsonPath(segments)
    if (!this.positions.has(path)) this.positions.set(path, this.positionOf(this.pos))
    const ch = this.text.charAt(this.pos)
    if (ch === '{') return this.parseObject(segments, depth)
    if (ch === '[') return this.parseArray(segments, depth)
    if (ch === '"') return this.parseString()
    if (ch === '-' || (ch >= '0' && ch <= '9')) return this.parseNumber()
    for (const literal of ['true', 'false', 'null'] as const) {
      if (this.text.startsWith(literal, this.pos)) {
        this.pos += literal.length
        return literal === 'true' ? true : literal === 'false' ? false : null
      }
    }
    this.fail(this.pos, 'mcp.problem.syntax-unexpected-token', { token: this.snippet(this.pos) })
  }

  private parseObject(segments: readonly (string | number)[], depth: number): McpJsonValue {
    this.pos++
    const result: Record<string, McpJsonValue> = {}
    const seen = new Set<string>()
    this.skipWhitespace()
    if (this.text.charAt(this.pos) === '}') {
      this.pos++
      return result
    }
    while (true) {
      this.skipWhitespace()
      if (this.pos >= this.text.length) this.fail(this.pos, 'mcp.problem.syntax-unexpected-end')
      if (this.text.charAt(this.pos) !== '"') {
        this.fail(this.pos, 'mcp.problem.syntax-unexpected-token', { token: this.snippet(this.pos) })
      }
      const keyStart = this.pos
      const key = this.parseString()
      if (seen.has(key)) this.fail(keyStart, 'mcp.problem.syntax-duplicate-key', { key })
      seen.add(key)
      this.skipWhitespace()
      if (this.text.charAt(this.pos) !== ':') {
        this.fail(this.pos, 'mcp.problem.syntax-unexpected-token', { token: this.snippet(this.pos) })
      }
      this.pos++
      const value = this.parseValue([...segments, key], depth + 1)
      setOwn(result, key, value)
      this.skipWhitespace()
      const next = this.text.charAt(this.pos)
      if (next === ',') {
        this.pos++
        continue
      }
      if (next === '}') {
        this.pos++
        return result
      }
      if (this.pos >= this.text.length) this.fail(this.pos, 'mcp.problem.syntax-unexpected-end')
      this.fail(this.pos, 'mcp.problem.syntax-unexpected-token', { token: this.snippet(this.pos) })
    }
  }

  private parseArray(segments: readonly (string | number)[], depth: number): McpJsonValue {
    this.pos++
    const result: McpJsonValue[] = []
    this.skipWhitespace()
    if (this.text.charAt(this.pos) === ']') {
      this.pos++
      return result
    }
    while (true) {
      const value = this.parseValue([...segments, result.length], depth + 1)
      result.push(value)
      this.skipWhitespace()
      const next = this.text.charAt(this.pos)
      if (next === ',') {
        this.pos++
        continue
      }
      if (next === ']') {
        this.pos++
        return result
      }
      if (this.pos >= this.text.length) this.fail(this.pos, 'mcp.problem.syntax-unexpected-end')
      this.fail(this.pos, 'mcp.problem.syntax-unexpected-token', { token: this.snippet(this.pos) })
    }
  }

  private parseString(): string {
    const start = this.pos
    this.pos++
    let out = ''
    while (true) {
      if (this.pos >= this.text.length) this.fail(start, 'mcp.problem.syntax-unterminated-string')
      const ch = this.text.charAt(this.pos)
      if (ch === '"') {
        this.pos++
        return out
      }
      if (ch === '\\') {
        this.pos++
        if (this.pos >= this.text.length) this.fail(start, 'mcp.problem.syntax-unterminated-string')
        const escaped = this.text.charAt(this.pos)
        switch (escaped) {
          case '"': out += '"'; this.pos++; break
          case '\\': out += '\\'; this.pos++; break
          case '/': out += '/'; this.pos++; break
          case 'b': out += '\b'; this.pos++; break
          case 'f': out += '\f'; this.pos++; break
          case 'n': out += '\n'; this.pos++; break
          case 'r': out += '\r'; this.pos++; break
          case 't': out += '\t'; this.pos++; break
          case 'u': {
            const hex = this.text.slice(this.pos + 1, this.pos + 5)
            if (!/^[0-9a-fA-F]{4}$/.test(hex)) {
              this.fail(this.pos - 1, 'mcp.problem.syntax-invalid-escape', { escape: `\\u${hex}` })
            }
            out += String.fromCharCode(parseInt(hex, 16))
            this.pos += 5
            break
          }
          default:
            this.fail(this.pos - 1, 'mcp.problem.syntax-invalid-escape', { escape: `\\${escaped}` })
        }
        continue
      }
      if (ch.charCodeAt(0) < 0x20) this.fail(this.pos, 'mcp.problem.syntax-control-char')
      out += ch
      this.pos++
    }
  }

  private parseNumber(): McpJsonValue {
    const start = this.pos
    const match = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(this.text.slice(this.pos))
    if (match === null) this.fail(start, 'mcp.problem.syntax-invalid-number', { token: this.snippet(start) })
    this.pos += match[0].length
    return Number(match[0])
  }
}

// -------------------------------------------------------- semantic checks

/**
 * Validate one JSON document as an official server row config, for save.
 *
 * @param text - the document exactly as the user wrote it.
 * @param context - the row being edited and the other rows.
 * @returns the save draft with derived secret references untied (so the official
 *   save stores them under their derived names) and the credential slots the
 *   caller must fill, or every problem found.
 */
export function validateMcpJson(text: string, context: McpSaveContext): McpJsonValidationResult {
  if (text.trim() === '') {
    return { ok: false, problems: [{ code: 'mcp.problem.json-empty', messageKey: 'mcp.problem.json-empty' }] }
  }
  if (text.length > MCP_JSON_MAX) {
    return { ok: false, problems: [{ code: 'mcp.problem.json-too-long', messageKey: 'mcp.problem.json-too-long' }] }
  }
  let parsed: McpJsonValue
  let positions: Map<string, { readonly line: number; readonly column: number }>
  try {
    const result = new JsonTextParser(text).parse()
    parsed = result.value
    positions = result.positions
  } catch (error) {
    if (error instanceof JsonSyntaxError) return { ok: false, problems: [error.problem] }
    throw error
  }
  if (!isRecord(parsed)) {
    const pos = positions.get('$')
    return {
      ok: false,
      problems: [{
        code: 'mcp.problem.json-shape',
        messageKey: 'mcp.problem.json-shape',
        path: '$',
        ...(pos === undefined ? {} : { line: pos.line, column: pos.column }),
      }],
    }
  }

  const root = parsed
  const issues: McpProblem[] = []
  const addIssue = (
    code: string,
    messageKey: McpProblemKey,
    path: string,
    args?: Record<string, string>,
  ): void => {
    const point = positions.get(path)
    issues.push({
      code,
      messageKey,
      path,
      ...(point === undefined ? {} : { line: point.line, column: point.column }),
      ...(args === undefined ? {} : { args }),
    })
  }

  const transportValue = root['transport']
  if (transportValue !== 'stdio' && transportValue !== 'streamable-http') {
    addIssue('mcp.problem.transport', 'mcp.problem.transport', formatJsonPath(['transport']))
    return { ok: false, problems: issues }
  }
  const transport: McpTransport = transportValue

  let name = ''
  if (!hasOwn(root, 'serverName')) {
    addIssue('mcp.problem.json-missing', 'mcp.problem.json-missing', formatJsonPath(['serverName']), { field: 'serverName' })
  } else {
    const nameValue = root['serverName']
    if (typeof nameValue !== 'string') {
      addIssue('mcp.problem.json-type', 'mcp.problem.json-type', formatJsonPath(['serverName']), { expected: 'string' })
    } else {
      name = nameValue
    }
  }

  const editableKeys = new Set(transport === 'stdio'
    ? ['serverName', 'transport', 'command', 'args', 'env', 'cwd']
    : ['serverName', 'transport', 'url', 'headers', 'oauth'])
  const previous = context.previous
  if (hasOwn(root, 'enabled')) addIssue('mcp.problem.enabled', 'mcp.problem.enabled', formatJsonPath(['enabled']))
  for (const key of Object.keys(root)) {
    if (editableKeys.has(key) || key === 'enabled') continue
    if (FORM_FIELD_SET.has(key)) {
      addIssue('mcp.problem.other-transport', 'mcp.problem.other-transport', formatJsonPath([key]), { transport })
    } else if (previous === undefined || !hasOwn(previous, key)) {
      addIssue('mcp.problem.preserved-new', 'mcp.problem.preserved-new', formatJsonPath([key]), { field: key })
    } else if (!deepEqualJson(root[key], previous[key])) {
      addIssue('mcp.problem.preserved-change', 'mcp.problem.preserved-change', formatJsonPath([key]), { field: key })
    }
  }
  if (previous !== undefined) {
    for (const key of Object.keys(previous)) {
      if (FORM_FIELD_SET.has(key)) continue
      if (!hasOwn(root, key)) {
        addIssue('mcp.problem.preserved-missing', 'mcp.problem.preserved-missing', formatJsonPath([key]), { field: key })
      }
    }
  }

  const checkTemplate = (value: string, path: string): void => {
    for (const occurrence of value.matchAll(SUSPECT)) {
      if (!TOKEN_EXACT.test(occurrence[0])) {
        addIssue('mcp.problem.template', 'mcp.problem.template', path, { occurrence: occurrence[0] })
      }
    }
  }

  const parseStringMap = (raw: McpJsonValue | undefined, pathPrefix: readonly string[]): Record<string, string> => {
    if (raw === undefined) return {}
    const mapPath = formatJsonPath(pathPrefix)
    if (!isRecord(raw)) {
      addIssue('mcp.problem.json-type', 'mcp.problem.json-type', mapPath, { expected: 'object' })
      return {}
    }
    const out: Record<string, string> = {}
    for (const key of Object.keys(raw)) {
      const keyPath = formatJsonPath([...pathPrefix, key])
      if (key === EXPRESSION_KEY) {
        addIssue('mcp.problem.expression', 'mcp.problem.expression', keyPath, { field: key })
        continue
      }
      const value = raw[key]
      if (typeof value !== 'string') {
        addIssue('mcp.problem.json-type', 'mcp.problem.json-type', keyPath, { expected: 'string' })
        continue
      }
      checkTemplate(value, keyPath)
      Object.defineProperty(out, key, { value, enumerable: true, writable: true, configurable: true })
    }
    return out
  }

  let draftRaw: Record<string, McpJsonValue> = { serverName: name, transport }
  let authorizationKey: string | undefined

  if (transport === 'stdio') {
    let command = ''
    if (hasOwn(root, 'command')) {
      const value = root['command']
      const path = formatJsonPath(['command'])
      if (typeof value !== 'string') addIssue('mcp.problem.json-type', 'mcp.problem.json-type', path, { expected: 'string' })
      else {
        command = value
        checkTemplate(command, path)
      }
    }
    let args: string[] = []
    if (hasOwn(root, 'args')) {
      const value = root['args']
      if (!Array.isArray(value)) {
        addIssue('mcp.problem.json-type', 'mcp.problem.json-type', formatJsonPath(['args']), { expected: 'array' })
      } else {
        value.forEach((item, index) => {
          const path = formatJsonPath(['args', index])
          if (typeof item !== 'string') {
            addIssue('mcp.problem.json-type', 'mcp.problem.json-type', path, { expected: 'string' })
            return
          }
          checkTemplate(item, path)
          args.push(item)
        })
      }
    }
    const env = hasOwn(root, 'env') ? parseStringMap(root['env'], ['env']) : {}
    let cwd = ''
    if (hasOwn(root, 'cwd')) {
      const value = root['cwd']
      const path = formatJsonPath(['cwd'])
      if (typeof value !== 'string') addIssue('mcp.problem.json-type', 'mcp.problem.json-type', path, { expected: 'string' })
      else {
        checkTemplate(value, path)
        cwd = value
      }
    }
    draftRaw = { serverName: name, transport, command, args, env, cwd }
  } else {
    let url = ''
    if (hasOwn(root, 'url')) {
      const value = root['url']
      const path = formatJsonPath(['url'])
      if (typeof value !== 'string') addIssue('mcp.problem.json-type', 'mcp.problem.json-type', path, { expected: 'string' })
      else {
        checkTemplate(value, path)
        url = value
      }
    }
    const headers = hasOwn(root, 'headers') ? parseStringMap(root['headers'], ['headers']) : {}
    authorizationKey = Object.keys(headers).find((key) => key.toLowerCase() === 'authorization')
    const previousOauth = previous !== undefined && isRecord(previous['oauth']) ? previous['oauth'] : undefined
    let oauth: Record<string, McpJsonValue> | undefined
    if (hasOwn(root, 'oauth')) {
      const rawOauth = root['oauth']
      if (!isRecord(rawOauth)) {
        addIssue('mcp.problem.json-type', 'mcp.problem.json-type', formatJsonPath(['oauth']), { expected: 'object' })
      } else {
        const built: Record<string, McpJsonValue> = {}
        for (const key of Object.keys(rawOauth)) {
          const value = rawOauth[key]
          if (value === undefined) continue
          const path = formatJsonPath(['oauth', key])
          if (key === EXPRESSION_KEY) {
            addIssue('mcp.problem.expression', 'mcp.problem.expression', path, { field: key })
            continue
          }
          if (key === 'clientId' || key === 'scope') {
            if (typeof value !== 'string') addIssue('mcp.problem.json-type', 'mcp.problem.json-type', path, { expected: 'string' })
            else setOwn(built, key, value)
            continue
          }
          if (previousOauth !== undefined && hasOwn(previousOauth, key)) {
            if (!deepEqualJson(value, previousOauth[key])) {
              addIssue('mcp.problem.preserved-change', 'mcp.problem.preserved-change', path, { field: `oauth.${key}` })
            } else {
              setOwn(built, key, cloneJsonValue(value))
            }
            continue
          }
          if (key === 'credentialKey' && previousOauth === undefined) {
            if (typeof value !== 'string') {
              addIssue('mcp.problem.json-type', 'mcp.problem.json-type', path, { expected: 'string' })
            } else if (value !== `mcp-client/${name}`) {
              addIssue('mcp.problem.oauth-key', 'mcp.problem.oauth-key', path, { key: `mcp-client/${name}` })
            } else {
              setOwn(built, key, value)
            }
            continue
          }
          addIssue('mcp.problem.oauth-field', 'mcp.problem.oauth-field', path, { field: key })
        }
        if (previousOauth !== undefined) {
          for (const key of Object.keys(previousOauth)) {
            if (key === 'clientId' || key === 'scope') continue
            if (!hasOwn(rawOauth, key)) {
              addIssue(
                'mcp.problem.preserved-missing',
                'mcp.problem.preserved-missing',
                formatJsonPath(['oauth', key]),
                { field: `oauth.${key}` },
              )
            }
          }
        }
        oauth = built
      }
    }
    if (oauth !== undefined && authorizationKey !== undefined && BEARER_VALUE.test(headers[authorizationKey] ?? '')) {
      addIssue(
        'mcp.problem.oauth-header-conflict',
        'mcp.problem.oauth-header-conflict',
        formatJsonPath(['headers', authorizationKey]),
      )
    }
    draftRaw = {
      serverName: name,
      transport,
      url,
      headers,
      ...(oauth === undefined ? {} : { oauth }),
    }
  }

  if (issues.length > 0) return { ok: false, problems: issues }

  const initialDraft = draftFromEntry(name, draftRaw)
  const saveDraft: McpServerDraft = {
    ...initialDraft,
    headers: initialDraft.headers.map((row) => ({ ...row })),
    env: initialDraft.env.map((row) => ({ ...row })),
  }
  const previousUsed = new Set(previous === undefined ? [] : entryRefs(previous))
  const slots: McpSecretSlot[] = []
  const addSlot = (slot: McpSecretSlot): void => {
    const point = positions.get(slot.path)
    slots.push({ ...slot, ...(point === undefined ? {} : { line: point.line, column: point.column }) })
  }

  const processRows = (kind: 'env' | 'header', list: 'env' | 'headers'): void => {
    const draftRows = initialDraft[list]
    saveDraft[list].forEach((saveRow, index) => {
      const row = draftRows[index]
      if (row === undefined || !row.secret) return
      const ref = row.ref
      if (ref === undefined) return
      const prefix = kind === 'env' ? 'ENV' : 'HEADER'
      const derived = credentialRef(name, `${prefix}_${row.key.trim()}`)
      const path = formatJsonPath([list, row.key])
      if (previousUsed.has(ref)) {
        addSlot({ ref, kind, key: row.key, stored: true, derived: ref === derived, path })
        return
      }
      if (ref === derived) {
        addSlot({ ref, kind, key: row.key, stored: false, derived: true, path })
        Reflect.deleteProperty(saveRow, 'ref')
        return
      }
      addIssue('mcp.problem.secret-ref-new', 'mcp.problem.secret-ref-new', path, { ref, derived })
    })
  }
  processRows('env', 'env')
  processRows('header', 'headers')

  let saveDraftWithToken = saveDraft
  if (initialDraft.auth === 'token' && initialDraft.tokenRef !== undefined) {
    const ref = initialDraft.tokenRef
    const derived = credentialRef(name, 'TOKEN')
    const path = authorizationKey === undefined
      ? formatJsonPath(['headers'])
      : formatJsonPath(['headers', authorizationKey])
    if (previousUsed.has(ref)) {
      addSlot({ ref, kind: 'token', stored: true, derived: ref === derived, path })
    } else if (ref === derived) {
      addSlot({ ref, kind: 'token', stored: false, derived: true, path })
      const { tokenRef: _tokenRef, ...rest } = saveDraft
      saveDraftWithToken = rest
    } else {
      addIssue('mcp.problem.secret-ref-new', 'mcp.problem.secret-ref-new', path, { ref, derived })
    }
  }

  if (issues.length > 0) return { ok: false, problems: issues }

  const check = validateDraftForSave(initialDraft, context)
  for (const problem of check.problems) {
    const point = problem.path === undefined ? undefined : positions.get(problem.path)
    issues.push({ ...problem, ...(point === undefined ? {} : { line: point.line, column: point.column }) })
  }
  if (issues.length > 0) return { ok: false, problems: issues }
  return {
    ok: true,
    draft: saveDraftWithToken,
    entry: entryFromDraft(saveDraftWithToken, previous ?? {}).entry,
    slots,
  }
}

/**
 * The problems of the credential values not yet provided.
 *
 * A reference the previous entry already used is optional (leaving its value
 * empty keeps the stored credential); a new reference must have a value because
 * the official save refuses a secret row without one.
 *
 * @param slots - the slots of a successful JSON validation.
 * @param values - credential values entered by the user, keyed by reference.
 * @returns the missing-value problems, empty when every required value is present.
 */
export function missingSecretProblems(
  slots: readonly McpSecretSlot[],
  values: Readonly<Record<string, string>>,
): McpProblem[] {
  const problems: McpProblem[] = []
  for (const slot of slots) {
    if (slot.stored) continue
    if ((values[slot.ref] ?? '') !== '') continue
    problems.push({
      code: 'mcp.problem.secret-value-missing',
      messageKey: 'mcp.problem.secret-value-missing',
      path: slot.path,
      ...(slot.line === undefined ? {} : { line: slot.line }),
      ...(slot.column === undefined ? {} : { column: slot.column }),
      args: { ref: slot.ref },
    })
  }
  return problems
}

/**
 * Merge the credential values into a JSON-derived draft before the official save.
 *
 * @param draft - the draft returned by {@link validateMcpJson}.
 * @param slots - its credential slots.
 * @param values - credential values entered by the user.
 * @returns the draft with each secret row's value and the token filled in.
 */
export function applySecretValues(
  draft: McpServerDraft,
  slots: readonly McpSecretSlot[],
  values: Readonly<Record<string, string>>,
): McpServerDraft {
  const valueOf = (kind: 'env' | 'header', key: string | undefined): string | undefined => {
    const slot = slots.find((item) => item.kind === kind && (item.key ?? '') === (key ?? ''))
    return slot === undefined ? undefined : (values[slot.ref] ?? '')
  }
  const tokenSlot = slots.find((item) => item.kind === 'token')
  const token = tokenSlot === undefined ? draft.token : (values[tokenSlot.ref] ?? '')
  return {
    ...draft,
    token,
    env: draft.env.map((row) => {
      const value = valueOf('env', row.key)
      if (value === undefined) return row
      const next: { key: string; value: string; secret: boolean; ref?: string } = { ...row, value }
      if (next.ref === undefined) delete next.ref
      return next
    }),
    headers: draft.headers.map((row) => {
      const value = valueOf('header', row.key)
      if (value === undefined) return row
      const next: { key: string; value: string; secret: boolean; ref?: string } = { ...row, value }
      if (next.ref === undefined) delete next.ref
      return next
    }),
  }
}

// ------------------------------------------------------ document output

function prettyJson(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`
}

/** The document a new server starts from. */
export const MCP_JSON_NEW_TEMPLATE = prettyJson({
  serverName: '',
  transport: 'streamable-http',
  url: '',
})

/** Example documents offered by the editor; each is valid as a new server. */
export const MCP_JSON_EXAMPLES: ReadonlyArray<{ readonly id: 'stdio' | 'http' | 'oauth'; readonly text: string }> = [
  {
    id: 'stdio',
    text: prettyJson({
      serverName: 'example',
      transport: 'stdio',
      command: 'npx',
      args: ['-y', 'example-mcp'],
      env: { API_KEY: '${credential:MCP_EXAMPLE_ENV_API_KEY}' },
    }),
  },
  {
    id: 'http',
    text: prettyJson({
      serverName: 'example',
      transport: 'streamable-http',
      url: 'https://mcp.example.com/mcp',
      headers: { Authorization: 'Bearer ${credential:MCP_EXAMPLE_TOKEN}' },
    }),
  },
  {
    id: 'oauth',
    text: prettyJson({
      serverName: 'example',
      transport: 'streamable-http',
      url: 'https://mcp.example.com/mcp',
      oauth: { clientId: 'example-client', scope: 'read' },
    }),
  },
]

/** Build the JSON view of a draft, keeping preserved fields from the previous entry. */
function draftToEditorObject(draft: McpServerDraft, raw: McpRawEntry | undefined): Record<string, McpJsonValue> {
  const doc: Record<string, McpJsonValue> = { serverName: draft.name, transport: draft.transport }
  if (draft.transport === 'stdio') {
    doc['command'] = draft.command
    if (draft.args.length > 0) doc['args'] = [...draft.args]
    if (draft.env.length > 0) {
      const env: Record<string, McpJsonValue> = {}
      for (const row of draft.env) {
        setOwn(env, row.key, row.secret
          ? `\${credential:${row.ref ?? credentialRef(draft.name, `ENV_${row.key.trim()}`)}}`
          : row.value)
      }
      doc['env'] = env
    }
    if (draft.cwd !== '') doc['cwd'] = draft.cwd
  } else {
    doc['url'] = draft.url
    const headers: Record<string, McpJsonValue> = {}
    for (const row of draft.headers) {
      setOwn(headers, row.key, row.secret
        ? `\${credential:${row.ref ?? credentialRef(draft.name, `HEADER_${row.key.trim()}`)}}`
        : row.value)
    }
    if (draft.auth === 'token') {
      setOwn(headers, 'Authorization', `Bearer \${credential:${draft.tokenRef ?? credentialRef(draft.name, 'TOKEN')}}`)
    }
    if (Object.keys(headers).length > 0) doc['headers'] = headers
    if (draft.auth === 'oauth') {
      const rawOauth = raw !== undefined && isRecord(raw['oauth']) ? raw['oauth'] : {}
      const oauth: Record<string, McpJsonValue> = Object.fromEntries(
        Object.keys(rawOauth).map((key) => [key, cloneJsonValue(rawOauth[key] as McpJsonValue)]),
      )
      if (draft.clientId !== '') oauth['clientId'] = draft.clientId
      else delete oauth['clientId']
      if (draft.scope !== '') oauth['scope'] = draft.scope
      else delete oauth['scope']
      doc['oauth'] = oauth
    }
  }
  if (raw !== undefined) {
    for (const key of Object.keys(raw)) {
      if (FORM_FIELD_SET.has(key)) continue
      if (hasOwn(doc, key)) continue
      setOwn(doc, key, cloneJsonValue(raw[key] as McpJsonValue))
    }
  }
  return doc
}

/**
 * The JSON text the editor shows for one existing server row.
 *
 * @param name - the server name.
 * @param raw - the row's config, when it is editable.
 * @returns pretty-printed JSON with a trailing newline; the new-server template when `raw` is absent.
 */
export function editorJsonForRow(name: string, raw: McpRawEntry | undefined): string {
  if (raw === undefined) return MCP_JSON_NEW_TEMPLATE
  return prettyJson(draftToEditorObject(draftFromEntry(name, raw), raw))
}

/**
 * The JSON text for a draft, as a form edit would be saved.
 *
 * @param draft - the draft from the form.
 * @param raw - the previous entry, whose preserved fields stay in the document.
 * @returns pretty-printed JSON with a trailing newline.
 */
export function editorJsonForDraft(draft: McpServerDraft, raw: McpRawEntry | undefined): string {
  return prettyJson(draftToEditorObject(draft, raw))
}

/**
 * Pretty-print a syntactically valid JSON text; returns undefined when it is
 * not valid JSON (semantic validity is a separate concern).
 *
 * @param text - the text to format.
 * @returns the formatted text with a trailing newline, or undefined.
 */
export function formatMcpJsonText(text: string): string | undefined {
  try {
    const result = new JsonTextParser(text).parse()
    return prettyJson(result.value)
  } catch {
    return undefined
  }
}
