/**
 * The restore question for a workspace whose configuration outlived it.
 *
 * Re-registering a directory asks before its old overrides take effect again: a
 * silent re-activation would be an answer the user never gave. Dismissing the
 * dialog only closes it -- the banner in the panel keeps the question reachable,
 * and the retention countdown keeps running either way.
 *
 * @module dsh-plugin-manager/client/components/restore-dialog
 */

import type { ReactNode } from 'react'
import type { RestorableInfo } from '../../shared/types.js'
import type { Translate } from '../hooks.js'
import { Dialog } from './dialog.js'

/** Props for {@link RestoreDialog}. */
export interface RestoreDialogProps {
  /** The configuration waiting for an answer. */
  readonly info: RestorableInfo
  readonly busy: boolean
  readonly tt: Translate
  /** Close without answering; the banner stays. */
  readonly onClose: () => void
  /** `true` restores the overrides, `false` lets them age out. */
  readonly onDecide: (restore: boolean) => void
}

/**
 * Render the restore question.
 *
 * @param props - the pending configuration and the decision callbacks.
 */
export function RestoreDialog({ info, busy, tt, onClose, onDecide }: RestoreDialogProps): ReactNode {
  const footer = (
    <>
      <button type="button" className="dsm-btn" disabled={busy} onClick={onClose}>
        {tt('common.close')}
      </button>
      <button type="button" className="dsm-btn dsm-btnDanger" disabled={busy} onClick={() => onDecide(false)}>
        {tt('restore.discard')}
      </button>
      <button type="button" className="dsm-btn dsm-btnPrimary" disabled={busy} onClick={() => onDecide(true)}>
        {tt('restore.confirm')}
      </button>
    </>
  )

  return (
    <Dialog title={tt('restore.title')} onClose={onClose} footer={footer}>
      <p className="dsm-noticeLine">{tt('restore.body', { days: info.remainingDays })}</p>
      <p className="dsm-hint">{tt('restore.hint')}</p>
    </Dialog>
  )
}
