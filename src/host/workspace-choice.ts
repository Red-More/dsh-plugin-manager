/**
 * Picking the workspace the panel opens on.
 *
 * The browser remembers the workspace it was left on; this module only decides
 * the fallback used by the host when no explicit workspace is sent -- a fresh
 * browser, or a remembered root that no longer exists.
 *
 * @module dsh-plugin-manager/host/workspace-choice
 */

import path from 'node:path'
import type { WorkspaceRule } from '../shared/settings.js'
import { canonicalWorkspaceRootSync } from './store/override-store.js'

/** Inputs for {@link chooseDefaultWorkspace}. */
export interface WorkspaceChoiceInput {
  /** The rule configured in settings. */
  readonly rule: WorkspaceRule
  /** Registered workspace roots, in the GUI's display order. */
  readonly registry: readonly string[]
  /** The cwd of the newest session, when the composition exposes one. */
  readonly sessionCwd: string | null
}

/**
 * Choose the workspace for a first load.
 *
 * - `registry-first` answers the first registered root, matching the order the
 *   GUI shows.
 * - `latest-session` answers the registered root that owns the newest session's
 *   directory. A directory that is not registered is used as-is (sessions can
 *   live outside the registry), and no session at all falls back to the first
 *   registered root.
 *
 * @param input - the rule, the registry order and the newest session cwd.
 * @returns an absolute path, or null when there is nothing to choose.
 */
export function chooseDefaultWorkspace(input: WorkspaceChoiceInput): string | null {
  const roots = input.registry.filter((root) => typeof root === 'string' && root !== '')
  const first = roots[0] ?? null
  if (input.rule !== 'latest-session') return first

  const cwd = input.sessionCwd
  if (cwd === null || cwd === '' || !path.isAbsolute(cwd)) return first

  const wanted = canonicalWorkspaceRootSync(cwd)
  for (const root of roots) {
    if (canonicalWorkspaceRootSync(root) === wanted) return root
  }
  return cwd
}
