/**
 * Settling the panel's workspace selection against what the host offers.
 *
 * The shell owns the workspace registry and gives plugins no client event for it,
 * so the panel cannot be told when a workspace is removed. Instead every catalog
 * read repairs the seam: the payload names the workspaces that exist, and a
 * selection that is no longer among them is replaced in that same pass. This
 * module is the pure half of that decision, kept separate so it can be tested
 * without a browser.
 *
 * @module dsh-plugin-manager/client/workspace-sync
 */

import type { WorkspaceEntry } from '../shared/types.js'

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
