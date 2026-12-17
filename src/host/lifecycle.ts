/**
 * Workspace configuration lifecycle.
 *
 * Overrides belong to a GUI workspace, and a workspace can be removed from the
 * registry while its overrides stay on disk. This module decides what happens to
 * them:
 *
 * - a root that disappears from the registry is **retired**: its clock starts and
 *   it stays usable for any live session still working in that directory;
 * - a retired root that is registered again is **paused** and asks the user
 *   whether to restore it, because silently re-activating an old configuration
 *   would answer the question for them;
 * - a retired root is **purged** once the retention window passes and no live
 *   session uses its directory (that deferral is deliberate: deleting under a
 *   running session would change its skills behind its back);
 * - a root that was never registered (a session cwd only) is left alone: nothing
 *   proves it was a workspace, so it is only ever cleaned explicitly.
 *
 * Reconciliation is lazy by design: it runs on host start, on `GET /list` and on
 * `GET /settings`. A background timer would add wake-up and clock-skew logic for
 * a deletion that nobody can observe until the panel opens anyway.
 *
 * @module dsh-plugin-manager/host/lifecycle
 */

import type { RestorableInfo } from '../shared/types.js'
import type { OverrideStore, RootRecord } from './store/override-store.js'
import { canonicalWorkspaceRoot, canonicalWorkspaceRootSync } from './store/override-store.js'
import type { SettingsStore } from './store/settings-store.js'

/** One day, the unit retention is expressed in. */
const DAY_MS = 24 * 60 * 60 * 1000

/** A workspace as the registry sees it. */
export interface RegistryWorkspace {
  readonly root: string
  readonly title?: string
  /** The registry's stable id, when it exposes one. */
  readonly id?: string
}

/** What the lifecycle needs from its host. */
export interface LifecycleDeps {
  readonly store: OverrideStore
  readonly settings: SettingsStore
  /** Registered workspaces, in display order. */
  readonly registry: () => readonly RegistryWorkspace[]
  /** Directories live sessions are using; deletion waits for them. */
  readonly sessionCwds: () => readonly string[]
  readonly now: () => number
  readonly warn: (message: unknown) => void
  /**
   * Called right before a retired configuration is dropped.
   *
   * The override store only knows about skill overrides; other state that belongs
   * to the same workspace configuration — today the MCP definitions — has to be
   * removed by whoever owns it, at the moment the configuration stops existing.
   * An error here must not stop the purge, so it is caught by the caller.
   */
  readonly onPurge?: (workspaceRoot: string) => Promise<void> | void
  /**
   * Workspace roots that own configuration state outside the override store.
   *
   * Today the workspace-scoped MCP definitions. The lifecycle must track them so a
   * workspace whose only configuration is a workspace-scoped MCP server is still
   * retired, asked about, and purged; without it such a workspace would keep its
   * definition across a removal with no clock and no restore question.
   */
  readonly definitionRoots?: () => readonly string[]
}

/** The surface the catalog, the provider and the routes share. */
export interface Lifecycle {
  /** Reconcile registrations and purge expired roots. */
  run(): Promise<void>
  /** Whether a root's overrides are paused until the restore question is answered. */
  isPaused(workspaceRoot: string): boolean
  /** The restore question for one root, when it is pending. */
  restorable(workspaceRoot: string): RestorableInfo | null
  /** Answer the restore question; `false` keeps the countdown running. */
  decide(workspaceRoot: string, restore: boolean): Promise<void>
}

/** Readable message from an unknown thrown value. */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Create the lifecycle.
 *
 * @param deps - the store, settings, registry and session readers.
 * @returns the lifecycle surface.
 */
export function createLifecycle(deps: LifecycleDeps): Lifecycle {
  /**
   * Registered workspaces keyed by their canonical root.
   *
   * Refreshed by every reconciliation; the synchronous `isPaused`/`restorable`
   * readers use the last snapshot. Before the first pass nothing is paused, and
   * the provider awaits that pass before serving a catalog, so the window is
   * closed by construction.
   */
  let registrySnapshot = new Map<string, RegistryWorkspace>()
  /** Serializes reconciliation passes so concurrent callers cannot interleave writes. */
  let queue: Promise<void> = Promise.resolve()

  /** Resolve the registry to canonical keys. */
  const readRegistry = async (): Promise<Map<string, RegistryWorkspace>> => {
    const map = new Map<string, RegistryWorkspace>()
    for (const entry of deps.registry()) {
      if (typeof entry.root !== 'string' || entry.root === '') continue
      const key = await canonicalWorkspaceRoot(entry.root)
      if (!map.has(key)) map.set(key, entry)
    }
    return map
  }

  /** Live session directories, normalized. */
  const liveDirectories = async (): Promise<Set<string>> => {
    const set = new Set<string>()
    for (const cwd of deps.sessionCwds()) {
      if (typeof cwd !== 'string' || cwd === '') continue
      set.add(await canonicalWorkspaceRoot(cwd))
    }
    return set
  }

  /** Retention in milliseconds; zero means "delete as soon as it is retired". */
  const retainMs = (): number => {
    const { retention } = deps.settings.get()
    return retention.enabled ? Math.max(1, retention.days) * DAY_MS : 0
  }

  /** Drop one workspace's configuration, including state other owners hold. */
  const purge = async (workspaceRoot: string): Promise<void> => {
    // The hook runs first: another owner's state (today the MCP definitions) must
    // go when the configuration goes, and a failure there must not keep the
    // overrides alive. Signalling it first also means a hook that reads the
    // override store still sees the records it is discarding.
    if (deps.onPurge !== undefined) {
      try {
        await deps.onPurge(workspaceRoot)
      } catch (error) {
        deps.warn(`skill-manager: purge hook failed for '${workspaceRoot}': ${messageOf(error)}`)
      }
    }
    await deps.store.deleteRoot(workspaceRoot)
  }

  const reconcile = async (): Promise<void> => {
    const registry = await readRegistry()
    const sessions = await liveDirectories()
    registrySnapshot = registry
    const now = deps.now()
    const retaining = retainMs()

    // A record written before the first reconciliation has no bookkeeping yet;
    // it still counts, so a v1 document (or a direct API write) is adopted
    // instead of being invisible to retention forever.
    const known = new Map<string, RootRecord>()
    for (const record of deps.store.roots()) known.set(canonicalWorkspaceRootSync(record.root), record)
    for (const record of deps.store.all()) {
      const key = canonicalWorkspaceRootSync(record.workspaceRoot)
      if (!known.has(key)) known.set(key, { root: record.workspaceRoot })
    }
    // Definitions owned by a workspace are part of that workspace's
    // configuration: a workspace whose only configuration is a workspace-scoped
    // MCP server must still be retired, asked about, and purged. Only roots that
    // already have lifecycle bookkeeping are tracked for retirement; a root that
    // never was a registered workspace stays in the explicit-cleanup bucket.
    for (const root of deps.definitionRoots?.() ?? []) {
      const key = canonicalWorkspaceRootSync(root)
      if (known.has(key)) continue
      known.set(key, { root })
    }

    for (const record of known.values()) {
      const key = canonicalWorkspaceRootSync(record.root)
      const live = registry.get(key)

      if (live !== undefined) {
        // The root is a GUI workspace again: refresh what the registry knows.
        const patch: {
          registeredAt?: number
          title?: string
          workspaceId?: string
          retiredAt?: number | null
          promptedAt?: number | null
        } = {}
        if (record.registeredAt === undefined) patch.registeredAt = now
        if (live.title !== undefined && live.title !== record.title) patch.title = live.title

        // Re-registration detection. Deleting a workspace and creating one at the
        // same path yields a new registry id; a lazily reconciled registry can
        // easily miss the gap in between (delete and re-create within one polling
        // interval), in which case `retiredAt` was never stamped and the restore
        // question would never be asked. A changed id proves the round trip, so
        // the retirement is recorded retroactively.
        if (live.id !== undefined && live.id !== record.workspaceId) {
          if (record.workspaceId !== undefined) {
            patch.retiredAt = record.retiredAt ?? now
            patch.promptedAt = null
          }
          patch.workspaceId = live.id
        }

        if (Object.keys(patch).length > 0) await deps.store.updateRoot(record.root, patch)
        continue
      }

      // Never registered: a session-cwd-only root. Only explicit cleanup touches it.
      if (record.registeredAt === undefined) continue

      // Retention switched off: remove immediately, but never under a live session.
      if (retaining === 0) {
        if (!sessions.has(key)) await purge(record.root)
        continue
      }

      if (record.retiredAt === undefined) {
        // Start the clock and forget the previous prompt: the next registration
        // is a new event and deserves a new question.
        await deps.store.updateRoot(record.root, { retiredAt: now, promptedAt: null })
        continue
      }

      if (now - record.retiredAt < retaining) continue
      if (sessions.has(key)) continue
      await purge(record.root)
    }
  }

  return {
    run(): Promise<void> {
      const pass = queue.then(async () => {
        try {
          await reconcile()
        } catch (error) {
          deps.warn(`skill-manager: lifecycle reconciliation failed: ${messageOf(error)}`)
        }
      })
      queue = pass.then(() => undefined, () => undefined)
      return pass
    },

    isPaused(workspaceRoot: string): boolean {
      const record = deps.store.rootOf(workspaceRoot)
      if (record === undefined || record.retiredAt === undefined) return false
      // Both sides go through the same canonicalization the registry snapshot
      // uses, so a symlink/junction spelling of a paused workspace is still seen
      // as paused instead of silently un-pausing its configuration.
      return registrySnapshot.has(canonicalWorkspaceRootSync(workspaceRoot))
    },

    restorable(workspaceRoot: string): RestorableInfo | null {
      const record = deps.store.rootOf(workspaceRoot)
      if (record === undefined || record.retiredAt === undefined) return null
      if (!registrySnapshot.has(canonicalWorkspaceRootSync(workspaceRoot))) return null
      const { retention } = deps.settings.get()
      // With retention off there is nothing to restore.
      if (!retention.enabled) return null
      const expiresAt = record.retiredAt + Math.max(1, retention.days) * DAY_MS
      const remainingDays = Math.max(0, Math.ceil((expiresAt - deps.now()) / DAY_MS))
      return {
        root: record.root,
        title: record.title ?? null,
        retiredAt: record.retiredAt,
        expiresAt,
        remainingDays,
        prompted: record.promptedAt !== undefined,
      }
    },

    async decide(workspaceRoot: string, restore: boolean): Promise<void> {
      const canonical = await canonicalWorkspaceRoot(workspaceRoot)
      const record = deps.store.rootOf(canonical)
      if (record === undefined) return
      const now = deps.now()
      if (restore) {
        await deps.store.updateRoot(canonical, { retiredAt: null, promptedAt: null, registeredAt: now })
        return
      }
      // Declining means the old configuration is not wanted. Deleting it now is
      // the honest reading: keeping it would leave a workspace whose overrides
      // are paused (invisible) and whose writes are refused (unusable). The
      // retention clock only matters while the workspace stays unregistered.
      await purge(canonical)
    },
  }
}
