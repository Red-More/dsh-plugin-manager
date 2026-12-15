/**
 * A menu anchored to a trigger that floats above every card.
 *
 * It stays in the React tree (no `react-dom` portal, which would pull a second
 * React copy into the bundle) but is positioned `fixed`, so the scrolling column
 * that holds the cards cannot clip it and the next card cannot cover it.
 *
 * Two placement rules make that work, and callers must respect them:
 * - the menu may not sit inside an element with `overflow` other than `visible`,
 *   nor inside one with a `transform`, `filter` or reduced `opacity`, because
 *   each of those would re-anchor or hide it;
 * - the trigger it points at may live anywhere.
 *
 * @module dsh-plugin-manager/client/components/anchored-menu
 */

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'

/**
 * `useLayoutEffect` measures before paint, which is what we want in the browser,
 * but React warns about it during server rendering. Falling back to `useEffect`
 * there keeps the smoke test quiet without changing client behaviour.
 */
const useMeasureEffect = typeof document === 'undefined' ? useEffect : useLayoutEffect

/** Gap between the trigger and the menu. */
const GAP = 6
/** Smallest distance the menu keeps from the viewport edge. */
const MARGIN = 8

/** Props for {@link AnchoredMenu}. */
export interface AnchoredMenuProps {
  /** The trigger element the menu hangs from. */
  readonly anchor: RefObject<HTMLElement | null>
  readonly open: boolean
  readonly onClose: () => void
  readonly label: string
  /**
   * Which edge of the trigger the menu lines up with.
   *
   * `end` keeps the right edges together, which is what a menu opened from the
   * right-hand side of a bar wants: it grows leftwards and never runs off the
   * window. `start` lines up the left edges, for a trigger near the left edge
   * where growing rightwards is the only direction with room.
   */
  readonly align?: 'start' | 'end'
  readonly children: ReactNode
}

/**
 * Where the menu should sit, in viewport coordinates.
 *
 * One of `right` / `left` is set according to the alignment, never both: the
 * menu is positioned by the edge it shares with its trigger, so its own width
 * never has to be known to place it.
 */
interface Placement {
  readonly top: number
  readonly right?: number
  readonly left?: number
}

/**
 * Render a floating menu above everything else.
 *
 * @param props - the trigger, open state, a close handler and the items.
 */
export function AnchoredMenu({
  anchor,
  open,
  onClose,
  label,
  align = 'end',
  children,
}: AnchoredMenuProps): ReactNode {
  const menuRef = useRef<HTMLDivElement | null>(null)
  const [placement, setPlacement] = useState<Placement | undefined>(undefined)

  // Measure after mount: the menu's height decides whether it opens downward or
  // flips above the trigger. Anchoring by whichever horizontal edge is shared
  // avoids needing the width.
  useMeasureEffect(() => {
    if (!open) {
      setPlacement(undefined)
      return
    }
    const menu = menuRef.current
    const trigger = anchor.current
    if (menu === null || trigger === null) return

    const rect = trigger.getBoundingClientRect()
    const height = menu.offsetHeight
    const below = rect.bottom + GAP
    const fitsBelow = below + height <= window.innerHeight - MARGIN
    const top = fitsBelow ? below : Math.max(MARGIN, rect.top - height - GAP)
    // A menu aligned to the trigger's start edge must also not run off the right
    // of the window, so its own width caps how far right the edge may sit.
    const width = menu.offsetWidth
    setPlacement(
      align === 'start'
        ? { top, left: Math.min(Math.max(MARGIN, rect.left), Math.max(MARGIN, window.innerWidth - width - MARGIN)) }
        : { top, right: Math.max(MARGIN, window.innerWidth - rect.right) },
    )
  }, [open, anchor, align])

  useEffect(() => {
    if (!open) return undefined

    const onDown = (event: MouseEvent): void => {
      const target = event.target
      if (!(target instanceof Node)) return
      // A click inside the menu belongs to the menu; inside the trigger, to the
      // trigger's own handler.
      if (menuRef.current?.contains(target) === true) return
      if (anchor.current?.contains(target) === true) return
      onClose()
    }
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose()
    }
    // A fixed menu cannot follow a scrolling card, so it closes rather than drifts.
    const onShift = (): void => onClose()

    document.addEventListener('mousedown', onDown, true)
    document.addEventListener('keydown', onKey)
    window.addEventListener('scroll', onShift, true)
    window.addEventListener('resize', onShift)

    return () => {
      document.removeEventListener('mousedown', onDown, true)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('scroll', onShift, true)
      window.removeEventListener('resize', onShift)
    }
  }, [open, anchor, onClose])

  if (!open) return null

  return (
    <div
      ref={menuRef}
      className="dsm-menu"
      role="menu"
      aria-label={label}
      style={{
        top: placement?.top ?? 0,
        right: placement?.right ?? (placement?.left === undefined ? MARGIN : undefined),
        left: placement?.left,
        // Hidden for the single frame before measurement, so it never flashes in
        // the wrong place.
        visibility: placement === undefined ? 'hidden' : 'visible',
      }}
    >
      {children}
    </div>
  )
}
