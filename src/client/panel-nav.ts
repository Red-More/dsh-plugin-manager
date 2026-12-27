/**
 * A tiny hand-off between the settings page and the main panel.
 *
 * The settings page is a sibling slot in the shell's system settings; its
 * "Manage" buttons must land the main panel on the matching tab. Passing the
 * request through this module keeps the two client entries decoupled: the
 * panel consumes a pending tab when it renders, and the settings page posts
 * one before selecting the panel.
 *
 * @module dsh-plugin-manager/client/panel-nav
 */

import type { TopTab } from '../shared/types.js'

/** The tab requested by another surface, until the panel consumes it. */
let pending: TopTab | undefined

/** Panels already on screen, which must react without remounting. */
type TabListener = (tab: TopTab) => void
const listeners = new Set<TabListener>()

/** Ask the main panel to open on `tab` the next time it mounts or renders. */
export function requestPanelTab(tab: TopTab): void {
  pending = tab
  for (const listener of listeners) listener(tab)
}

/** Read and clear the pending tab request. */
export function consumePanelTab(): TopTab | undefined {
  const tab = pending
  pending = undefined
  return tab
}

/**
 * Observe a tab request while the panel is already mounted.
 *
 * The panel consumes a pending request on mount; this subscription covers the
 * case where the settings page asks for a tab while the panel is still on screen.
 *
 * @param listener - called with the requested tab.
 * @returns the unsubscribe function.
 */
export function subscribePanelTab(listener: TabListener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
