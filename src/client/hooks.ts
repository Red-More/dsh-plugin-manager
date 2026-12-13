/**
 * Reusable hooks for the panel.
 *
 * - `useDismissable` closes a popover on an outside click or Escape, which every
 *   menu in this plugin needs and none should reimplement.
 * - `useTranslate` binds the dictionaries to the active locale.
 *
 * @module dsh-plugin-manager/client/hooks
 */

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { en, format, zh, type Dictionary, type MessageKey, type MessageValues } from './i18n.js'

/** A translate function bound to one dictionary. */
export type Translate = (key: MessageKey, values?: MessageValues) => string

/**
 * Pick the dictionary for a locale string.
 *
 * @param locale - the harness locale, e.g. `zh-CN`.
 * @returns the matching dictionary.
 */
export function dictionaryFor(locale: string): Dictionary {
  return locale.toLowerCase().startsWith('zh') ? zh : en
}

/**
 * Close a popover when the user clicks outside `zones` or presses Escape.
 *
 * @param open - whether the popover is showing.
 * @param onClose - called when a dismissal is detected.
 * @param zones - refs whose subtrees count as "inside".
 * @returns nothing; the effect cleans itself up.
 */
export function useDismissable(
  open: boolean,
  onClose: () => void,
  zones: readonly RefObject<HTMLElement | null>[],
): void {
  useEffect(() => {
    if (!open) return undefined
    const onDown = (event: MouseEvent): void => {
      const target = event.target
      if (!(target instanceof Node)) return
      for (const zone of zones) {
        if (zone.current !== null && zone.current.contains(target)) return
      }
      onClose()
    }
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('mousedown', onDown, true)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown, true)
      document.removeEventListener('keydown', onKey)
    }
  }, [open, onClose, zones])
}

/**
 * State for an uncontrolled-by-parent popover.
 *
 * @returns the open flag and a toggle that also allows forced closing.
 */
export function usePopover(): { open: boolean; close: () => void; toggle: () => void } {
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])
  const toggle = useCallback(() => setOpen((current) => !current), [])
  return { open, close, toggle }
}

/**
 * Track a numeric "request generation" so a stale response can be dropped.
 *
 * @returns a ref to the latest generation and a bump function.
 */
export function useGeneration(): { current: () => number; bump: () => number } {
  const ref = useRef(0)
  return {
    current: () => ref.current,
    bump: () => {
      ref.current += 1
      return ref.current
    },
  }
}

export { format, type MessageKey, type MessageValues }
