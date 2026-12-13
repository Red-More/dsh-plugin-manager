/**
 * The panel header: title, counters, and the three actions (refresh, settings,
 * upload).
 *
 * The title and both buttons share one row and one height, which is why the
 * buttons take their height from `--dsm-control-h` rather than local padding.
 *
 * @module dsh-plugin-manager/client/components/header
 */

import type { ReactNode } from 'react'
import type { CatalogStats } from '../../shared/types.js'
import type { Translate } from '../hooks.js'
import { RefreshIcon, SlidersGlyph, UploadIcon } from './icons.js'

/** Props for {@link PanelHeader}. */
export interface PanelHeaderProps {
  readonly stats: CatalogStats
  readonly loading: boolean
  readonly tt: Translate
  readonly onRefresh: () => void
  readonly onUpload: () => void
  readonly onOpenSettings: () => void
}

/**
 * Render the header row and the counters line.
 *
 * @param props - counters, loading state and the two actions.
 */
export function PanelHeader(props: PanelHeaderProps): ReactNode {
  const { stats, loading, tt } = props

  return (
    <>
      <div className="dsm-titleRow">
        <h2 className="dsm-title">{tt('title')}</h2>
        <span className="dsm-spacer" />
        <div className="dsm-actions">
          <button
            type="button"
            className="dsm-btn"
            disabled={loading}
            aria-busy={loading}
            title={tt('refresh')}
            onClick={props.onRefresh}
          >
            {loading ? <span className="dsm-spinner" /> : <RefreshIcon />}
            <span>{loading ? tt('refreshing') : tt('refresh')}</span>
          </button>
          <button
            type="button"
            className="dsm-btn"
            title={tt('settings.title')}
            onClick={props.onOpenSettings}
          >
            <SlidersGlyph />
            <span>{tt('settings.title')}</span>
          </button>
          <button type="button" className="dsm-btn dsm-btnPrimary" title={tt('upload')} onClick={props.onUpload}>
            <UploadIcon />
            <span>{tt('upload')}</span>
          </button>
        </div>
      </div>

      <p className="dsm-stats">
        {tt('stats.line', {
          total: stats.total,
          enabled: stats.enabled,
          disabled: stats.disabled,
        })}
      </p>
    </>
  )
}
