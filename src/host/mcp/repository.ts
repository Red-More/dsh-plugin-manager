/**
 * Durable plugin-owned MCP repository.
 *
 * One document (`<DSH_HOME>/dsh-plugin-manager/mcp-repo.json`) holds every
 * definition this plugin manages. Enabling is expressed only by the separate
 * global/workspace config files — this document stores definitions, never an
 * enabled flag, hidden list or workspace override.
 *
 * A corrupt or oversized document degrades to an empty repository; a damaged
 * file never makes the panel unusable, and the next save rewrites it.
 *
 * @module dsh-plugin-manager/host/mcp/repository
 */

import { readFile, stat } from 'node:fs/promises'
import {
  MCP_DESCRIPTION_MAX,
  MCP_FILE_MAX,
  MCP_REPO_FORMAT_VERSION,
  isMcpName,
} from '../../shared/mcp-constants.js'
import type { McpDefinition, McpServerRecord } from '../../shared/mcp-types.js'
import { writeDocumentAtomic } from '../store/atomic.js'
import { normalizeDefinition, text } from './definition.js'

/** Readable message from an unknown thrown value. */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** True when an error is a plain ENOENT. */
function isMissing(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'ENOENT'
}

/** Collapse whitespace so a description renders on one line. */
function oneLine(value: unknown): string {
  if (typeof value !== 'string') return ''
  return value.replace(/\s+/g, ' ').trim().slice(0, MCP_DESCRIPTION_MAX)
}

/** Parse the repository document, ignoring malformed records. */
export function parseRepositoryDocument(raw: unknown): McpServerRecord[] {
  if (typeof raw !== 'object' || raw === null) return []
  const document = raw as { servers?: unknown }
  const list = Array.isArray(document.servers)
    ? document.servers
    : typeof document.servers === 'object' && document.servers !== null
      ? Object.entries(document.servers as Record<string, unknown>).map(([name, value]) => ({ name, ...(typeof value === 'object' && value !== null ? value as Record<string, unknown> : {}) }))
      : []
  const records: McpServerRecord[] = []
  const seen = new Set<string>()
  for (const entry of list) {
    if (typeof entry !== 'object' || entry === null) continue
    const record = entry as Record<string, unknown>
    const name = text(record['name'])
    if (!isMcpName(name) || seen.has(name)) continue
    const definition = normalizeDefinition(record['definition'])
    if (definition === null) continue
    seen.add(name)
    const createdAt = typeof record['createdAt'] === 'number' && Number.isFinite(record['createdAt'])
      ? record['createdAt']
      : 0
    const updatedAt = typeof record['updatedAt'] === 'number' && Number.isFinite(record['updatedAt'])
      ? record['updatedAt']
      : createdAt
    records.push({ name, definition, description: oneLine(record['description']), createdAt, updatedAt })
  }
  return records
}

/** What a save asks the repository to do. */
export interface McpRepositorySaveRequest {
  /** The previous name, when the definition is being renamed. */
  readonly original?: string
  readonly name: string
  readonly description: string
  readonly definition: McpDefinition
}

/** The outcome of a repository save. */
export type McpRepositorySaveResult =
  | { readonly ok: true; readonly record: McpServerRecord }
  | { readonly ok: false; readonly error: string }

/**
 * The plugin-owned definitions.
 *
 * @example
 * const repo = new McpRepository({ filePath: '/home/u/.dsh/dsh-plugin-manager/mcp-repo.json' })
 * await repo.load()
 * await repo.save({ name: 'demo', description: '', definition })
 */
export class McpRepository {
  readonly filePath: string | null
  private records = new Map<string, McpServerRecord>()
  private loaded = false
  private lastError: string | null = null
  /** Serializes writes so two edits cannot interleave. */
  private queue: Promise<void> = Promise.resolve()

  constructor(options: { filePath: string | null }) {
    this.filePath = options.filePath
  }

  /** The most recent load or write problem, for diagnostics. */
  get error(): string | null {
    return this.lastError
  }

  /** Read the durable document into memory. Idempotent. */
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
          this.lastError = `MCP repository is too large (${info.size} bytes)`
          return
        }
        text_ = await readFile(filePath, 'utf8')
      } catch (error) {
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
      for (const record of parseRepositoryDocument(parsed)) records.set(record.name, record)
      this.records = records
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

  /** Whether a name is taken. */
  has(name: string): boolean {
    return this.records.has(name)
  }

  /** Every definition as a name → definition map, in insertion order. */
  definitions(): Map<string, McpDefinition> {
    const map = new Map<string, McpDefinition>()
    for (const record of this.records.values()) map.set(record.name, record.definition)
    return map
  }

  /**
   * Create or replace one definition.
   *
   * A rename is expressed with `original`: the old record is dropped in the
   * same write, so a name can never be duplicated by a half-finished edit.
   */
  async save(request: McpRepositorySaveRequest): Promise<McpRepositorySaveResult> {
    let outcome: McpRepositorySaveResult = { ok: false, error: 'save did not run' }
    await this.runQueued(async () => {
      const name = request.name.trim()
      if (!isMcpName(name)) {
        outcome = { ok: false, error: 'name must match [A-Za-z0-9_-] and be at most 32 characters' }
        return
      }
      const definition = normalizeDefinition(request.definition)
      if (definition === null) {
        outcome = { ok: false, error: 'the definition is incomplete for its transport' }
        return
      }
      const original = typeof request.original === 'string' ? request.original.trim() : ''
      const existingByName = this.records.get(name)
      const previous = original === '' ? existingByName : this.records.get(original)
      if (original !== '' && previous === undefined) {
        outcome = { ok: false, error: `no such MCP server: ${original}` }
        return
      }
      // Updating by the same name (without `original`) replaces that record;
      // every other name is a collision.
      const taken = [...this.records.keys()].filter((key) => key !== previous?.name)
      if (taken.some((other) => other.toLowerCase() === name.toLowerCase())) {
        outcome = { ok: false, error: `an MCP server named '${name}' already exists` }
        return
      }
      const now = Date.now()
      const record: McpServerRecord = {
        name,
        definition,
        description: oneLine(request.description),
        createdAt: previous !== undefined && previous.createdAt > 0 ? previous.createdAt : now,
        updatedAt: now,
      }
      if (previous !== undefined) this.records.delete(original)
      this.records.set(name, record)
      await this.flush()
      outcome = { ok: true, record }
    })
    return outcome
  }

  /** Remove one definition. */
  async remove(name: string): Promise<boolean> {
    let removed = false
    await this.runQueued(async () => {
      if (!this.records.delete(name)) return
      removed = true
      await this.flush()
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
    const document = {
      version: MCP_REPO_FORMAT_VERSION,
      servers: [...this.records.values()].map((record) => ({
        name: record.name,
        description: record.description,
        definition: record.definition,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
      })),
    }
    try {
      await writeDocumentAtomic(this.filePath, `${JSON.stringify(document, null, 2)}\n`)
      this.lastError = null
    } catch (error) {
      this.lastError = messageOf(error)
      throw error
    }
  }
}
