/**
 * The risk confirmation for running a local command.
 *
 * A `stdio` MCP server spawns a process with the user's own permissions, so the
 * first save explains that and requires an explicit tick. This mirrors the official
 * connectors page (a warning modal whose primary button stays disabled until the
 * acknowledgement is checked), and it is deliberately a one-time gate rather than a
 * per-edit prompt: a confirmation that appears every time is a confirmation nobody
 * reads.
 *
 * @module dsh-plugin-manager/client/components/mcp-risk
 */

import type { ReactNode } from 'react'
import type { Translate } from '../hooks.js'
import { Dialog } from './dialog.js'

/** Props for {@link RiskConfirmation}. */
export interface RiskConfirmationProps {
  readonly tt: Translate
  /** Whether the acknowledgement is ticked. */
  readonly accepted: boolean
  readonly onAccepted: (accepted: boolean) => void
  readonly onClose: () => void
  /** Run the action; only reachable once `accepted` is true. */
  readonly onConfirm: () => void
}

/**
 * Render the confirmation.
 *
 * @param props - the state and the handlers.
 */
export function RiskConfirmation(props: RiskConfirmationProps): ReactNode {
  const { tt, accepted } = props

  const footer = (
    <>
      <button type="button" className="dsm-btn" onClick={props.onClose}>
        {tt('common.cancel')}
      </button>
      {/* The primary action stays disabled until the acknowledgement is ticked:
          the point of the dialog is that the user said they understood. */}
      <button type="button" className="dsm-btn dsm-btnPrimary" disabled={!accepted} onClick={props.onConfirm}>
        {tt('mcp.form.riskConfirm')}
      </button>
    </>
  )

  return (
    <Dialog title={tt('mcp.form.riskTitle')} onClose={props.onClose} footer={footer} elevated>
      <p className="dsm-noticeLine">{tt('mcp.form.riskBody')}</p>
      <label className="dsm-checkLabel">
        <input
          className="dsm-check"
          type="checkbox"
          checked={accepted}
          onChange={(event) => props.onAccepted(event.target.checked)}
        />
        <span>{tt('mcp.form.riskAck')}</span>
      </label>
    </Dialog>
  )
}
