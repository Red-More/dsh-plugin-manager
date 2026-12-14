/**
 * Cleanup of records that can never take effect again.
 *
 * Two kinds are worth offering as an explicit action:
 *
 * - **missing roots**: the workspace directory itself is gone, so every override
 *   under it is dead weight;
 * - **stale skills**: the root is fine but the remembered skill file is gone, so
 *   the override points at nothing (the panel already renders these as a
 *   "配置失效" row, and this is the bulk version).
 *
 * Retired configurations inside their retention window are reported but never
 * deleted here: their deletion is the lifecycle's job, because it has to wait for
 * a live session (O1) and the user may still restore them.
 *
 * @module dsh-plugin-manager/host/cleanup
 */

import { stat } from 'node:fs/promises'
import type {
  CleanupKind,
  CleanupReport,
  CleanupResult,
  MissingRoot,
  RetiredRoot,
  StaleSkill,
} from '../shared/types.js'
import type { OverrideStore } from './store/override-store.js'
import { normalizeWorkspaceRoot } from './store/override-store.js'
import type { SettingsStore } from './store/settings-store.js'

/** One day, the unit retention is expressed in. */
const DAY_MS = 24 * 60 * 60 * 1000

/** What the cleanup needs from its host. */
export interface CleanupDeps {
  readonly store: OverrideStore
  readonly settings: SettingsStore
  readonly now: () => number
}

/** The cleanup surface the routes use. */
export interface Cleanup {
  /** Current stats; the dialog renders these without extra scanning. */
  report(): Promise<CleanupReport>
  /** Remove every record of one category. */
  remove(kind: CleanupKind): Promise<CleanupResult>
}

/** Whether a path is still a directory. */
async function isDirectory(target: string): Promise<boolean> {
  try {
    return (await stat(target)).isDirectory()
  } catch {
    return false
  }
}

/** Whether a path is still a readable file. */
async function isFile(target: string): Promise<boolean> {
  try {
    return (await stat(target)).isFile()
  } catch {
    return false
  }
}

/**
 * Create the cleanup helpers.
 *
 * @param deps - the store, the settings and a clock.
 */
export function createCleanup(deps: CleanupDeps): Cleanup {
  /** Group the override records by normalized root. */
  const byRoot = (): Map<string, MissingRoot> => {
    const groups = new Map<string, MissingRoot>()
    for (const record of deps.store.all()) {
      const key = normalizeWorkspaceRoot(record.workspaceRoot)
      const group = groups.get(key)
      if (group === undefined) groups.set(key, { root: record.workspaceRoot, records: 1 })
      else groups.set(key, { root: group.root, records: group.records + 1 })
    }
    return groups
  }

  const collect = async (): Promise<{
    missingRoots: MissingRoot[]
    staleSkills: StaleSkill[]
    retired: RetiredRoot[]
  }> => {
    const groups = byRoot()
    const missing = new Set<string>()
    const missingRoots: MissingRoot[] = []
    for (const [key, group] of groups) {
      if (await isDirectory(group.root)) continue
      missing.add(key)
      missingRoots.push(group)
    }

    // A root that is already missing owns the whole deletion: listing its skills
    // as a second category would count the same records twice.
    const staleSkills: StaleSkill[] = []
    for (const record of deps.store.all()) {
      if (missing.has(normalizeWorkspaceRoot(record.workspaceRoot))) continue
      if (typeof record.path !== 'string' || record.path === '') continue
      if (await isFile(record.path)) continue
      staleSkills.push({ root: record.workspaceRoot, name: record.name, path: record.path })
    }

    const { retention } = deps.settings.get()
    const now = deps.now()
    const retired: RetiredRoot[] = []
    for (const root of deps.store.roots()) {
      if (root.retiredAt === undefined) continue
      const days = retention.enabled ? Math.max(1, retention.days) : 0
      const remainingDays = Math.max(0, Math.ceil((root.retiredAt + days * DAY_MS - now) / DAY_MS))
      // Name what the configuration actually holds: "2 workspaces retained" is
      // not actionable, but "these two paths, these skills, this many days left"
      // is what lets a user decide whether to wait for it or clean it up.
      const held = deps.store.recordsFor(root.root)
      retired.push({
        root: root.root,
        title: root.title ?? null,
        remainingDays,
        records: held.length,
        names: held.map((record) => record.name),
      })
    }

    return { missingRoots, staleSkills, retired }
  }

  return {
    async report(): Promise<CleanupReport> {
      const found = await collect()
      return { ...found, collapsed: deps.store.collapsed }
    },

    async remove(kind: CleanupKind): Promise<CleanupResult> {
      const found = await collect()
      let removed = 0
      if (kind === 'missing-roots') {
        for (const entry of found.missingRoots) {
          await deps.store.deleteRoot(entry.root)
          removed += entry.records
        }
      } else {
        for (const entry of found.staleSkills) {
          await deps.store.set(entry.root, entry.name, 'default')
          removed += 1
        }
      }
      return { removed }
    },
  }
}
