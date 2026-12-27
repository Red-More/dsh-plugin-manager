/**
 * Confirmation dialogs for the MCP tab: the local-command risk gate and the
 * removal confirmation, both rendered through the shared dialog shell.
 *
 * @module dsh-plugin-manager/client/components/mcp-dialogs
 */

import { useState, type ReactNode } from 'react'
import type { Translate } from '../hooks.js'
import { Dialog } from './dialog.js'

/** Props for {@link McpRiskDialog}. */
export interface McpRiskDialogProps {
  readonly tt: Translate
  readonly title: string
  readonly body: string
  readonly confirmLabel: string
  readonly onCancel: () => void
  readonly onConfirm: () => void
}

/**
 * Ask the user to acknowledge that a local command runs with their own
 * permissions. The confirm button stays disabled until the acknowledgement is
 * ticked, mirroring the official Connectors confirmation.
 *
 * @param props - copy and handlers.
 */
export function McpRiskDialog(props: McpRiskDialogProps): ReactNode {
  const { tt } = props
  const [acknowledged, setAcknowledged] = useState(false)
  const footer = (
    <>
      <button type="button" className="dsm-btn" onClick={props.onCancel}>
        {tt('common.cancel')}
      </button>
      <button
        type="button"
        className="dsm-btn dsm-btnPrimary"
        disabled={!acknowledged}
        onClick={props.onConfirm}
      >
        {props.confirmLabel}
      </button>
    </>
  )
  return (
    <Dialog title={props.title} onClose={props.onCancel} footer={footer} elevated>
      <p className="dsm-noticeLine">{props.body}</p>
      <label className="dsm-checkLabel">
        <input
          className="dsm-check"
          type="checkbox"
          checked={acknowledged}
          onChange={(event) => setAcknowledged(event.target.checked)}
        />
        <span>{tt('mcp.form.riskAck')}</span>
      </label>
    </Dialog>
  )
}

/** Props for {@link McpDeleteDialog}. */
export interface McpDeleteDialogProps {
  readonly tt: Translate
  readonly name: string
  readonly onCancel: () => void
  readonly onConfirm: () => void
}

/**
 * Confirm removal of one custom server row.
 *
 * @param props - copy and handlers.
 */
export function McpDeleteDialog(props: McpDeleteDialogProps): ReactNode {
  const { tt } = props
  const footer = (
    <>
      <button type="button" className="dsm-btn" onClick={props.onCancel}>
        {tt('common.cancel')}
      </button>
      <button type="button" className="dsm-btn dsm-btnPrimary dsm-dangerButton" onClick={props.onConfirm}>
        {tt('mcp.delete.confirm')}
      </button>
    </>
  )
  return (
    <Dialog
      title={tt('mcp.delete.title')}
      onClose={props.onCancel}
      footer={footer}
      elevated
    >
      <p className="dsm-noticeLine">{tt('mcp.delete.body', { name: props.name })}</p>
    </Dialog>
  )
}
