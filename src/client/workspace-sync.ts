/**
 * Workspace-list comparison for the panel's keep-in-step check.
 *
 * The shell owns the workspace registry and exposes no client-side change event
 * to plugins, so the panel re-reads the (small) workspace list while it is
 * visible and refetches the catalog only when the set actually changed. This
 * module is the pure half of that check, kept separate so it can be tested
 * without a browser.
 *
 * @module dsh-plugin-manager/client/workspace-sync
 */

import type { WorkspaceEntry } from '../shared/types.js'

/**
 * Whether two workspace listings describe the same registrations in the same
 * display order.
 *
 * Titles and presence flags are ignored on purpose: a rename or a temporarily
 * missing directory is not a reason to rebuild the catalog.
 *
 * @param a - the listing already on screen.
 * @param b - the freshly fetched listing.
 * @returns true when the panel needs no refetch.
 */
export function sameWorkspaceList(a: readonly WorkspaceEntry[], b: readonly WorkspaceEntry[]): boolean {
  if (a.length !== b.length) return false
  for (let index = 0; index < a.length; index += 1) {
    const left = a[index]
    const right = b[index]
    if (left === undefined || right === undefined) return false
    if (left.root !== right.root) return false
  }
  return true
}
