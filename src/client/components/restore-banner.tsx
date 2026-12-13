/**
 * The inline reminder for a retired workspace configuration.
 *
 * The modal only asks once per registration; this banner keeps the question
 * reachable afterwards, because dismissing the dialog is not an answer and the
 * countdown keeps running until one is given.
 *
 * @module dsh-plugin-manager/client/components/restore-banner
 */

import type { ReactNode } from 'react'
import type { RestorableInfo } from '../../shared/types.js'
import type { Translate } from '../hooks.js'

/** Props for {@link RestoreBanner}. */
export interface RestoreBannerProps {
  /** The configuration waiting for an answer. */
  readonly info: RestorableInfo
  /** Disable the buttons while a decision is in flight. */
  readonly busy: boolean
  readonly tt: Translate
  /** `true` restores the overrides, `false` lets them age out. */
  readonly onDecide: (restore: boolean) => void
}

/**
 * Render the restore banner.
 *
 * @param props - the pending configuration and the decision callback.
 */
export function RestoreBanner({ info, busy, tt, onDecide }: RestoreBannerProps): ReactNode {
  return (
    <div className="dsm-banner" data-tone="warn">
      <span>{tt('restore.banner', { days: info.remainingDays })}</span>
      <span className="dsm-bannerActions">
        <button type="button" className="dsm-linkBtn" disabled={busy} onClick={() => onDecide(true)}>
          {tt('restore.confirm')}
        </button>
        <button type="button" className="dsm-linkBtn" disabled={busy} onClick={() => onDecide(false)}>
          {tt('restore.discard')}
        </button>
      </span>
    </div>
  )
}
