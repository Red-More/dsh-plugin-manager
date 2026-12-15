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

import { readFile, realpath, stat } from 'node:fs/promises'
import { realpathSync } from 'node:fs'
import path from 'node:path'
import { isSkillSource, type OverrideMemory, type OverrideRecord, type OverrideValue } from '../../shared/types.js'
import { writeDocumentAtomic } from './atomic.js'

/**
 * Version of the on-disk document.
 *
 * v2 adds `roots`: the workspace-level bookkeeping that decides whether an
 * override is active, retired or waiting for a restore decision. A v1 document
 * still loads; its roots are re-registered on the next reconciliation.
 */
const FORMAT_VERSION = 2

/** Workspace-level bookkeeping stored beside the overrides. */
export interface RootRecord {
  /** The workspace root, as it was first recorded. */
  readonly root: string
  /**
   * The registry id this root was last registered under.
   *
   * Deleting a workspace and re-creating it at the same path produces a new id.
   * Comparing ids is therefore how re-registration is detected even when no
   * reconciliation pass ever observed the directory as absent.
   */
  readonly workspaceId?: string
  /** The GUI title at the last reconciliation. */
  readonly title?: string
  /** When the root was first (or last) seen in the workspace registry. */
  readonly registeredAt?: number
  /** When the root disappeared from the registry; the retention clock. */
  readonly retiredAt?: number
  /** When the user was last asked whether to restore. */
  readonly promptedAt?: number
}

/** A root patch; a null member clears the field. */
export interface RootPatch {
  readonly workspaceId?: string | null
  readonly title?: string | null
  readonly registeredAt?: number | null
  readonly retiredAt?: number | null
  readonly promptedAt?: number | null
}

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
  roots?: Array<{
    root: string
    workspaceId?: string
    title?: string
    registeredAt?: number
    retiredAt?: number
    promptedAt?: number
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

/**
 * Resolve a workspace root through symlinks, then normalize it.
 *
 * Two spellings of the same directory — a junction, a symlinked parent, a
 * different case — are the same workspace, so override keys are built from this
 * canonical form. A path that does not exist (or cannot be resolved) falls back
 * to the literal normalization, which keeps "workspace directory was deleted"
 * cases keyed exactly as they were written.
 *
 * @param workspaceRoot - a user-supplied or registry-provided path.
 * @returns the comparison key shared by every spelling of that directory.
 */
export async function canonicalWorkspaceRoot(workspaceRoot: string): Promise<string> {
  try {
    return normalizeWorkspaceRoot(await realpath(path.resolve(workspaceRoot)))
  } catch {
    return normalizeWorkspaceRoot(workspaceRoot)
  }
}

/**
 * Synchronous canonical root, for comparison paths that cannot await.
 *
 * The runtime's visibility computation is synchronous, so it cannot call
 * {@link canonicalWorkspaceRoot}; this resolves the same canonical spelling with
 * the native `realpathSync`. `realpathSync.native` is required rather than the
 * JavaScript implementation: on Windows the JS version leaves a junction's own
 * path untouched while the async `realpath` (and the native sync call) resolves
 * it to the target directory, which would make store keys and visibility
 * comparisons disagree for the same workspace. Without it a workspace spelling
 * through a symlink/junction would compare unequal on the runtime side while
 * equal on the store side, hiding a definition from its own workspace or
 * exposing it in another.
 *
 * @param workspaceRoot - a user-supplied or registry-provided path.
 * @returns the comparison key shared by every spelling of that directory.
 */
export function canonicalWorkspaceRootSync(workspaceRoot: string): string {
  try {
    return normalizeWorkspaceRoot(realpathSync.native(path.resolve(workspaceRoot)))
  } catch {
    return normalizeWorkspaceRoot(workspaceRoot)
  }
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
  /** Workspace-level bookkeeping, keyed by the normalized root. */
  private readonly rootRecords = new Map<string, RootRecord>()
  /**
   * Spellings that resolved to a canonical root.
   *
   * The lookup path is synchronous, so the async resolution happens on load and
   * on every write, and the answer is remembered here; a fresh spelling only
   * needs one async entry point (catalog build, provider list, route write) to be
   * recognized afterwards.
   */
  private readonly aliases = new Map<string, string>()
  /** Entries that load collapsed because they described the same override. */
  private collapsedCount = 0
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
   * How many duplicate entries the last load collapsed.
   *
   * The map key normalizes the workspace root, so two entries written with
   * different spellings become one; tracking the difference surfaces that in the
   * cleanup report instead of silently discarding the data.
   */
  get collapsed(): number {
    return this.collapsedCount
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

    const parsed = parseDocument(text)
    this.records.clear()
    this.aliases.clear()

    /** Canonical key for a recorded root, remembering the spelling. */
    const canonicalOf = async (root: string): Promise<string> => {
      const base = normalizeWorkspaceRoot(root)
      const known = this.aliases.get(base)
      if (known !== undefined) return known
      const canonical = await canonicalWorkspaceRoot(root)
      this.aliases.set(base, canonical)
      return canonical
    }

    for (const record of parsed.records) {
      const canonical = await canonicalOf(record.workspaceRoot)
      this.records.set(recordKey(canonical, record.name), record)
    }
    this.collapsedCount = Math.max(0, parsed.records.length - this.records.size)

    this.rootRecords.clear()
    for (const root of parsed.roots) {
      const canonical = await canonicalOf(root.root)
      // Metadata without overrides has nothing to retain; drop it so a cleared
      // workspace never leaves a tombstone behind.
      if (!this.hasRecordsFor(canonical)) continue
      const existing = this.rootRecords.get(canonical)
      this.rootRecords.set(canonical, existing === undefined ? root : mergeRoots(existing, root))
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
    return this.records.get(recordKey(this.keyFor(workspaceRoot), name))?.value
  }

  /**
   * Canonical key for a spelling, when one has already been resolved.
   *
   * Falls back to the synchronous canonical (symlink-resolving) form so a lookup
   * through a junction or symlink spelling that has not been seen before still
   * matches a record written under the canonical spelling. Remembering the answer
   * keeps later synchronous lookups cheap.
   */
  private keyFor(workspaceRoot: string): string {
    const base = normalizeWorkspaceRoot(workspaceRoot)
    const known = this.aliases.get(base)
    if (known !== undefined) return known
    const canonical = canonicalWorkspaceRootSync(workspaceRoot)
    this.aliases.set(base, canonical)
    return canonical
  }

  /**
   * Resolve a spelling to its canonical key and remember the mapping.
   *
   * @param workspaceRoot - the spelling to resolve.
   */
  private async canonicalKey(workspaceRoot: string): Promise<string> {
    const base = normalizeWorkspaceRoot(workspaceRoot)
    const known = this.aliases.get(base)
    if (known !== undefined) return known
    const canonical = await canonicalWorkspaceRoot(workspaceRoot)
    this.aliases.set(base, canonical)
    return canonical
  }

  /**
   * Remove one override record without touching the workspace's root bookkeeping.
   *
   * `set(..., 'default')` drops the root record when the last override goes, which
   * is right for an explicit user clear but wrong for a cleanup that is only
   * removing one module's record: deleting an MCP definition must not erase a
   * workspace's retirement clock or a pending restore question for its skills.
   *
   * @param workspaceRoot - the workspace the override belongs to.
   * @param name - the override record name to remove.
   * @returns whether a record was removed.
   */
  async removeRecord(workspaceRoot: string, name: string): Promise<boolean> {
    let removed = false
    await this.runQueued(async () => {
      const key = await this.canonicalKey(workspaceRoot)
      if (!this.records.delete(recordKey(key, name))) return
      removed = true
      await this.flush()
    })
    return removed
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
      const canonical = await this.canonicalKey(workspaceRoot)
      const key = recordKey(canonical, name)
      if (value === 'default') {
        if (!this.records.delete(key)) return
        if (!this.hasRecordsFor(canonical)) this.rootRecords.delete(canonical)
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
          // The key is canonical; the stored spelling stays human-readable.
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
    const wanted = this.keyFor(workspaceRoot)
    const result: OverrideRecord[] = []
    for (const record of this.records.values()) {
      if (this.keyFor(record.workspaceRoot) !== wanted) continue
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
   * Move one override from an old name to a new name in the same workspace.
   *
   * Used when a definition is renamed: its workspace switch belongs to the
   * definition, not to the spelling of its name, so the new name must inherit it
   * and the old key must not linger for a later server that reuses the old name.
   * An absent old record is a no-op; a record already present at the new key is
   * kept untouched.
   *
   * @param workspaceRoot - the workspace the override belongs to.
   * @param from - the old override record name.
   * @param to - the new override record name.
   */
  async renameKey(workspaceRoot: string, from: string, to: string): Promise<void> {
    await this.runQueued(async () => {
      if (from === to) return
      const key = await this.canonicalKey(workspaceRoot)
      const fromKey = recordKey(key, from)
      const toKey = recordKey(key, to)
      const record = this.records.get(fromKey)
      if (record === undefined) return
      if (!this.records.has(toKey)) this.records.set(toKey, { ...record, name: to })
      this.records.delete(fromKey)
      await this.flush()
    })
  }

  /** Every root with recorded bookkeeping. */
  roots(): RootRecord[] {
    return [...this.rootRecords.values()]
  }

  /** The bookkeeping for one workspace, when it has any. */
  rootOf(workspaceRoot: string): RootRecord | undefined {
    return this.rootRecords.get(this.keyFor(workspaceRoot))
  }

  /**
   * Change one root's bookkeeping and persist it.
   *
   * @param workspaceRoot - the workspace the record belongs to.
   * @param patch - fields to set; a null member clears the field.
   */
  async updateRoot(workspaceRoot: string, patch: RootPatch): Promise<void> {
    await this.runQueued(async () => {
      const key = await this.canonicalKey(workspaceRoot)
      const current = this.rootRecords.get(key)
      const base: RootRecord = current ?? { root: path.resolve(workspaceRoot) }
      const next = applyRootPatch(base, patch)
      if (current !== undefined && JSON.stringify(next) === JSON.stringify(current)) return
      this.rootRecords.set(key, next)
      await this.flush()
    })
  }

  /**
   * Drop one workspace's overrides and bookkeeping.
   *
   * @param workspaceRoot - the workspace to forget.
   */
  async deleteRoot(workspaceRoot: string): Promise<void> {
    await this.runQueued(async () => {
      const wanted = await this.canonicalKey(workspaceRoot)
      let changed = false
      for (const [key, record] of [...this.records]) {
        if (this.keyFor(record.workspaceRoot) !== wanted) continue
        this.records.delete(key)
        changed = true
      }
      if (this.rootRecords.delete(wanted)) changed = true
      if (changed) await this.flush()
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

  /** Whether any override is recorded for a root. */
  private hasRecordsFor(workspaceRoot: string): boolean {
    const wanted = this.keyFor(workspaceRoot)
    for (const record of this.records.values()) {
      if (this.keyFor(record.workspaceRoot) === wanted) return true
    }
    return false
  }

  /**
   * Overrides that apply to one workspace.
   *
   * @param workspaceRoot - the workspace to filter by.
   * @returns a name → value map, empty when nothing is recorded.
   */
  entriesFor(workspaceRoot: string): Map<string, Exclude<OverrideValue, 'default'>> {
    const wanted = this.keyFor(workspaceRoot)
    const result = new Map<string, Exclude<OverrideValue, 'default'>>()
    for (const record of this.records.values()) {
      if (this.keyFor(record.workspaceRoot) !== wanted) continue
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
      roots: [...this.rootRecords.values()],
    }
    const payload = `${JSON.stringify(document, null, 2)}\n`
    await writeDocumentAtomic(this.filePath, payload)
  }
}

/** What a durable document yields. */
interface ParsedDocument {
  readonly records: OverrideRecord[]
  readonly roots: RootRecord[]
}

/** Parse a durable document, discarding anything malformed. */
function parseDocument(text: string): ParsedDocument {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { records: [], roots: [] }
  }
  if (typeof parsed !== 'object' || parsed === null) return { records: [], roots: [] }
  const document = parsed as { overrides?: unknown; roots?: unknown }

  const records: OverrideRecord[] = []
  for (const entry of Array.isArray(document.overrides) ? (document.overrides as unknown[]) : []) {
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

  const roots: RootRecord[] = []
  for (const entry of Array.isArray(document.roots) ? (document.roots as unknown[]) : []) {
    if (typeof entry !== 'object' || entry === null) continue
    const { root, workspaceId, title, registeredAt, retiredAt, promptedAt } = entry as Record<string, unknown>
    if (typeof root !== 'string' || root === '') continue
    roots.push({
      root,
      ...(typeof workspaceId === 'string' && workspaceId !== '' ? { workspaceId } : {}),
      ...(typeof title === 'string' && title !== '' ? { title } : {}),
      ...(isStamp(registeredAt) ? { registeredAt } : {}),
      ...(isStamp(retiredAt) ? { retiredAt } : {}),
      ...(isStamp(promptedAt) ? { promptedAt } : {}),
    })
  }
  return { records, roots }
}

/** True when a value is a usable epoch-millisecond stamp. */
function isStamp(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
}

/** Apply a patch to a root record, deleting cleared members. */
function applyRootPatch(base: RootRecord, patch: RootPatch): RootRecord {
  const next: Record<string, unknown> = { ...base }
  for (const [field, value] of Object.entries(patch)) {
    if (value === null) delete next[field]
    else if (value !== undefined) next[field] = value
  }
  return next as unknown as RootRecord
}

/**
 * Combine two bookkeeping records that collapsed onto one canonical root.
 *
 * Registration keeps the earliest stamp (the first time the directory was a
 * workspace), while the retention stamps keep the latest: both records describe
 * the same workspace, so the window must not restart.
 */
function mergeRoots(a: RootRecord, b: RootRecord): RootRecord {
  const latest = (x?: number, y?: number): number | undefined =>
    x === undefined ? y : y === undefined ? x : Math.max(x, y)
  const earliest = (x?: number, y?: number): number | undefined =>
    x === undefined ? y : y === undefined ? x : Math.min(x, y)
  const registeredAt = earliest(a.registeredAt, b.registeredAt)
  const retiredAt = latest(a.retiredAt, b.retiredAt)
  const promptedAt = latest(a.promptedAt, b.promptedAt)
  const title = a.title ?? b.title
  return {
    root: a.root,
    ...(title !== undefined ? { title } : {}),
    ...(registeredAt !== undefined ? { registeredAt } : {}),
    ...(retiredAt !== undefined ? { retiredAt } : {}),
    ...(promptedAt !== undefined ? { promptedAt } : {}),
  }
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
