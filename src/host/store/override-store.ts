/**
 * Durable per-workspace enablement overrides.
 *
 * The store answers one question fast and synchronously — "what is this skill's
 * override in this workspace?" — because the skill provider calls it while
 * building a catalog. Durable state therefore lives in memory and is loaded once,
 * with every mutation written back atomically.
 *
 * A corrupt or oversized document degrades to "no overrides" rather than
 * throwing: a damaged file must never make the plugin unusable.
 *
 * @module dsh-plugin-manager/host/store/override-store
 */

import { mkdir, open, readFile, rename, stat, unlink } from 'node:fs/promises'
import path from 'node:path'
import { isSkillSource, type OverrideMemory, type OverrideRecord, type OverrideValue } from '../../shared/types.js'

/** Version of the on-disk document. */
const FORMAT_VERSION = 1

/** Documents larger than this are refused rather than parsed. */
const MAX_FILE_BYTES = 4 * 1024 * 1024

/** Shape of the durable document. */
interface StoredDocument {
  version: number
  overrides: Array<{
    workspaceRoot: string
    name: string
    value: string
    description?: string
    whenToUse?: string
    provider?: string
    path?: string
    source?: string
  }>
}

/** Drop undefined members so the document stays tidy. */
function memoryOf(record: OverrideRecord): Record<string, string> {
  const out: Record<string, string> = {}
  if (typeof record.description === 'string' && record.description !== '') out['description'] = record.description
  if (typeof record.whenToUse === 'string' && record.whenToUse !== '') out['whenToUse'] = record.whenToUse
  if (typeof record.provider === 'string' && record.provider !== '') out['provider'] = record.provider
  if (typeof record.path === 'string' && record.path !== '') out['path'] = record.path
  if (isSkillSource(record.source)) out['source'] = record.source
  return out
}

/**
 * Normalize a workspace root for comparison. Windows paths are case-insensitive
 * and separators differ, so both are unified before a lookup.
 *
 * @param workspaceRoot - the raw path.
 * @returns a comparable key.
 */
export function normalizeWorkspaceRoot(workspaceRoot: unknown): string {
  if (typeof workspaceRoot !== 'string') return ''
  const trimmed = workspaceRoot.trim()
  if (trimmed === '') return ''
  let resolved: string
  try {
    resolved = path.resolve(trimmed)
  } catch {
    resolved = trimmed
  }
  const unified = resolved.replace(/\\/g, '/').replace(/\/+$/, '')
  return process.platform === 'win32' ? unified.toLowerCase() : unified
}

/** Map key for one (workspace, skill) pair. */
function recordKey(workspaceRoot: string, name: string): string {
  return `${normalizeWorkspaceRoot(workspaceRoot)}\u0000${name}`
}

/**
 * Enablement overrides keyed by workspace and skill name.
 *
 * @example
 * const store = new OverrideStore({ filePath: '/home/u/.dsh/dsh-plugin-manager/overrides.json' })
 * await store.load()
 * await store.set('/work/app', 'figma', 'disabled')
 */
export class OverrideStore {
  readonly filePath: string | null
  private readonly records = new Map<string, OverrideRecord>()
  private loaded = false
  private lastError: string | null = null
  /** Serializes writes so two concurrent toggles cannot interleave. */
  private queue: Promise<void> = Promise.resolve()

  /**
   * @param options.filePath - where the durable document lives; null keeps it memory-only.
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
        this.lastError = `overrides file is too large (${info.size} bytes)`
        return
      }
      text = await readFile(this.filePath, 'utf8')
    } catch (error) {
      // A missing file is the normal first-run state.
      if (isMissing(error)) return
      this.lastError = messageOf(error)
      return
    }

    this.records.clear()
    for (const record of parseDocument(text)) {
      this.records.set(recordKey(record.workspaceRoot, record.name), record)
    }
  }

  /**
   * Read one override.
   *
   * @param workspaceRoot - the workspace in view.
   * @param name - the skill name.
   * @returns the override value, or undefined when none is recorded.
   */
  get(workspaceRoot: string, name: string): Exclude<OverrideValue, 'default'> | undefined {
    return this.records.get(recordKey(workspaceRoot, name))?.value
  }

  /**
   * Record, change or clear one override.
   *
   * @param workspaceRoot - the workspace the override belongs to.
   * @param name - the skill name.
   * @param value - `default` clears the record; both directions are idempotent.
   */
  async set(
    workspaceRoot: string,
    name: string,
    value: OverrideValue,
    memory: OverrideMemory = {},
  ): Promise<void> {
    const run = async (): Promise<void> => {
      const key = recordKey(workspaceRoot, name)
      if (value === 'default') {
        if (!this.records.delete(key)) return
      } else {
        const existing = this.records.get(key)
        if (existing !== undefined && existing.value === value) {
          // Same value, but freshly supplied metadata may be richer.
          const merged: OverrideRecord = { ...existing, ...withoutUndefined(memory) }
          if (JSON.stringify(merged) === JSON.stringify(existing)) return
          this.records.set(key, merged)
          await this.flush()
          return
        }
        this.records.set(key, {
          workspaceRoot: path.resolve(workspaceRoot),
          name,
          value,
          ...withoutUndefined(memory),
        })
      }
      await this.flush()
    }
    const next = this.queue.then(run, run)
    // Keep the chain alive even when this write failed.
    this.queue = next.then(() => undefined, () => undefined)
    return next
  }

  /**
   * Full override records for one workspace, including the remembered metadata
   * the catalog needs to rebuild a row that its own override has hidden.
   *
   * @param workspaceRoot - the workspace to filter by.
   * @returns the matching records, empty when nothing is recorded.
   */
  recordsFor(workspaceRoot: string): OverrideRecord[] {
    const wanted = normalizeWorkspaceRoot(workspaceRoot)
    const result: OverrideRecord[] = []
    for (const record of this.records.values()) {
      if (normalizeWorkspaceRoot(record.workspaceRoot) !== wanted) continue
      result.push(record)
    }
    return result
  }

  /**
   * Every override, for diagnostics and the provider.
   *
   * @returns the recorded overrides in insertion order.
   */
  all(): readonly OverrideRecord[] {
    return [...this.records.values()]
  }

  /**
   * Overrides that apply to one workspace.
   *
   * @param workspaceRoot - the workspace to filter by.
   * @returns a name → value map, empty when nothing is recorded.
   */
  entriesFor(workspaceRoot: string): Map<string, Exclude<OverrideValue, 'default'>> {
    const wanted = normalizeWorkspaceRoot(workspaceRoot)
    const result = new Map<string, Exclude<OverrideValue, 'default'>>()
    for (const record of this.records.values()) {
      if (normalizeWorkspaceRoot(record.workspaceRoot) !== wanted) continue
      result.set(record.name, record.value)
    }
    return result
  }

  /** Write the current view to disk atomically: temp file, fsync, rename. */
  private async flush(): Promise<void> {
    if (this.filePath === null) return
    const document: StoredDocument = {
      version: FORMAT_VERSION,
      overrides: [...this.records.values()].map((record) => ({
        workspaceRoot: record.workspaceRoot,
        name: record.name,
        value: record.value,
        ...memoryOf(record),
      })),
    }
    const payload = `${JSON.stringify(document, null, 2)}\n`
    const directory = path.dirname(this.filePath)
    await mkdir(directory, { recursive: true })

    const temp = `${this.filePath}.${process.pid}.${Date.now()}.tmp`
    const handle = await open(temp, 'w')
    try {
      await handle.writeFile(payload, 'utf8')
      await handle.sync()
    } finally {
      await handle.close()
    }
    try {
      await rename(temp, this.filePath)
    } catch (error) {
      await unlink(temp).catch(() => undefined)
      throw error
    }
  }
}

/** Parse a durable document, discarding anything malformed. */
function parseDocument(text: string): OverrideRecord[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return []
  }
  if (typeof parsed !== 'object' || parsed === null) return []
  const overrides = (parsed as { overrides?: unknown }).overrides
  if (!Array.isArray(overrides)) return []

  const records: OverrideRecord[] = []
  for (const entry of overrides as unknown[]) {
    if (typeof entry !== 'object' || entry === null) continue
    const {
      workspaceRoot,
      name,
      value,
      description,
      whenToUse,
      provider,
      path: skillPath,
      source,
    } = entry as Record<string, unknown>
    if (typeof workspaceRoot !== 'string' || workspaceRoot === '') continue
    if (typeof name !== 'string' || name === '') continue
    if (value !== 'enabled' && value !== 'disabled') continue
    records.push({
      workspaceRoot,
      name,
      value,
      ...(typeof description === 'string' && description !== '' ? { description } : {}),
      ...(typeof whenToUse === 'string' && whenToUse !== '' ? { whenToUse } : {}),
      ...(typeof provider === 'string' && provider !== '' ? { provider } : {}),
      ...(typeof skillPath === 'string' && skillPath !== '' ? { path: skillPath } : {}),
      ...(isSkillSource(source) ? { source } : {}),
    })
  }
  return records
}

/** Strip explicit undefined members so a spread cannot erase a known value. */
function withoutUndefined(memory: OverrideMemory): OverrideMemory {
  const out: Record<string, string> = {}
  if (typeof memory.description === 'string' && memory.description !== '') out['description'] = memory.description
  if (typeof memory.whenToUse === 'string' && memory.whenToUse !== '') out['whenToUse'] = memory.whenToUse
  if (typeof memory.provider === 'string' && memory.provider !== '') out['provider'] = memory.provider
  if (typeof memory.path === 'string' && memory.path !== '') out['path'] = memory.path
  if (isSkillSource(memory.source)) out['source'] = memory.source
  return out as OverrideMemory
}

/** True when an error is a plain ENOENT. */
function isMissing(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'ENOENT'
}

/** Readable message from an unknown thrown value. */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
