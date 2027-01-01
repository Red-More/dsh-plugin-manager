/**
 * An explanatory hover card behind a small info icon.
 *
 * The panel is positioned `fixed`, so neither the scrolling list nor the
 * workspace's `overflow: hidden` can clip it. Its placement is measured from
 * the trigger when it opens (flipping above when there is no room below, and
 * clamped inside the viewport) and re-measured whenever the window resizes,
 * an ancestor scrolls or the card's content changes height, so a fixed panel
 * never drifts away from the trigger. The trigger and the panel share one
 * wrapper, so moving the pointer from the icon into the card keeps it open; a
 * short leave delay bridges the gap.
 *
 * It opens on hover or focus only. Clicking the trigger focuses it rather than
 * toggling: hovering the icon and then clicking it should not close the very
 * card the click was aimed at. Touch taps focus the trigger explicitly for
 * browsers that do not focus buttons on tap; tapping anywhere else closes the
 * card. Escape closes the card but leaves focus on the trigger, so the next
 * Enter or click reopens it instead of sending the keyboard user back to the
 * top of the document.
 *
 * The panel carries no `aria-label` of its own: the trigger points at it with
 * `aria-describedby`, and an accessible name on the referenced element would
 * replace the card's text in the description read by screen readers.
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
  /** Accessible name of the trigger. */
  readonly label: string
  /** The explanatory content shown while hovering or focusing the trigger. */
  readonly children: ReactNode
  /** Tints the trigger when the content carries a warning, e.g. a full budget. */
  readonly tone?: 'ok' | 'warn' | 'error'
  readonly className?: string
}

/** The part of the trigger's bounding box the placement needs. */
export interface TipAnchor {
  readonly top: number
  readonly left: number
  readonly bottom: number
}

/** The measured size of the panel or the viewport. */
export interface TipSize {
  readonly width: number
  readonly height: number
}

/** Where the panel sits, in viewport coordinates. */
export interface TipPlacement {
  readonly top: number
  readonly left: number
}

/** Clamp `value` into `[min, max]`, preferring `min` when the range is empty. */
function clamp(value: number, min: number, max: number): number {
  if (max < min) return min
  return Math.min(Math.max(value, min), max)
}

/**
 * Place the panel below the trigger, flip it above when the lower half of the
 * viewport is too short, and keep it inside the viewport on both axes.
 *
 * @param trigger - the trigger's viewport rectangle.
 * @param panel - the panel's measured width and height.
 * @param viewport - the window's inner width and height.
 */
export function placeInfoTip(trigger: TipAnchor, panel: TipSize, viewport: TipSize): TipPlacement {
  const below = trigger.bottom + GAP
  const fitsBelow = below + panel.height <= viewport.height - MARGIN
  const rawTop = fitsBelow ? below : trigger.top - panel.height - GAP
  return {
    top: clamp(rawTop, MARGIN, viewport.height - panel.height - MARGIN),
    left: clamp(trigger.left, MARGIN, viewport.width - panel.width - MARGIN),
  }
}

/**
 * Render an info trigger and its hover card.
 *
 * @param props - the trigger label, the card content and an optional tone.
 */
export function InfoTip({ label, children, tone, className }: InfoTipProps): ReactNode {
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const [dismissed, setDismissed] = useState(false)
  const [placement, setPlacement] = useState<TipPlacement | undefined>(undefined)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const panelRef = useRef<HTMLDivElement | null>(null)
  const wrapRef = useRef<HTMLSpanElement | null>(null)
  const leaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const panelId = useId()
  // `dismissed` is Escape's state: focus stays on the trigger, so focus alone
  // must not keep the card open; the next click, Enter or hover clears it.
  const open = (hovered || focused) && !dismissed

  const cancelLeave = (): void => {
    if (leaveTimer.current === null) return
    clearTimeout(leaveTimer.current)
    leaveTimer.current = null
  }

  const enter = (): void => {
    cancelLeave()
    setDismissed(false)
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

  // Measure once the panel exists, then follow the trigger: a fixed panel
  // cannot move with the page on its own, so resizes, ancestor scrolls and
  // content changes re-run the same placement.
  useMeasureEffect(() => {
    if (!open) {
      setPlacement(undefined)
      return undefined
    }
    if (typeof window === 'undefined') return undefined
    const measure = (): void => {
      const panel = panelRef.current
      const trigger = triggerRef.current
      if (panel === null || trigger === null) return
      const rect = trigger.getBoundingClientRect()
      setPlacement(
        placeInfoTip(
          { top: rect.top, left: rect.left, bottom: rect.bottom },
          { width: panel.offsetWidth, height: panel.offsetHeight },
          { width: window.innerWidth, height: window.innerHeight },
        ),
      )
    }
    measure()
    window.addEventListener('resize', measure)
    window.addEventListener('scroll', measure, true)
    let observer: ResizeObserver | undefined
    if (typeof ResizeObserver !== 'undefined' && panelRef.current !== null) {
      observer = new ResizeObserver(measure)
      observer.observe(panelRef.current)
    }
    return () => {
      window.removeEventListener('resize', measure)
      window.removeEventListener('scroll', measure, true)
      observer?.disconnect()
    }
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
      setDismissed(false)
      triggerRef.current?.blur()
    }
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      // Close the card without blurring: focus stays on the trigger so the
      // next Enter or click reopens it.
      setHovered(false)
      setDismissed(true)
    }
    document.addEventListener('pointerdown', onDown, true)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown, true)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const onBlur = (event: FocusEvent<HTMLSpanElement>): void => {
    const next = event.relatedTarget
    if (next instanceof Node && wrapRef.current?.contains(next) === true) return
    setFocused(false)
    setDismissed(false)
  }

  return (
    <span
      ref={wrapRef}
      className={className === undefined ? 'dsm-infoTip' : `dsm-infoTip ${className}`}
      data-tone={tone === undefined || tone === 'ok' ? undefined : tone}
      onMouseEnter={enter}
      onMouseLeave={leave}
      onFocus={() => {
        setDismissed(false)
        setFocused(true)
      }}
      onBlur={onBlur}
    >
      <button
        ref={triggerRef}
        type="button"
        className="dsm-iconBtn dsm-infoTipTrigger"
        aria-label={label}
        aria-describedby={open ? panelId : undefined}
        // Focusing is the open path for taps and keyboard activation; a click
        // also clears an Escape dismissal while focus stayed on the trigger.
        onClick={() => {
          setDismissed(false)
          triggerRef.current?.focus()
        }}
      >
        <InfoGlyph />
      </button>
      {open ? (
        <div
          ref={panelRef}
          id={panelId}
          className="dsm-infoTipPanel"
          role="tooltip"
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
