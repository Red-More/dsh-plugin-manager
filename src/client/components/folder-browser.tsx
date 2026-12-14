/**
 * In-app folder browser.
 *
 * The upload dialog needs a host directory path, and typing one by hand is a poor
 * experience. This browses the host one level at a time through the plugin's own
 * `browse` route, which is safe because that route is loopback-only: the browser
 * and the host are the same machine by construction.
 *
 * @module dsh-plugin-manager/client/components/folder-browser
 */

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import type { BrowsePayload } from '../../shared/types.js'
import type { Api } from '../api.js'
import type { Translate } from '../hooks.js'
import { Dialog } from './dialog.js'
import { FolderGlyph } from './icons.js'

/** Props for the folder browser. */
export interface FolderBrowserProps {
  readonly api: Api
  readonly tt: Translate
  readonly onClose: () => void
  readonly onPick: (path: string) => void
  /**
   * Directory the first listing opens on. Omitted keeps the host's home
   * directory, which is where the upload dialog has always started.
   */
  readonly initialPath?: string
  /** Heading to show instead of the generic browse title. */
  readonly title?: string
}

/** Render the folder browser dialog. */
export function FolderBrowser({ api, tt, onClose, onPick, initialPath, title }: FolderBrowserProps): ReactNode {
  const [listing, setListing] = useState<BrowsePayload | undefined>(undefined)
  const [error, setError] = useState<string | undefined>(undefined)
  const [loading, setLoading] = useState(true)

  const load = useCallback(
    async (target?: string): Promise<void> => {
      setLoading(true)
      setError(undefined)
      try {
        setListing(await api.browse(target))
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : String(caught))
      } finally {
        setLoading(false)
      }
    },
    [api],
  )

  // The starting directory is read once, at mount. A caller that changes
  // `initialPath` while the dialog is open is re-mounting it rather than
  // steering a live listing, and reading the prop here instead of closing over
  // it keeps `load` dependent on `api` alone: otherwise a parent re-render could
  // replay the first request and undo the navigation the user has already done.
  const initialRef = useRef(initialPath)
  useEffect(() => {
    void load(initialRef.current)
  }, [load])

  return (
    <Dialog
      title={title ?? tt('browse.title')}
      elevated
      onClose={onClose}
      footer={
        <>
          <button type="button" className="dsm-btn" onClick={onClose}>
            {tt('common.cancel')}
          </button>
          <button
            type="button"
            className="dsm-btn dsm-btnPrimary"
            disabled={listing === undefined}
            onClick={() => {
              if (listing !== undefined) onPick(listing.path)
            }}
          >
            {tt('browse.choose')}
          </button>
        </>
      }
    >
      {listing === undefined ? null : (
        <div className="dsm-crumbs">
          {listing.crumbs.map((crumb, index) => (
            <span key={crumb.path}>
              {index > 0 ? <span aria-hidden="true"> / </span> : null}
              <button type="button" className="dsm-crumb" onClick={() => void load(crumb.path)}>
                {crumb.name}
              </button>
            </span>
          ))}
        </div>
      )}

      {error === undefined ? null : (
        <div className="dsm-banner" data-tone="error">
          {error}
        </div>
      )}

      <div className="dsm-browseList">
        {loading ? (
          <div className="dsm-empty">{tt('browse.loading')}</div>
        ) : listing === undefined || listing.entries.length === 0 ? (
          <div className="dsm-empty">{tt('browse.empty')}</div>
        ) : (
          listing.entries.map((entry) => (
            <button
              key={entry.path}
              type="button"
              className="dsm-browseItem"
              title={entry.path}
              onClick={() => void load(entry.path)}
            >
              <FolderGlyph />
              <span>{entry.name}</span>
            </button>
          ))
        )}
      </div>
    </Dialog>
  )
}
