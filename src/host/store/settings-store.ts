/**
 * Durable preferences.
 *
 * The document is small and read on the host's hot paths (the default workspace
 * is resolved per request), so it lives in memory after one load and every write
 * is persisted atomically before it is acknowledged.
 *
 * A missing, oversized or corrupt file degrades to the defaults rather than
 * throwing: preferences must never be able to take the panel down.
 *
 * @module dsh-plugin-manager/host/store/settings-store
 */

import { readFile, stat } from 'node:fs/promises'
import {
  DEFAULT_SETTINGS,
  SETTINGS_VERSION,
  mergeSettings,
  sanitizeSettings,
  type Settings,
  type SettingsPatch,
} from '../../shared/settings.js'
import { writeDocumentAtomic } from './atomic.js'

/** Documents larger than this are refused rather than parsed. */
const MAX_FILE_BYTES = 256 * 1024

/**
 * Preferences with a durable home.
 *
 * @example
 * const store = new SettingsStore({ filePath: '/home/u/.dsh/dsh-plugin-manager/settings.json' })
 * await store.load()
 * await store.update({ workspaceRule: 'latest-session' })
 */
export class SettingsStore {
  readonly filePath: string | null
  private current: Settings = DEFAULT_SETTINGS
  private loaded = false
  private lastError: string | null = null
  /** Serializes writes so two panels cannot interleave a read-modify-write. */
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

  /** The current preferences. Safe before {@link load}: defaults are in place. */
  get(): Settings {
    return this.current
  }

  /**
   * Read the durable document. Idempotent.
   *
   * @returns resolves when the in-memory view matches disk (or the defaults on failure).
   */
  async load(): Promise<void> {
    if (this.loaded) return
    this.loaded = true
    if (this.filePath === null) return

    let text: string
    try {
      const info = await stat(this.filePath)
      if (info.size > MAX_FILE_BYTES) {
        this.lastError = `settings file is too large (${info.size} bytes)`
        return
      }
      text = await readFile(this.filePath, 'utf8')
    } catch (error) {
      // A missing file is the normal first-run state.
      if (isMissing(error)) return
      this.lastError = messageOf(error)
      return
    }

    try {
      this.current = sanitizeSettings(JSON.parse(text) as unknown)
    } catch (error) {
      this.lastError = messageOf(error)
      this.current = DEFAULT_SETTINGS
    }
  }

  /**
   * Merge a validated patch and persist it.
   *
   * The write is queued so two callers cannot lose each other's change, and the
   * in-memory value only advances after the document reached disk.
   *
   * @param patch - the fields to change.
   * @returns the resulting preferences.
   */
  async update(patch: SettingsPatch): Promise<Settings> {
    const run = async (): Promise<void> => {
      const next = mergeSettings(this.current, patch)
      if (this.filePath !== null) {
        const document = { version: SETTINGS_VERSION, ...next }
        await writeDocumentAtomic(this.filePath, `${JSON.stringify(document, null, 2)}\n`)
      }
      this.current = next
    }

    const next = this.queue.then(run, run)
    this.queue = next.then(
      () => undefined,
      () => undefined,
    )
    await next
    return this.current
  }
}

/** True when an error is a plain ENOENT. */
function isMissing(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'ENOENT'
}

/** Readable message from an unknown thrown value. */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
