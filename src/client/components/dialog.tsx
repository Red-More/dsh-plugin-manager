/**
 * The modal shell every dialog shares.
 *
 * It owns what a dialog must get right and a component should not repeat:
 * Escape closes, the backdrop closes, the first field takes focus on open, and
 * the container is a labelled dialog region for assistive technology.
 *
 * @module dsh-plugin-manager/client/components/dialog
 */

import { useEffect, useRef, type ReactNode } from 'react'

/** Props for {@link Dialog}. */
export interface DialogProps {
  readonly title: string
  readonly children: ReactNode
  readonly footer?: ReactNode
  readonly onClose: () => void
  /** Stack above another dialog, used by the folder browser. */
  readonly elevated?: boolean
  /** Extra width for editors. */
  readonly wide?: boolean
}

/**
 * Render a modal dialog.
 *
 * @param props - title, body, footer and close handler.
 */
export function Dialog({ title, children, footer, onClose, elevated = false, wide = false }: DialogProps): ReactNode {
  const bodyRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        onClose()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  useEffect(() => {
    // Focus the first interactive control so the keyboard lands inside the dialog.
    const node = bodyRef.current
    if (node === null) return
    const focusable = node.querySelector<HTMLElement>('input, textarea, select, button')
    focusable?.focus()
  }, [])

  return (
    <div
      className={elevated ? 'dsm-backdrop dsm-backdropTop' : 'dsm-backdrop'}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        className="dsm-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        style={wide ? { width: 'min(760px, 100%)' } : undefined}
      >
        <div className="dsm-dialogHead">
          <h3 className="dsm-dialogTitle">{title}</h3>
          <button type="button" className="dsm-iconBtn" aria-label={title} onClick={onClose}>
            ×
          </button>
        </div>
        <div className="dsm-dialogBody" ref={bodyRef}>
          {children}
        </div>
        {footer === undefined ? null : <div className="dsm-dialogFoot">{footer}</div>}
      </div>
    </div>
  )
}
