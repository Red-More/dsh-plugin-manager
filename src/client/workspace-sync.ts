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
    // A workspace leaving the registry is a change worth acting on even while a
    // live session keeps a row for it: the picker must stop offering it as a
    // GUI workspace.
    if (left.registered !== right.registered) return false
  }
  return true
}

/**
 * Choose the workspace the panel should be scoped to after a refresh.
 *
 * Keeps the current selection when the answer still offers it; otherwise falls
 * back to the host's resolution, and finally to the first offered row. A
 * selection the registry dropped is never kept: that is exactly the stale,
 * locked row this check exists to remove.
 *
 * @param selection - the workspace currently selected.
 * @param resolved - the workspace the host resolved for this read.
 * @param offered - the workspaces the host is offering.
 * @returns the root to select, or an empty string when nothing is offered.
 */
export function nextSelection(
  selection: string,
  resolved: string,
  offered: readonly WorkspaceEntry[],
): string {
  const has = (root: string): boolean => root !== '' && offered.some((entry) => entry.root === root)
  if (has(selection)) return selection
  if (has(resolved)) return resolved
  return offered[0]?.root ?? ''
}
