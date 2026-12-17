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

/** Ask the main panel to open on `tab` the next time it mounts or renders. */
export function requestPanelTab(tab: TopTab): void {
  pending = tab
}

/** Read and clear the pending tab request. */
export function consumePanelTab(): TopTab | undefined {
  const tab = pending
  pending = undefined
  return tab
}
