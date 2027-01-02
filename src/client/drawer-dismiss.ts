/**
 * Which pointer-downs dismiss the side drawer.
 *
 * The drawer closes when the press lands outside it, with three deliberate
 * exceptions:
 * - a press inside the panel belongs to the panel's own controls;
 * - a press on another skill card is a content switch, not a dismissal, so the
 *   card's own click can swap the preview and keep the drawer open;
 * - a press inside a dialog (or its backdrop) is owned by that dialog, which
 *   has its own dismissal path.
 *
 * Kept as a pure helper so the rules can be tested without a DOM.
 *
 * @module dsh-plugin-manager/client/drawer-dismiss
 */

/** Selectors whose pointer-downs must not close the side drawer. */
const KEEP_OPEN_SELECTORS = ['.dsm-detail', '.dsm-cardWrap', '.dsm-backdrop'] as const

/** Resolve an event target to an element, including text-node targets. */
export function elementOf(target: EventTarget | null): Element | null {
  if (typeof Element !== 'undefined' && target instanceof Element) return target
  if (typeof Node !== 'undefined' && target instanceof Node) return target.parentElement
  return null
}

/**
 * Whether a pointer-down on this element should close the side drawer.
 *
 * @param target - the element under the pointer, or null when unknown.
 * @returns true only when the press belongs to the area outside the drawer.
 */
export function dismissesDrawer(target: Element | null): boolean {
  if (target === null) return false
  for (const selector of KEEP_OPEN_SELECTORS) {
    if (target.closest(selector) !== null) return false
  }
  return true
}
