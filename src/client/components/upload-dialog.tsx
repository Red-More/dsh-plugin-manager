/**
 * The upload dialog.
 *
 * Three sources converge on one request: a GitHub URL, a host folder path, or an
 * archive read in the browser. The name and install location are collected the
 * same way for all three, so the modes differ only in how the bundle is obtained,
 * mirroring how the Host separates "prepare" from "write".
 *
 * @module dsh-plugin-manager/client/components/upload-dialog
 */

import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { SKILL_NAME_RE } from '../../shared/constants.js'
import type { InstallResult, ListPayload } from '../../shared/types.js'
import type { Api } from '../api.js'
import type { Translate } from '../hooks.js'
import { Dialog } from './dialog.js'
import { FolderBrowser } from './folder-browser.js'

/** The three ways to supply a bundle. */
type SourceMode = 'github' | 'folder' | 'zip'

/** Props for the upload dialog. */
export interface UploadDialogProps {
  readonly api: Api
  readonly tt: Translate
  readonly payload: ListPayload | undefined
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

/** Suggest a kebab-case name from a URL or path. */
function suggestName(source: string): string {
  const cleaned = source.trim().replace(/[?#].*$/, '').replace(/\/+$/, '')
  const segments = cleaned.split(/[\\/]/)
  const last = segments[segments.length - 1] ?? ''
  const base = last.toLowerCase().replace(/\.md$/i, '')
  const candidate = base === '' || base === 'skill' ? (segments[segments.length - 2] ?? '') : base
  return candidate.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
}

/** Render the upload dialog. */
export function UploadDialog({ api, tt, payload, onClose, onInstalled }: UploadDialogProps): ReactNode {
  const [mode, setMode] = useState<SourceMode>('github')
  const [githubUrl, setGithubUrl] = useState('')
  const [folderPath, setFolderPath] = useState('')
  const [zipBase64, setZipBase64] = useState('')
  const [zipName, setZipName] = useState('')
  const [name, setName] = useState('')
  const [nameTouched, setNameTouched] = useState(false)
  const [target, setTarget] = useState<'global' | 'workspace'>('workspace')
  const [browsing, setBrowsing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | undefined>(undefined)
  const [result, setResult] = useState<InstallResult | undefined>(undefined)

  const source = mode === 'github' ? githubUrl : mode === 'folder' ? folderPath : zipName
  const effectiveName = nameTouched ? name : suggestName(source)
  const nameValid = SKILL_NAME_RE.test(effectiveName)

  const canSubmit = useMemo(() => {
    if (busy || !nameValid) return false
    if (mode === 'github') return githubUrl.trim() !== ''
    if (mode === 'folder') return folderPath.trim() !== ''
    return zipBase64 !== ''
  }, [busy, nameValid, mode, githubUrl, folderPath, zipBase64])

  const submit = useCallback(async (): Promise<void> => {
    setBusy(true)
    setError(undefined)
    setResult(undefined)
    try {
      const outcome = await api.install({
        target,
        name: effectiveName,
        sourceType: mode,
        ...(mode === 'github' ? { githubUrl: githubUrl.trim() } : {}),
        ...(mode === 'folder' ? { folderPath: folderPath.trim() } : {}),
        ...(mode === 'zip' ? { zipBase64 } : {}),
      })
      setResult(outcome)
      onInstalled()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(false)
    }
  }, [api, effectiveName, githubUrl, folderPath, mode, onInstalled, target, zipBase64])

  const workspaces = payload?.workspaces ?? []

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
            <button type="button" className="dsm-btn dsm-btnPrimary" disabled={!canSubmit} onClick={() => void submit()}>
              {busy ? <span className="dsm-spinner" /> : null}
              {busy ? tt('upload.submitting') : tt('upload.submit')}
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
              onClick={() => {
                setMode(entry)
                setError(undefined)
                setResult(undefined)
              }}
            >
              {entry === 'github'
                ? tt('upload.sourceGithub')
                : entry === 'folder'
                  ? tt('upload.sourceFolder')
                  : tt('upload.sourceZip')}
            </button>
          ))}
        </div>

        {mode === 'github' ? (
          <label className="dsm-field">
            <span className="dsm-label">{tt('upload.githubLabel')}</span>
            <input
              className="dsm-input"
              value={githubUrl}
              spellCheck={false}
              placeholder="https://github.com/owner/repo/blob/main/skill/SKILL.md"
              onChange={(event) => setGithubUrl(event.target.value)}
            />
          </label>
        ) : null}

        {mode === 'folder' ? (
          <div className="dsm-field">
            <span className="dsm-label">{tt('upload.folderLabel')}</span>
            <div className="dsm-inputRow">
              <input
                className="dsm-input"
                value={folderPath}
                spellCheck={false}
                placeholder="C:\\path\\to\\my-skill"
                onChange={(event) => setFolderPath(event.target.value)}
              />
              <button type="button" className="dsm-btn" onClick={() => setBrowsing(true)}>
                {tt('upload.pickFolder')}
              </button>
            </div>
          </div>
        ) : null}

        {mode === 'zip' ? (
          <label className="dsm-field">
            <span className="dsm-label">{tt('upload.zipLabel')}</span>
            <input
              className="dsm-input"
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
                void readBase64(file)
                  .then(setZipBase64)
                  .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : String(caught)))
              }}
            />
          </label>
        ) : null}

        <label className="dsm-field">
          <span className="dsm-label">{tt('upload.nameLabel')}</span>
          <input
            className="dsm-input"
            value={effectiveName}
            spellCheck={false}
            onChange={(event) => {
              setNameTouched(true)
              setName(event.target.value)
            }}
          />
          {nameValid ? (
            <span className="dsm-hint">{tt('upload.nameHint')}</span>
          ) : (
            <span className="dsm-hintError">{tt('common.nameInvalid')}</span>
          )}
        </label>

        <label className="dsm-field">
          <span className="dsm-label">{tt('upload.targetLabel')}</span>
          <select
            className="dsm-select"
            value={target}
            onChange={(event) => setTarget(event.target.value as 'global' | 'workspace')}
          >
            <option value="global">{tt('upload.targetGlobal')}</option>
            <option value="workspace">{tt('upload.targetWorkspace')}</option>
          </select>
        </label>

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
          onClose={() => setBrowsing(false)}
          onPick={(picked) => {
            setFolderPath(picked)
            setBrowsing(false)
          }}
        />
      ) : null}
    </>
  )
}