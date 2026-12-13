/**
 * The notice shown after a skill is disabled in the workspace.
 *
 * It exists because the two "disable" scopes are not equivalent: a global disable
 * leaves `/name` working, a workspace disable does not (the shadow candidate has
 * no body to serve). The notice is informational -- the action has already been
 * applied -- so every dismissal path only affects the current occurrence:
 *
 * - clicking the text, the backdrop, the close button or `Esc` closes it and
 *   nothing else; the next workspace disable shows it again;
 * - only the explicit "do not show again" control writes the preference, and the
 *   settings dialog can turn it back on.
 *
 * @module dsh-plugin-manager/client/components/notice-dialog
 */

import type { ReactNode } from 'react'
import type { Translate } from '../hooks.js'
import { Dialog } from './dialog.js'

/** Props for {@link WorkspaceDisableNotice}. */
export interface WorkspaceDisableNoticeProps {
  readonly tt: Translate
  /** Dismiss for this occurrence only. */
  readonly onClose: () => void
  /** Dismiss and stop showing the notice in the future. */
  readonly onSilence: () => void
}

/**
 * Render the workspace-disable notice.
 *
 * @param props - the translator plus the two dismissal callbacks.
 */
export function WorkspaceDisableNotice({ tt, onClose, onSilence }: WorkspaceDisableNoticeProps): ReactNode {
  const footer = (
    <>
      <button type="button" className="dsm-linkBtn" onClick={onSilence}>
        {tt('notice.disable.silence')}
      </button>
      <span className="dsm-spacer" />
      <button type="button" className="dsm-btn dsm-btnPrimary" autoFocus onClick={onClose}>
        {tt('notice.disable.ack')}
      </button>
    </>
  )

  return (
    <Dialog title={tt('notice.disable.title')} onClose={onClose} footer={footer}>
      <div className="dsm-noticeBody" onClick={onClose}>
        <p className="dsm-noticeLine">{tt('notice.disable.global')}</p>
        <p className="dsm-noticeLine">{tt('notice.disable.workspace')}</p>
        <p className="dsm-hint">{tt('notice.disable.hint')}</p>
      </div>
    </Dialog>
  )
}
