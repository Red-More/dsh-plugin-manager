/**
 * Durable logical global enablement for MCP servers.
 *
 * The official Connectors row switch is also the mount control for the official
 * MCP manager, so it cannot represent "disabled for every workspace, yet kept
 * running for one workspace that enables the server". That logical global state
 * lives here instead: one file beside `overrides.json`, a name → boolean map.
 * The workspace overrides remain in the shared override store under
 * `mcp:<serverName>`.
 *
 * This file stores enablement intent only, never a server definition or a
 * credential. A missing, oversized or corrupt document degrades to "no stored
 * intent", which makes the Host fall back to the official row state.
 *
 * @module dsh-plugin-manager/host/store/mcp-global-store
 */

import { readFile, stat } from 'node:fs/promises'
import { isMcpServerName } from '../../shared/mcp-constants.js'
import { writeDocumentAtomic } from './atomic.js'

/** Documents larger than this are refused rather than parsed. */
const MAX_FILE_BYTES = 256 * 1024

/** Version of the on-disk document. */
const FORMAT_VERSION = 1

/** Readable message from an unknown thrown value. */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** True when an error is a plain ENOENT. */
function isMissing(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'ENOENT'
}

/** Parse a durable document, discarding anything malformed. */
function parseDocument(text: string): Map<string, boolean> {
  const out = new Map<string, boolean>()
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return out
  }
  if (typeof parsed !== 'object' || parsed === null) return out
  const servers = (parsed as { servers?: unknown }).servers
  if (typeof servers !== 'object' || servers === null || Array.isArray(servers)) return out
  for (const [name, value] of Object.entries(servers as Record<string, unknown>)) {
    if (!isMcpServerName(name) || typeof value !== 'boolean') continue
    out.set(name, value)
  }
  return out
}

/**
 * Logical global enablement by MCP server name.
 *
 * @example
 * const globals = new McpGlobalStore({ filePath: '/home/u/.dsh/dsh-plugin-manager/mcp-global.json' })
 * await globals.load()
 * await globals.set('github', false)
 */
export class McpGlobalStore {
  readonly filePath: string | null
  private readonly values = new Map<string, boolean>()
  private loaded = false
  private lastError: string | null = null
  /** Serializes writes so two toggles cannot interleave. */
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
   * @returns resolves when the in-memory view matches disk (or an empty view on failure).
   */
  async load(): Promise<void> {
    if (this.loaded) return
    this.loaded = true
    if (this.filePath === null) return

    let text: string
    try {
      const info = await stat(this.filePath)
      if (info.size > MAX_FILE_BYTES) {
        this.lastError = `MCP global state file is too large (${info.size} bytes)`
        return
      }
      text = await readFile(this.filePath, 'utf8')
    } catch (error) {
      // A missing file is the normal first-run state.
      if (isMissing(error)) return
      this.lastError = messageOf(error)
      return
    }
    this.values.clear()
    for (const [name, value] of parseDocument(text)) this.values.set(name, value)
  }

  /** The stored logical global state, or undefined when none was recorded. */
  get(name: string): boolean | undefined {
    return this.values.get(name)
  }

  /** Every server with a stored logical global state. */
  names(): string[] {
    return [...this.values.keys()]
  }

  /** All stored logical global states, for diagnostics and the routes. */
  all(): Readonly<Record<string, boolean>> {
    return Object.fromEntries(this.values)
  }

  /**
   * Record a logical global state only when none is stored yet.
   *
   * @param name - the MCP server name.
   * @param enabled - the default derived from the official row.
   */
  async ensure(name: string, enabled: boolean): Promise<void> {
    await this.runQueued(async () => {
      if (this.values.has(name)) return
      this.values.set(name, enabled)
      await this.flush()
    })
  }

  /** Store one server's logical global state. */
  async set(name: string, enabled: boolean): Promise<void> {
    await this.runQueued(async () => {
      if (this.values.get(name) === enabled) return
      this.values.set(name, enabled)
      await this.flush()
    })
  }

  /** Forget one server's logical global state (the server row was removed). */
  async remove(name: string): Promise<void> {
    await this.runQueued(async () => {
      if (!this.values.delete(name)) return
      await this.flush()
    })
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
    const document = { version: FORMAT_VERSION, servers: Object.fromEntries(this.values) }
    await writeDocumentAtomic(this.filePath, `${JSON.stringify(document, null, 2)}\n`)
  }
}
