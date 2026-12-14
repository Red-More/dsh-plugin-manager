/**
 * The cleanup section of the settings dialog.
 *
 * The report is fetched when the dialog opens, so the numbers match what the
 * host would delete right now. Deletion needs a second click and lists the
 * affected paths inline instead of opening another modal: the settings dialog is
 * already a modal, and a modal inside a modal is a keyboard trap.
 *
 * @module dsh-plugin-manager/client/components/cleanup-panel
 */

import { useCallback, useEffect, useState, type ReactNode } from 'react'
import type { CleanupKind, CleanupReport } from '../../shared/types.js'
import type { Api } from '../api.js'
import type { Translate } from '../hooks.js'

/** Paths listed in a confirmation before the list is cut short. */
const LIST_LIMIT = 8

/** Props for {@link CleanupSection}. */
export interface CleanupSectionProps {
  readonly report: CleanupReport | undefined
  readonly busy: boolean
  /** Records removed by the last action, if any. */
  readonly done: number | undefined
  readonly error: string | undefined
  readonly tt: Translate
  readonly onRun: (kind: CleanupKind) => void
}

/** One cleanup category with its inline confirmation. */
function CleanupRow({
  label,
  paths,
  kind,
  busy,
  tt,
  onRun,
}: {
  readonly label: string
  readonly paths: readonly string[]
  readonly kind: CleanupKind
  readonly busy: boolean
  readonly tt: Translate
  readonly onRun: (kind: CleanupKind) => void
}): ReactNode {
  const [confirming, setConfirming] = useState(false)

  return (
    <div className="dsm-cleanItem">
      <div className="dsm-cleanHead">
        <span className="dsm-cleanLabel" title={label}>
          {label}
        </span>
        {paths.length === 0 || confirming ? null : (
          <button type="button" className="dsm-btn" disabled={busy} onClick={() => setConfirming(true)}>
            {tt('settings.cleanup.run')}
          </button>
        )}
      </div>
      {confirming ? (
        <div className="dsm-cleanConfirm">
          <p className="dsm-hint">{tt('settings.cleanup.confirmHint', { count: paths.length })}</p>
          <ul className="dsm-cleanPaths">
            {paths.slice(0, LIST_LIMIT).map((entry) => (
              <li key={entry} title={entry}>
                {entry}
              </li>
            ))}
          </ul>
          {paths.length > LIST_LIMIT ? (
            <p className="dsm-hint">{tt('settings.cleanup.more', { count: paths.length - LIST_LIMIT })}</p>
          ) : null}
          <div className="dsm-bannerActions">
            <button type="button" className="dsm-linkBtn" disabled={busy} onClick={() => setConfirming(false)}>
              {tt('common.cancel')}
            </button>
            <button
              type="button"
              className="dsm-btn dsm-btnDanger"
              disabled={busy}
              onClick={() => {
                setConfirming(false)
                onRun(kind)
              }}
            >
              {tt('settings.cleanup.confirm')}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  )
}

/**
 * Render the cleanup section from a report.
 *
 * @param props - the report, the busy/done state and the run callback.
 */
export function CleanupSection({ report, busy, done, error, tt, onRun }: CleanupSectionProps): ReactNode {
  const missing = report?.missingRoots ?? []
  const stale = report?.staleSkills ?? []
  const retired = report?.retired ?? []
  const missingRecords = missing.reduce((total, entry) => total + entry.records, 0)

  return (
    <section className="dsm-settingsSection">
      <h4 className="dsm-settingsTitle">{tt('settings.cleanup')}</h4>
      <p className="dsm-hint">{tt('settings.cleanupHint')}</p>

      {error === undefined ? null : (
        <div className="dsm-banner" data-tone="error">
          {error}
        </div>
      )}

      {report === undefined ? (
        <p className="dsm-hint">{tt('settings.cleanup.loading')}</p>
      ) : (
        <>
          <CleanupRow
            label={tt('settings.cleanup.missingRoots', { roots: missing.length, records: missingRecords })}
            paths={missing.map((entry) => entry.root)}
            kind="missing-roots"
            busy={busy}
            tt={tt}
            onRun={onRun}
          />
          <CleanupRow
            label={tt('settings.cleanup.staleSkills', { skills: stale.length, records: stale.length })}
            paths={stale.map((entry) => `${entry.name} · ${entry.root}`)}
            kind="stale-skills"
            busy={busy}
            tt={tt}
            onRun={onRun}
          />
          <div className="dsm-cleanItem">
            <div className="dsm-cleanHead">
              <span className="dsm-cleanLabel">{tt('settings.cleanup.retired', { roots: retired.length })}</span>
            </div>
            <p className="dsm-hint">{tt('settings.cleanup.retiredHint')}</p>
            {retired.length === 0 ? null : (
              <ul className="dsm-retiredList">
                {retired.map((entry) => (
                  <li key={entry.root} className="dsm-retiredRow">
                    <span className="dsm-retiredPath" title={entry.root}>
                      {entry.title ?? entry.root}
                    </span>
                    <span className="dsm-retiredMeta">
                      {tt('settings.cleanup.retiredEntry', {
                        days: entry.remainingDays,
                        records: entry.records,
                      })}
                    </span>
                    {entry.names.length === 0 ? null : (
                      <span className="dsm-retiredNames" title={entry.names.join(', ')}>
                        {entry.names.join(', ')}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
          {missing.length === 0 && stale.length === 0 ? (
            <p className="dsm-hint">{tt('settings.cleanup.none')}</p>
          ) : null}
          {report.collapsed > 0 ? (
            <p className="dsm-hint">{tt('settings.cleanup.collapsed', { count: report.collapsed })}</p>
          ) : null}
        </>
      )}

      {done === undefined ? null : <p className="dsm-hint">{tt('settings.cleanup.done', { count: done })}</p>}
    </section>
  )
}

/** Load the report and run the cleanups. */
export function CleanupPanel({ api, tt }: { readonly api: Api; readonly tt: Translate }): ReactNode {
  const [report, setReport] = useState<CleanupReport | undefined>(undefined)
  const [error, setError] = useState<string | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<number | undefined>(undefined)

  const failed = useCallback(
    (caught: unknown): string => tt('settings.cleanup.failed', { error: caught instanceof Error ? caught.message : String(caught) }),
    [tt],
  )

  useEffect(() => {
    let alive = true
    api
      .cleanup()
      .then((next) => {
        if (alive) setReport(next)
      })
      .catch((caught: unknown) => {
        if (alive) setError(failed(caught))
      })
    return () => {
      alive = false
    }
  }, [api, failed])

  const run = (kind: CleanupKind): void => {
    setBusy(true)
    setError(undefined)
    api
      .cleanupRemove(kind)
      .then((result) => {
        setDone(result.removed)
        return api.cleanup()
      })
      .then(setReport)
      .catch((caught: unknown) => setError(failed(caught)))
      .finally(() => setBusy(false))
  }

  return <CleanupSection report={report} busy={busy} done={done} error={error} tt={tt} onRun={run} />
}
