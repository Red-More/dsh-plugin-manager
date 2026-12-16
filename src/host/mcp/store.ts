/**
 * Durable custom MCP definitions.
 *
 * One document holds every definition this plugin owns, global and per
 * workspace. It is loaded once and kept in memory, because the catalog and the
 * runtime both ask for it while assembling a payload, and every mutation is
 * written back atomically before it is acknowledged.
 *
 * A corrupt or oversized document degrades to "no definitions" rather than
 * throwing: a damaged file must never make the panel unusable, and the user can
 * still add a server afterwards.
 *
 * This store owns definitions only. Enablement is layered on the same way the
 * skill module layers it: the global switch lives on the record (`enabled`) and
 * the workspace switch lives in the shared override store under an `mcp:` key.
 *
 * @module dsh-plugin-manager/host/mcp/store
 */

import { readFile, stat } from 'node:fs/promises'
import {
  MCP_DESCRIPTION_MAX,
  MCP_FILE_MAX,
  MCP_FORMAT_VERSION,
  MCP_NAME_MAX,
  isMcpName,
} from '../../shared/mcp-constants.js'
import type {
  McpAuthMode,
  McpDefinition,
  McpKeyValue,
  McpScope,
  McpServerRecord,
  McpToolLoading,
  McpTransport,
} from '../../shared/mcp-types.js'
import { writeDocumentAtomic } from '../store/atomic.js'
import { canonicalWorkspaceRoot, canonicalWorkspaceRootSync, normalizeWorkspaceRoot } from '../store/override-store.js'

/** Shape of the durable document. */
interface StoredDocument {
  version: number
  servers: Array<{
    name: string
    definition: Record<string, unknown>
    description?: string
    scope: McpScope
    workspaceRoot?: string | null
    enabled: boolean
    createdAt?: number
    updatedAt?: number
  }>
}

/** Readable message from an unknown thrown value. */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** True when an error is a plain ENOENT. */
function isMissing(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'ENOENT'
}

/** Trim a value, or the empty string when it is not a string. */
function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

/** Collapse whitespace so a description renders on one line. */
function oneLine(value: unknown): string {
  if (typeof value !== 'string') return ''
  return value.replace(/\s+/g, ' ').trim().slice(0, MCP_DESCRIPTION_MAX)
}

/**
 * Normalize one key/value row, dropping rows with no key.
 *
 * A row marked `secret` is a **credential reference**, not a literal: the value
 * field is cleared here so no plain-text secret can ever reach `mcp.json`, no
 * matter what a client sends. The reference is built from the key alone (see
 * `runtime.valueOf`), which is why the value is meaningless for a secret row.
 *
 * @param raw - one row as the client sent it or the document stored it.
 * @returns the normalized row, or undefined when it has no key.
 */
function keyValueOf(raw: unknown): McpKeyValue | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined
  const record = raw as Record<string, unknown>
  const key = text(record['key'])
  if (key === '') return undefined
  const secret = record['secret'] === true
  return {
    key,
    value: secret ? '' : typeof record['value'] === 'string' ? record['value'] : '',
    ...(secret ? { secret: true } : {}),
  }
}

/** Normalize a list of key/value rows. */
function keyValuesOf(raw: unknown): McpKeyValue[] {
  if (!Array.isArray(raw)) return []
  const rows: McpKeyValue[] = []
  const seen = new Set<string>()
  for (const entry of raw) {
    const row = keyValueOf(entry)
    if (row === undefined) continue
    // The harness builds a map from these rows, so a duplicate key would make the
    // definition ambiguous; the first row wins instead of the last.
    if (seen.has(row.key)) continue
    seen.add(row.key)
    rows.push(row)
  }
  return rows
}

/** Normalize the argument list, dropping empty entries. */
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

/**
 * Normalize one definition, keeping only fields its transport can use.
 *
 * Fields of the other transport are deliberately dropped rather than carried
 * along: the store is what the runtime mounts, and a `command` on an http
 * definition would otherwise reach `validate` and be refused.
 *
 * @param raw - the definition as the client sent it or the document stored it.
 * @returns the normalized definition, or null when it is unusable.
 */
export function normalizeDefinition(raw: unknown): McpDefinition | null {
  if (typeof raw !== 'object' || raw === null) return null
  const record = raw as Record<string, unknown>
  if (!isTransport(record['transport'])) return null
  const toolLoading = isToolLoading(record['toolLoading']) ? record['toolLoading'] : undefined

  if (record['transport'] === 'stdio') {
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
  if (url === '') return null
  // The server side mirrors the client's check: only an http(s) endpoint is a
  // usable streamable-http target, and a value that is not a URL at all would
  // otherwise be stored and fail only when an instance tries to connect.
  if (!/^https?:\/\//i.test(url)) return null
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
  } catch {
    return null
  }
  const auth = isAuthMode(record['auth']) ? record['auth'] : 'none'
  const tokenRef = text(record['tokenRef'])
  // Token authentication needs a reference to resolve: a token mode with no
  // `tokenRef` would send an unauthenticated request and look like a mystery failure.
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

/**
 * Parse a durable document, discarding anything malformed.
 *
 * A definition whose name is illegal or whose `workspaceRoot` is missing is
 * dropped rather than repaired: guessing would either resurrect a server under a
 * name the harness cannot use, or attach it to a workspace it never belonged to.
 *
 * @param raw - the parsed JSON value.
 * @returns the records, in document order.
 */
export function parseDocument(raw: unknown): McpServerRecord[] {
  if (typeof raw !== 'object' || raw === null) return []
  const document = raw as { servers?: unknown }
  const records: McpServerRecord[] = []
  const seen = new Set<string>()
  for (const entry of Array.isArray(document.servers) ? (document.servers as unknown[]) : []) {
    if (typeof entry !== 'object' || entry === null) continue
    const record = entry as Record<string, unknown>
    const name = text(record['name'])
    if (!isMcpName(name)) continue
    if (seen.has(name)) continue
    const definition = normalizeDefinition(record['definition'])
    if (definition === null) continue
    const scope: McpScope = record['scope'] === 'workspace' ? 'workspace' : 'global'
    const workspaceRoot = text(record['workspaceRoot'])
    if (scope === 'workspace' && workspaceRoot === '') continue
    seen.add(name)
    const createdAt = typeof record['createdAt'] === 'number' && Number.isFinite(record['createdAt'])
      ? record['createdAt']
      : 0
    const updatedAt = typeof record['updatedAt'] === 'number' && Number.isFinite(record['updatedAt'])
      ? record['updatedAt']
      : createdAt
    records.push({
      name,
      definition,
      description: oneLine(record['description']),
      scope,
      workspaceRoot: scope === 'workspace' ? workspaceRoot : null,
      enabled: record['enabled'] !== false,
      createdAt,
      updatedAt,
    })
  }
  return records
}

/** What a save asks the store to do. */
export interface McpSaveRequest {
  /** The previous name, when the definition is being renamed. */
  readonly original?: string
  readonly name: string
  readonly description: string
  readonly definition: McpDefinition
  readonly scope: McpScope
  /** The workspace the definition belongs to; required for a workspace scope. */
  readonly workspaceRoot?: string
  /** The global layer for a brand-new definition; defaults to on. */
  readonly enabled?: boolean
}

/** The outcome of a save. */
export type McpSaveResult =
  | { readonly ok: true; readonly record: McpServerRecord }
  | { readonly ok: false; readonly error: string }

/**
 * Definitions this plugin owns.
 *
 * @example
 * const store = new McpStore({ filePath: '/home/u/.dsh/dsh-plugin-manager/mcp.json' })
 * await store.load()
 * await store.save({ name: 'codegraph', definition, description: '', scope: 'global' })
 */
export class McpStore {
  readonly filePath: string | null
  private records = new Map<string, McpServerRecord>()
  /** Canonical spellings, so a lookup never has to resolve a path twice. */
  private workspaceKeys = new Map<string, string>()
  private loaded = false
  private lastError: string | null = null
  /** Serializes writes so two edits cannot interleave. */
  private queue: Promise<void> = Promise.resolve()

  /**
   * @param options.filePath - where the document lives; null keeps it memory-only.
   */
  constructor(options: { filePath: string | null }) {
    this.filePath = options.filePath
  }

  /** The most recent load or write problem, for diagnostics. */
  get error(): string | null {
    return this.lastError
  }

  /**
   * Read the durable document into memory. Idempotent.
   *
   * The read runs inside the same serialized chain as writes, and the in-memory
   * view is only cleared once the document has actually been parsed. A purge
   * racing startup therefore cannot see a half-loaded map and flush it back to
   * disk; it waits its turn behind the load.
   */
  async load(): Promise<void> {
    if (this.loaded) return
    this.loaded = true
    const filePath = this.filePath
    if (filePath === null) return

    await this.runQueued(async () => {
      let text_: string
      try {
        const info = await stat(filePath)
        if (info.size > MCP_FILE_MAX) {
          this.lastError = `mcp file is too large (${info.size} bytes)`
          return
        }
        text_ = await readFile(filePath, 'utf8')
      } catch (error) {
        // A missing file is the normal first-run state.
        if (isMissing(error)) return
        this.lastError = messageOf(error)
        return
      }

      let parsed: unknown
      try {
        parsed = JSON.parse(text_)
      } catch (error) {
        this.lastError = messageOf(error)
        return
      }

      const records = new Map<string, McpServerRecord>()
      const keys = new Map<string, string>()
      for (const record of parseDocument(parsed)) {
        // Two spellings of one directory must address one definition, so the key
        // is canonicalized here exactly like an override key.
        const scopeRoot = record.workspaceRoot === null ? null : await canonicalWorkspaceRoot(record.workspaceRoot)
        records.set(record.name, scopeRoot === record.workspaceRoot ? record : { ...record, workspaceRoot: scopeRoot })
        if (scopeRoot !== null) keys.set(normalizeWorkspaceRoot(record.workspaceRoot ?? ''), scopeRoot)
      }
      // Replace only after the whole document was read: a failure above leaves
      // the previous in-memory view untouched.
      this.records = records
      this.workspaceKeys = keys
    })
  }

  /** Every definition, in insertion order. */
  all(): readonly McpServerRecord[] {
    return [...this.records.values()]
  }

  /** One definition by name. */
  get(name: string): McpServerRecord | undefined {
    return this.records.get(name)
  }

  /** Whether a name is already taken. */
  has(name: string): boolean {
    return this.records.has(name)
  }

  /** The definitions that belong to one workspace, canonicalized. */
  forWorkspace(workspaceRoot: string): McpServerRecord[] {
    const wanted = this.canonicalOf(workspaceRoot)
    const result: McpServerRecord[] = []
    for (const record of this.records.values()) {
      if (record.workspaceRoot === null) continue
      if (canonicalWorkspaceRootSync(record.workspaceRoot) !== wanted) continue
      result.push(record)
    }
    return result
  }

  /** The global definitions. */
  globals(): McpServerRecord[] {
    const result: McpServerRecord[] = []
    for (const record of this.records.values()) {
      if (record.scope !== 'global') continue
      result.push(record)
    }
    return result
  }

  /**
   * The canonical key for a workspace spelling.
   *
   * Falls back to the synchronous canonical (symlink-resolving) form when the
   * spelling has not been seen before, so a lookup through a junction or symlink
   * matches a definition stored under the canonical root.
   */
  private canonicalOf(workspaceRoot: string): string {
    const base = normalizeWorkspaceRoot(workspaceRoot)
    const known = this.workspaceKeys.get(base)
    if (known !== undefined) return known
    const canonical = canonicalWorkspaceRootSync(workspaceRoot)
    this.workspaceKeys.set(base, canonical)
    return canonical
  }

  /** Every recorded name except one, for the uniqueness check. */
  private namesOtherThan(original: string): string[] {
    return [...this.records.keys()].filter((name) => name !== original)
  }

  /**
   * Create or replace one definition.
   *
   * A rename is expressed with `original`: the old record is dropped in the same
   * write, so a name can never be duplicated by a half-finished edit.
   *
   * @param request - the definition to store.
   * @returns the stored record, or the reason it was refused.
   */
  async save(request: McpSaveRequest): Promise<McpSaveResult> {
    let outcome: McpSaveResult = { ok: false, error: 'save did not run' }
    await this.runQueued(async () => {
      const name = request.name.trim()
      if (!isMcpName(name)) return
      if (name.length > MCP_NAME_MAX) return
      const definition = normalizeDefinition(request.definition)
      if (definition === null) return

      const original = typeof request.original === 'string' ? request.original.trim() : ''
      // Names are unique both exactly and case-insensitively: the harness
      // namespace is case-sensitive, but two names differing only in case are
      // indistinguishable to a user reading a list, so the same rule the client
      // enforces applies here. A definition renaming itself is excluded.
      if (this.namesOtherThan(original).some((taken) => taken.toLowerCase() === name.toLowerCase())) {
        outcome = { ok: false, error: `an MCP server named '${name}' already exists` }
        return
      }

      let workspaceRoot: string | null = null
      if (request.scope === 'workspace') {
        const raw = request.workspaceRoot ?? ''
        if (raw === '') {
          outcome = { ok: false, error: 'a workspace-scoped server needs a workspace' }
          return
        }
        workspaceRoot = await canonicalWorkspaceRoot(raw)
        this.workspaceKeys.set(normalizeWorkspaceRoot(raw), workspaceRoot)
      }

      const previous = original === '' ? undefined : this.records.get(original)
      const now = Date.now()
      const record: McpServerRecord = {
        name,
        definition,
        description: oneLine(request.description),
        scope: request.scope,
        workspaceRoot,
        // Editing keeps the switch the user last set; a new definition defaults on,
        // which is what "I just added this, please use it" means.
        enabled: previous?.enabled ?? request.enabled !== false,
        createdAt: previous?.createdAt !== undefined && previous.createdAt > 0 ? previous.createdAt : now,
        updatedAt: now,
      }

      if (previous !== undefined) this.records.delete(original)
      this.records.set(name, record)
      await this.flush()
      outcome = { ok: true, record }
    })
    return outcome
  }

  /**
   * Remove one definition.
   *
   * @param name - the server to forget.
   * @returns whether a record was removed.
   */
  async remove(name: string): Promise<boolean> {
    let removed = false
    await this.runQueued(async () => {
      if (!this.records.delete(name)) return
      removed = true
      await this.flush()
    })
    return removed
  }

  /**
   * Set the global layer of one definition.
   *
   * @param name - the server to switch.
   * @param enabled - whether the definition is mounted at all.
   * @returns whether a record was changed.
   */
  async setEnabled(name: string, enabled: boolean): Promise<boolean> {
    let changed = false
    await this.runQueued(async () => {
      const record = this.records.get(name)
      if (record === undefined || record.enabled === enabled) return
      this.records.set(name, { ...record, enabled, updatedAt: Date.now() })
      changed = true
      await this.flush()
    })
    return changed
  }

  /**
   * Drop every definition that belonged to one workspace.
   *
   * This is what the lifecycle calls when a retained configuration is purged, so a
   * removed workspace leaves nothing behind.
   *
   * @param workspaceRoot - the workspace to forget.
   * @returns how many definitions were removed.
   */
  async deleteWorkspace(workspaceRoot: string): Promise<number> {
    let removed = 0
    await this.runQueued(async () => {
      const wanted = this.canonicalOf(workspaceRoot)
      for (const [name, record] of [...this.records]) {
        if (record.workspaceRoot === null) continue
        if (canonicalWorkspaceRootSync(record.workspaceRoot) !== wanted) continue
        this.records.delete(name)
        removed += 1
      }
      if (removed > 0) await this.flush()
    })
    return removed
  }

  /** Run one mutation inside the serialized write chain. */
  private async runQueued(run: () => Promise<void>): Promise<void> {
    const next = this.queue.then(run, run)
    this.queue = next.then(
      () => undefined,
      () => undefined,
    )
    await next
  }

  /** Write the current view to disk atomically. */
  private async flush(): Promise<void> {
    if (this.filePath === null) return
    const document: StoredDocument = {
      version: MCP_FORMAT_VERSION,
      servers: [...this.records.values()].map((record) => ({
        name: record.name,
        definition: record.definition as unknown as Record<string, unknown>,
        ...(record.description !== '' ? { description: record.description } : {}),
        scope: record.scope,
        ...(record.workspaceRoot !== null ? { workspaceRoot: record.workspaceRoot } : {}),
        enabled: record.enabled,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
      })),
    }
    await writeDocumentAtomic(this.filePath, `${JSON.stringify(document, null, 2)}\n`)
  }
}
