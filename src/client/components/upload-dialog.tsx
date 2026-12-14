/**
 * The upload dialog.
 *
 * Three sources converge on one request: a GitHub URL, a host folder path, or an
 * archive read in the browser. The name and install location are collected the
 * same way for all three, so the modes differ only in how the bundle is obtained,
 * mirroring how the Host separates "prepare" from "write".
 *
 * Two things made this more than a form:
 *
 * - **A source may hold several skills.** A folder a user points at is often a
 *   collection (`skills/<name>/SKILL.md`), and a ZIP made from a saved folder has
 *   the same shape. So a folder or archive is *detected* first (`POST /detect`),
 *   which reports every bundle inside it; each becomes one row with its own name
 *   field, prefilled from the skill's own directory. Installing then sends the
 *   whole row set as one request, so a collection arrives in one action.
 * - **Where and how it lands is a policy.** The target picks global or workspace,
 *   the home picks `.dsh` or `.agents`, and the method picks a copy or a link.
 *   All three are prefilled from the settings defaults, and changing one is a
 *   per-upload override that never writes back to the settings — a form field
 *   silently becoming a new global default is exactly the surprise to avoid.
 *
 * @module dsh-plugin-manager/client/components/upload-dialog
 */

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { SKILL_NAME_RE } from '../../shared/constants.js'
import type { InstallHome, InstallMode, Settings } from '../../shared/settings.js'
import type { DetectedSkill, InstallResult, ListPayload } from '../../shared/types.js'
import type { Api } from '../api.js'
import type { Translate } from '../hooks.js'
import { Dialog } from './dialog.js'
import { FolderBrowser } from './folder-browser.js'
import { bulkPicked, installableCount, isPicked, rowsToInstall, togglePicked } from './upload-selection.js'

/** The three ways to supply a bundle. */
type SourceMode = 'github' | 'folder' | 'zip'

/** One row of the detected-skill list: a bundle plus the name to install it as. */
interface DetectedRow {
  /** The source root reported by the scan. */
  readonly sourcePath: string
  /** What the scan called it, so a rename can be told apart from the default. */
  readonly suggested: string
  /** The current name, which the user may have changed. */
  readonly description: string
  readonly files: number
  readonly declaredName: string | null
}

/** Props for the upload dialog. */
export interface UploadDialogProps {
  readonly api: Api
  readonly tt: Translate
  readonly payload: ListPayload | undefined
  /** The stored preferences, so the two policy fields can be prefilled. */
  readonly settings: Settings | undefined
  readonly onClose: () => void
  readonly onInstalled: () => void
}

/** Read a file as bare base64. */
async function readBase64(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  let binary = ''
  const chunk = 0x8000
  for (let offset = 0; offset < bytes.length; offset += chunk) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunk))
  }
  return btoa(binary)
}

/**
 * Whether a keystroke-level URL is worth a detection request.
 *
 * Parsing with `URL` and checking the host is the cheapest honest test: the name
 * is no longer guessed from the path here (the host reports what the repository
 * actually declares), so all this decides is "ask now, or wait for more typing".
 *
 * @param value - the URL field's current text.
 * @returns whether a detection attempt makes sense.
 */
function isGithubUrl(value: string): boolean {
  try {
    const parsed = new URL(value)
    const host = parsed.hostname.toLowerCase()
    return host === 'github.com' || host === 'www.github.com' || host === 'raw.githubusercontent.com'
  } catch {
    return false
  }
}

/** The label of the folder a detected skill lives in, for the row's tooltip. */
function sourceLabel(dir: string): string {
  return dir === '' ? '.' : dir
}

/**
 * Render the upload dialog.
 *
 * @param props - the API client, the translator, the settings and the handlers.
 */
export function UploadDialog({ api, tt, payload, settings, onClose, onInstalled }: UploadDialogProps): ReactNode {
  const [mode, setMode] = useState<SourceMode>('github')
  const [githubUrl, setGithubUrl] = useState('')
  const [folderPath, setFolderPath] = useState('')
  const [zipBase64, setZipBase64] = useState('')
  const [zipName, setZipName] = useState('')
  const [target, setTarget] = useState<'global' | 'workspace'>('workspace')
  /** `undefined` means "follow the settings default for the current target". */
  const [homeChoice, setHomeChoice] = useState<InstallHome | undefined>(undefined)
  const [modeChoice, setModeChoice] = useState<InstallMode | undefined>(undefined)
  const [browsing, setBrowsing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | undefined>(undefined)
  const [result, setResult] = useState<InstallResult | undefined>(undefined)

  /** The detected bundles of a folder or archive, and the names chosen for them. */
  const [detected, setDetected] = useState<readonly DetectedRow[]>([])
  /**
   * Whether a detection is in flight.
   *
   * Deliberately not rendered as visible text: a scan of a local folder finishes
   * in milliseconds, and a label that flashes on every keystroke is noise. It is
   * exposed as `aria-busy` on the source field instead, so a slow GitHub fetch is
   * still announced to assistive technology.
   */
  const [detecting, setDetecting] = useState(false)
  const [detectError, setDetectError] = useState<string | undefined>(undefined)
  const [names, setNames] = useState<Record<string, string>>({})
  /**
   * Which detected rows the user has ticked.
   *
   * Keyed by source root rather than held as a list of indexes, because the rows
   * are rebuilt from every re-detection and an index would then point at a
   * different skill. Every fresh scan selects everything: the common case is
   * "install what you found", and deselecting is the exception.
   */
  const [picked, setPicked] = useState<Record<string, boolean>>({})
  /** What the warnings of the last scan were, shown under the list. */
  const [detectWarnings, setDetectWarnings] = useState<readonly string[]>([])

  // A stale detection must not fill the form after the user moved on: the
  // generation counter is what makes "the last answer wins" explicit.
  const detectGeneration = useRef(0)

  const defaults = settings?.install[target] ?? { home: 'dsh', mode: 'copy' }
  const home = homeChoice ?? defaults.home
  const installMode = modeChoice ?? defaults.mode
  // Only a folder install has a source directory a link could point at; a zip or
  // a GitHub download has none, so the method control says so instead of letting
  // the user choose something the host would have to silently downgrade.
  const linkable = mode === 'folder'

  /**
   * The rows that would actually be installed, with a usable name.
   *
   * All three sources end up here: GitHub detection answers one row too, so the
   * name field and the list are the same controls whatever the source is. The
   * dialog used to carry a separate name field for GitHub, which meant the three
   * modes looked like three different products.
   */
  const installable = useMemo(
    () => rowsToInstall(detected, names, picked),
    [detected, names, picked],
  )

  /** How many rows could be installed at all, ignoring the ticks. */
  const selectable = useMemo(() => installableCount(detected, names), [detected, names])

  const canSubmit = useMemo(() => {
    if (busy) return false
    if (detected.length === 0) return false
    return installable.length > 0
  }, [busy, detected.length, installable.length])

  /**
   * Detect the skills a source holds.
   *
   * Called when the source changes rather than on submit: the point of detection
   * is to show the user what is inside *before* anything is installed, and to
   * prefill names so a collection needs no typing at all. All three sources go
   * through it, so the list below is the one place a name is decided.
   *
   * A GitHub detection costs a network round-trip, so it waits for something that
   * parses as a GitHub link: probing an incomplete URL would fire a request per
   * keystroke and show a failure for a URL that is merely unfinished.
   */
  const detect = useCallback(async (): Promise<void> => {
    const folder = folderPath.trim()
    const github = githubUrl.trim()
    if (mode === 'folder' && folder === '') return
    if (mode === 'zip' && zipBase64 === '') return
    if (mode === 'github' && !isGithubUrl(github)) return

    detectGeneration.current += 1
    const mine = detectGeneration.current
    setDetecting(true)
    setDetectError(undefined)
    try {
      const scan = await api.detect(
        mode === 'github'
          ? { sourceType: 'github', githubUrl: github }
          : mode === 'folder'
            ? { sourceType: 'folder', folderPath: folder }
            : { sourceType: 'zip', zipBase64 },
      )
      if (detectGeneration.current !== mine) return
      setDetected(
        scan.skills.map((skill: DetectedSkill) => ({
          sourcePath: skill.dir,
          suggested: skill.name,
          description: skill.description,
          files: skill.files,
          declaredName: skill.declaredName,
        })),
      )
      // Names start from what the scan suggested, so the common case is "press
      // install". They live in their own map, keyed by source root, so a
      // re-detection keeps any rename the user already made.
      setNames((current) => {
        const next: Record<string, string> = {}
        for (const skill of scan.skills) next[skill.dir] = current[skill.dir] ?? skill.name
        return next
      })
      // Every found skill starts selected; a re-detection keeps the user's ticks
      // for the roots that are still there and selects the new ones.
      setPicked((current) => {
        const next: Record<string, boolean> = {}
        for (const skill of scan.skills) next[skill.dir] = current[skill.dir] !== false
        return next
      })
      setDetectWarnings(scan.warnings)
    } catch (caught) {
      if (detectGeneration.current !== mine) return
      setDetected([])
      setNames({})
      setPicked({})
      setDetectWarnings([])
      setDetectError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      if (detectGeneration.current === mine) setDetecting(false)
    }
  }, [api, folderPath, githubUrl, mode, zipBase64])

  // Detection is trailing: typing a path one character at a time would otherwise
  // fire a scan per keystroke, each reading the whole folder. A GitHub URL gets a
  // longer delay because each attempt is a network call.
  useEffect(() => {
    const handle = setTimeout(() => void detect(), mode === 'github' ? 600 : 320)
    return () => clearTimeout(handle)
  }, [detect, mode])

  // Switching source drops the old answer: a folder's skills are not the zip's.
  useEffect(() => {
    detectGeneration.current += 1
    setDetected([])
    setNames({})
    setPicked({})
    setDetectError(undefined)
    setDetectWarnings([])
    setResult(undefined)
    setError(undefined)
  }, [mode])

  const submit = useCallback(async (): Promise<void> => {
    setBusy(true)
    setError(undefined)
    setResult(undefined)
    try {
      const outcome = await api.install({
        target,
        // `home` and `mode` are sent only when the user changed them away from
        // the settings defaults, so the host's policy stays the single source of
        // truth for "what the default is".
        ...(homeChoice === undefined ? {} : { home: homeChoice }),
        ...(modeChoice === undefined ? {} : { mode: modeChoice }),
        sourceType: mode,
        // The name always comes from the detected row, whatever the source: there
        // is exactly one place that decides what a skill is called here.
        ...(mode === 'github'
          ? {
              githubUrl: githubUrl.trim(),
              ...(installable[0] === undefined
                ? {}
                : { name: names[installable[0].sourcePath] ?? installable[0].suggested }),
            }
          : mode === 'folder'
            ? {
                folderPath: folderPath.trim(),
                items: installable.map((row) => ({
                  sourcePath: row.sourcePath,
                  name: names[row.sourcePath] ?? row.suggested,
                })),
              }
            : {
                zipBase64,
                items: installable.map((row) => ({
                  sourcePath: row.sourcePath,
                  name: names[row.sourcePath] ?? row.suggested,
                })),
              }),
      })
      setResult(outcome)
      onInstalled()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(false)
    }
  }, [
    api,
    folderPath,
    githubUrl,
    homeChoice,
    installMode,
    installable,
    mode,
    modeChoice,
    names,
    onInstalled,
    target,
    zipBase64,
  ])

  const homeLabel = home === 'agents' ? '.agents' : '.dsh'
  // The resolved destination is spelled out rather than left to be inferred from
  // two segmented controls: the same pair of choices means four different
  // directories, and the one that will actually be written is the answer to the
  // question the user has.
  const resolvedRoot = tt(target === 'global' ? 'upload.resolvedGlobal' : 'upload.resolvedWorkspace', {
    home: homeLabel,
  })

  return (
    <>
      <Dialog
        title={tt('upload.title')}
        onClose={onClose}
        footer={
          <>
            <button type="button" className="dsm-btn" onClick={onClose}>
              {tt('common.cancel')}
            </button>
            <button
              type="button"
              className="dsm-btn dsm-btnPrimary"
              disabled={!canSubmit}
              onClick={() => void submit()}
            >
              {busy ? <span className="dsm-spinner" /> : null}
              {busy
                ? tt('upload.submitting')
                : mode === 'github' || installable.length <= 1
                  ? tt('upload.submit')
                  : tt('upload.installAll', { count: installable.length })}
            </button>
          </>
        }
      >
        <div className="dsm-tabs" role="tablist">
          {(['github', 'folder', 'zip'] as const).map((entry) => (
            <button
              key={entry}
              type="button"
              role="tab"
              className="dsm-tabBtn"
              data-active={mode === entry ? 'true' : undefined}
              aria-selected={mode === entry}
              onClick={() => setMode(entry)}
            >
              {entry === 'github'
                ? tt('upload.sourceGithub')
                : entry === 'folder'
                  ? tt('upload.sourceFolder')
                  : tt('upload.sourceZip')}
            </button>
          ))}
        </div>

        {/* The URL field is one more source row: same label, same input, same
            single path row as the folder and archive pickers. The name is not
            asked for here any more -- it belongs to the detected list below,
            which is what makes the three sources behave identically. */}
        {mode === 'github' ? (
          <div className="dsm-field">
            <span className="dsm-label">{tt('upload.githubLabel')}</span>
            <div className="dsm-pathRow">
              <input
                className="dsm-input"
                value={githubUrl}
                spellCheck={false}
                placeholder="https://github.com/owner/repo/blob/main/skill/SKILL.md"
                title={githubUrl}
                aria-busy={detecting}
                onChange={(event) => setGithubUrl(event.target.value)}
              />
            </div>
          </div>
        ) : null}

        {mode === 'folder' ? (
          <div className="dsm-field">
            <span className="dsm-label">{tt('upload.folderLabel')}</span>
            {/* One path row shape for every source: the field types a path and
                the button picks one. The folder and the archive share it so the
                two modes cannot look like different products. */}
            <div className="dsm-pathRow">
              <input
                className="dsm-input"
                value={folderPath}
                spellCheck={false}
                placeholder={tt('upload.folderPlaceholder')}
                title={folderPath}
                aria-busy={detecting}
                onChange={(event) => setFolderPath(event.target.value)}
              />
              <button type="button" className="dsm-btn" onClick={() => setBrowsing(true)}>
                {tt('upload.pickFolder')}
              </button>
            </div>
          </div>
        ) : null}

        {mode === 'zip' ? (
          <div className="dsm-field">
            <span className="dsm-label">{tt('upload.zipLabel')}</span>
            {/* The same row as the folder field: a read-only-looking text field
                carrying the chosen file, plus one button that opens the picker.
                A bare `<input type="file">` used to sit here, which at the OS
                control's own width looked nothing like the folder input. */}
            <div className="dsm-pathRow">
              <input
                className="dsm-input"
                value={zipName}
                readOnly
                spellCheck={false}
                placeholder={tt('upload.zipPlaceholder')}
                title={zipName === '' ? tt('upload.zipEmpty') : zipName}
                onClick={() => document.getElementById('dsm-zip-input')?.click()}
              />
              <button type="button" className="dsm-btn" onClick={() => document.getElementById('dsm-zip-input')?.click()}>
                {tt('upload.pickZip')}
              </button>
              <input
                id="dsm-zip-input"
                className="dsm-hiddenFile"
                type="file"
                accept=".zip"
                onChange={(event) => {
                  const file = event.target.files?.[0]
                  if (file === undefined) {
                    setZipBase64('')
                    setZipName('')
                    return
                  }
                  setZipName(file.name.replace(/\.zip$/i, ''))
                  setZipBase64('')
                  void readBase64(file)
                    .then(setZipBase64)
                    .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : String(caught)))
                }}
              />
            </div>
          </div>
        ) : null}

        {/* A failure is the only thing shown before a list exists, and it carries
            the retry: everything else (the heading, "no SKILL.md found", the
            standalone "detect again") described a result that was not there yet
            and offered an action nobody needed. */}
        {detectError === undefined ? null : (
          <div className="dsm-banner" data-tone="error">
            <span>{tt('upload.detectFailed', { error: detectError })}</span>
            <span className="dsm-bannerActions">
              <button type="button" className="dsm-linkBtn" onClick={() => void detect()}>
                {tt('upload.detectRetry')}
              </button>
            </span>
          </div>
        )}

        {detected.length === 0 ? null : (
          <div className="dsm-field">
            <div className="dsm-detectHead">
              <span className="dsm-label">{tt('upload.itemsLabel')}</span>
              <span className="dsm-detectCount">{tt('upload.detected', { count: detected.length })}</span>
            </div>

            <>
                <div className="dsm-detectList">
                  {detected.map((row) => {
                    const value = names[row.sourcePath] ?? row.suggested
                    const valid = SKILL_NAME_RE.test(value)
                    const checked = isPicked(row, picked)
                    return (
                      <div
                        key={row.sourcePath === '' ? '.' : row.sourcePath}
                        className="dsm-detectRow"
                        data-checked={checked ? 'true' : undefined}
                        data-invalid={valid ? undefined : 'true'}
                        // Clicking anywhere on the row toggles it, so the target is
                        // the row rather than a 13px box; the name field stops the
                        // propagation so editing a name never changes the tick.
                        onClick={() => setPicked((current) => togglePicked(current, row.sourcePath))}
                      >
                        <div className="dsm-detectRowMain">
                          <input
                            type="checkbox"
                            className="dsm-check"
                            checked={checked}
                            aria-label={tt('upload.selectRow', { name: value })}
                            title={tt('upload.selectRow', { name: value })}
                            onClick={(event) => event.stopPropagation()}
                            onChange={(event) =>
                              setPicked((current) => ({ ...current, [row.sourcePath]: event.target.checked }))
                            }
                          />
                          <input
                            className="dsm-input"
                            value={value}
                            spellCheck={false}
                            data-invalid={valid ? undefined : 'true'}
                            aria-invalid={!valid}
                            onClick={(event) => event.stopPropagation()}
                            onChange={(event) =>
                              setNames((current) => ({ ...current, [row.sourcePath]: event.target.value }))
                            }
                          />
                          <span className="dsm-detectMeta">
                            {/* The source root and the file count are what let a
                                user tell two same-named skills apart. */}
                            <span className="dsm-detectSource" title={sourceLabel(row.sourcePath)}>
                              {sourceLabel(row.sourcePath)}
                            </span>
                            <span className="dsm-detectDesc">
                              {tt('upload.detectedFiles', { count: row.files })}
                              {row.declaredName === null ? '' : ` · ${tt('upload.declaredName', { name: row.declaredName })}`}
                            </span>
                          </span>
                        </div>
                        {/* The rule is only worth reading when it was broken. */}
                        {valid ? null : <span className="dsm-hintError">{tt('common.nameInvalid')}</span>}
                      </div>
                    )
                  })}
                </div>
                <div className="dsm-detectActions">
                  <span className="dsm-detectCount">
                    {tt('upload.selectedCount', { selected: installable.length, total: selectable })}
                  </span>
                  <span className="dsm-spacer" />
                  <button
                    type="button"
                    className="dsm-linkBtn"
                    onClick={() => setPicked(bulkPicked(detected, names, picked, 'all'))}
                  >
                    {tt('upload.selectAll')}
                  </button>
                  <button
                    type="button"
                    className="dsm-linkBtn"
                    onClick={() => setPicked(bulkPicked(detected, names, picked, 'invert'))}
                  >
                    {tt('upload.selectInvert')}
                  </button>
                </div>
                <span className="dsm-hint">{tt('upload.selectHint')}</span>
                {detectWarnings.length === 0 ? null : (
                  <div className="dsm-banner" data-tone="warn" title={detectWarnings.join('\n')}>
                    {detectWarnings.join('; ')}
                  </div>
                )}
            </>
          </div>
        )}

        <div className="dsm-field">
          <span className="dsm-label">{tt('upload.targetLabel')}</span>
          <div className="dsm-tabs" role="group" aria-label={tt('upload.targetLabel')}>
            {(['workspace', 'global'] as const).map((entry) => (
              <button
                key={entry}
                type="button"
                className="dsm-tabBtn"
                data-active={target === entry ? 'true' : undefined}
                aria-pressed={target === entry}
                onClick={() => {
                  setTarget(entry)
                  // The two targets have separate defaults, so a policy chosen
                  // for one must not silently carry over to the other.
                  setHomeChoice(undefined)
                  setModeChoice(undefined)
                }}
              >
                {entry === 'global' ? tt('upload.targetGlobal') : tt('upload.targetWorkspace')}
              </button>
            ))}
          </div>
          <span className="dsm-hint">{resolvedRoot}</span>
        </div>

        <div className="dsm-field">
          <span className="dsm-label">{tt('upload.homeLabel')}</span>
          <div className="dsm-tabs" role="group" aria-label={tt('upload.homeLabel')}>
            {(['dsh', 'agents'] as const).map((entry) => (
              <button
                key={entry}
                type="button"
                className="dsm-tabBtn"
                data-active={home === entry ? 'true' : undefined}
                aria-pressed={home === entry}
                onClick={() => setHomeChoice(entry)}
              >
                {entry === 'dsh' ? tt('upload.homeDsh') : tt('upload.homeAgents')}
              </button>
            ))}
          </div>
          {/* Naming which values came from the settings is what keeps a default
              from looking like a choice the user just made. */}
          <span className="dsm-hint">
            {home === defaults.home && installMode === defaults.mode ? tt('upload.fromSettings') : ''}
          </span>
        </div>

        <div className="dsm-field">
          <span className="dsm-label">{tt('upload.modeLabel')}</span>
          <div className="dsm-tabs" role="group" aria-label={tt('upload.modeLabel')}>
            {(['copy', 'link'] as const).map((entry) => (
              <button
                key={entry}
                type="button"
                className="dsm-tabBtn"
                data-active={installMode === entry ? 'true' : undefined}
                aria-pressed={installMode === entry}
                // A zip or GitHub source has no folder to link to, so offering
                // the choice would only promise something the host downgrades.
                disabled={entry === 'link' && !linkable}
                onClick={() => setModeChoice(entry)}
              >
                {entry === 'copy' ? tt('upload.modeCopy') : tt('upload.modeLink')}
              </button>
            ))}
          </div>
          <span className="dsm-hint">
            {installMode === 'link' ? tt('upload.modeLinkHint') : tt('upload.modeCopyHint')}
            {linkable ? '' : ` ${tt('upload.modeLinkFallback')}`}
          </span>
        </div>

        {error === undefined ? null : (
          <div className="dsm-banner" data-tone="error">
            {error}
          </div>
        )}

        {result === undefined ? null : (
          <div className="dsm-banner" data-tone={result.installed.length > 0 ? 'ok' : 'warn'}>
            <div>
              {result.installed.map((entry) => tt('upload.result', { name: entry.name })).join('; ')}
              {result.skipped.map((entry) => tt('upload.skipped', { name: entry.name, reason: entry.reason })).join('; ')}
              {result.warnings.length > 0 ? (
                <div className="dsm-hint">{`${tt('upload.warnings')}: ${result.warnings.join('; ')}`}</div>
              ) : null}
            </div>
          </div>
        )}
      </Dialog>

      {browsing ? (
        <FolderBrowser
          api={api}
          tt={tt}
          initialPath={folderPath.trim() === '' ? undefined : folderPath.trim()}
          onClose={() => setBrowsing(false)}
          onPick={(picked) => {
            setFolderPath(picked)
            // A rename made in the old folder must not follow the new path.
            setNames({})
            setBrowsing(false)
          }}
        />
      ) : null}
    </>
  )
}
