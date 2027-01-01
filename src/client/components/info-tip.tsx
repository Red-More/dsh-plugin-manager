/**
 * An explanatory hover card behind a small info icon.
 *
 * The panel is positioned `fixed`, so neither the scrolling list nor the
 * workspace's `overflow: hidden` can clip it, and its placement is measured
 * from the trigger when it opens (flipping above when there is no room below).
 * The trigger and the panel share one wrapper, so moving the pointer from the
 * icon into the card keeps it open; a short leave delay bridges the gap.
 *
 * It opens on hover or focus only. Clicking the trigger focuses it rather than
 * toggling: hovering the icon and then clicking it should not close the very
 * card the click was aimed at. Touch taps focus the trigger explicitly for
 * browsers that do not focus buttons on tap; tapping anywhere else, or Escape,
 * closes the card.
 *
 * @module dsh-plugin-manager/client/components/info-tip
 */

import { useEffect, useId, useLayoutEffect, useRef, useState, type FocusEvent, type ReactNode } from 'react'
import { InfoGlyph } from './icons.js'

/**
 * `useLayoutEffect` measures before paint in a browser, but warns during server
 * rendering; falling back to `useEffect` there keeps the test renderer quiet.
 */
const useMeasureEffect = typeof document === 'undefined' ? useEffect : useLayoutEffect

/** Gap between the trigger and the panel. */
const GAP = 8
/** Smallest distance the panel keeps from the viewport edge. */
const MARGIN = 8
/** How long the card stays after the pointer leaves the trigger. */
const LEAVE_DELAY = 120

/** Props for {@link InfoTip}. */
export interface InfoTipProps {
  /** Accessible name of the trigger; also used by the panel's label. */
  readonly label: string
  /** The explanatory content shown while hovering or focusing the trigger. */
  readonly children: ReactNode
  /** Tints the trigger when the content carries a warning, e.g. a full budget. */
  readonly tone?: 'ok' | 'warn' | 'error'
  readonly className?: string
}

/** Where the panel sits, in viewport coordinates. */
interface Placement {
  readonly top: number
  readonly left: number
}

/**
 * Render an info trigger and its hover card.
 *
 * @param props - the trigger label, the card content and an optional tone.
 */
export function InfoTip({ label, children, tone, className }: InfoTipProps): ReactNode {
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const [placement, setPlacement] = useState<Placement | undefined>(undefined)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const panelRef = useRef<HTMLDivElement | null>(null)
  const wrapRef = useRef<HTMLSpanElement | null>(null)
  const leaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const panelId = useId()
  const open = hovered || focused

  const cancelLeave = (): void => {
    if (leaveTimer.current === null) return
    clearTimeout(leaveTimer.current)
    leaveTimer.current = null
  }

  const enter = (): void => {
    cancelLeave()
    setHovered(true)
  }

  const leave = (): void => {
    cancelLeave()
    leaveTimer.current = setTimeout(() => {
      leaveTimer.current = null
      setHovered(false)
    }, LEAVE_DELAY)
  }

  useEffect(() => cancelLeave, [])

  // Measure once the panel exists, so it can open upward when the lower half of
  // the viewport is too short, and clamp it inside both horizontal edges.
  useMeasureEffect(() => {
    if (!open) {
      setPlacement(undefined)
      return
    }
    const panel = panelRef.current
    const trigger = triggerRef.current
    if (panel === null || trigger === null || typeof window === 'undefined') return
    const rect = trigger.getBoundingClientRect()
    const height = panel.offsetHeight
    const width = panel.offsetWidth
    const below = rect.bottom + GAP
    const fitsBelow = below + height <= window.innerHeight - MARGIN
    const top = fitsBelow ? below : Math.max(MARGIN, rect.top - height - GAP)
    const left = Math.min(
      Math.max(MARGIN, rect.left),
      Math.max(MARGIN, window.innerWidth - width - MARGIN),
    )
    setPlacement({ top, left })
  }, [open])

  // Outside presses and Escape dismiss a card opened by touch or keyboard.
  useEffect(() => {
    if (!open) return undefined
    const onDown = (event: MouseEvent): void => {
      const target = event.target
      if (!(target instanceof Node)) return
      if (wrapRef.current?.contains(target) === true) return
      setHovered(false)
      setFocused(false)
      triggerRef.current?.blur()
    }
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      setHovered(false)
      setFocused(false)
      triggerRef.current?.blur()
    }
    document.addEventListener('mousedown', onDown, true)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown, true)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const onBlur = (event: FocusEvent<HTMLSpanElement>): void => {
    const next = event.relatedTarget
    if (next instanceof Node && wrapRef.current?.contains(next) === true) return
    setFocused(false)
  }

  return (
    <span
      ref={wrapRef}
      className={className === undefined ? 'dsm-infoTip' : `dsm-infoTip ${className}`}
      data-tone={tone === undefined || tone === 'ok' ? undefined : tone}
      onMouseEnter={enter}
      onMouseLeave={leave}
      onFocus={() => setFocused(true)}
      onBlur={onBlur}
    >
      <button
        ref={triggerRef}
        type="button"
        className="dsm-iconBtn dsm-infoTipTrigger"
        aria-label={label}
        aria-expanded={open}
        aria-describedby={open ? panelId : undefined}
        // Focusing is the open path for taps and keyboard activation; the
        // focus event itself flips the shared `focused` state.
        onClick={() => triggerRef.current?.focus()}
      >
        <InfoGlyph />
      </button>
      {open ? (
        <div
          ref={panelRef}
          id={panelId}
          className="dsm-infoTipPanel"
          role="tooltip"
          aria-label={label}
          style={{
            top: placement?.top ?? 0,
            left: placement?.left ?? 0,
            // Hidden for the single frame before measurement, so it never flashes
            // in the wrong place.
            visibility: placement === undefined ? 'hidden' : 'visible',
          }}
          onMouseEnter={enter}
          onMouseLeave={leave}
        >
          {children}
        </div>
      ) : null}
    </span>
  )
}
