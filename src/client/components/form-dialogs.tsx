/**
 * The three form dialogs: edit, create and confirm-delete.
 *
 * @module dsh-plugin-manager/client/components/form-dialogs
 */

import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { SKILL_NAME_RE } from '../../shared/constants.js'
import type { SkillRow } from '../../shared/types.js'
import type { Api } from '../api.js'
import type { Translate } from '../hooks.js'
import { Dialog } from './dialog.js'

/** The editable fields of one skill. */
interface Draft {
  readonly description: string
  readonly whenToUse: string
  readonly content: string
}

/** Props for the editor. */
export interface EditDialogProps {
  readonly api: Api
  readonly tt: Translate
  readonly row: SkillRow
  readonly workspace: string | undefined
  readonly onClose: () => void
  readonly onSaved: () => void
}

/** Render the editor. */
export function EditDialog({ api, tt, row, workspace, onClose, onSaved }: EditDialogProps): ReactNode {
  const [draft, setDraft] = useState<Draft | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | undefined>(undefined)

  useEffect(() => {
    const skillPath = row.path
    if (skillPath === null) return undefined
    let live = true
    void api
      .read(row.name, skillPath, workspace)
      .then((payload) => {
        if (!live) return
        setDraft({ description: payload.description, whenToUse: payload.whenToUse ?? '', content: payload.content })
      })
      .catch((caught: unknown) => {
        if (live) setError(caught instanceof Error ? caught.message : String(caught))
      })
    return () => {
      live = false
    }
  }, [api, row.name, row.path, workspace])

  const submit = useCallback(async (): Promise<void> => {
    const skillPath = row.path
    if (draft === undefined || skillPath === null) return
    if (draft.description.trim() === '') {
      setError(tt('create.description'))
      return
    }
    setBusy(true)
    setError(undefined)
    try {
      await api.update({
        name: row.name,
        path: skillPath,
        description: draft.description.trim(),
        whenToUse: draft.whenToUse.trim() === '' ? undefined : draft.whenToUse.trim(),
        content: draft.content,
        workspace,
      })
      onSaved()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(false)
    }
  }, [api, draft, onSaved, row.name, row.path, tt, workspace])

  return (
    <Dialog
      title={tt('edit.title')}
      wide
      onClose={onClose}
      footer={
        <>
          <button type="button" className="dsm-btn" onClick={onClose}>
            {tt('common.cancel')}
          </button>
          <button
            type="button"
            className="dsm-btn dsm-btnPrimary"
            disabled={busy || draft === undefined}
            onClick={() => void submit()}
          >
            {busy ? <span className="dsm-spinner" /> : null}
            {tt('edit.submit')}
          </button>
        </>
      }
    >
      {error === undefined ? null : (
        <div className="dsm-banner" data-tone="error">
          {error}
        </div>
      )}
      {draft === undefined ? (
        <div className="dsm-empty">{tt('browse.loading')}</div>
      ) : (
        <>
          <label className="dsm-field">
            <span className="dsm-label">{tt('create.description')}</span>
            <input
              className="dsm-input"
              value={draft.description}
              onChange={(event) => setDraft({ ...draft, description: event.target.value })}
            />
          </label>
          <label className="dsm-field">
            <span className="dsm-label">{tt('create.whenToUse')}</span>
            <input
              className="dsm-input"
              value={draft.whenToUse}
              onChange={(event) => setDraft({ ...draft, whenToUse: event.target.value })}
            />
          </label>
          <label className="dsm-field">
            <span className="dsm-label">{tt('create.content')}</span>
            <textarea
              className="dsm-textarea"
              value={draft.content}
              onChange={(event) => setDraft({ ...draft, content: event.target.value })}
            />
          </label>
        </>
      )}
    </Dialog>
  )
}

/** Props for the create form. */
export interface CreateDialogProps {
  readonly api: Api
  readonly tt: Translate
  readonly draft: SkillRow | undefined
  readonly workspace: string | undefined
  readonly onClose: () => void
  readonly onCreated: () => void
}

/** Render the create form, optionally seeded from an existing row. */
export function CreateDialog({ api, tt, draft: template, workspace, onClose, onCreated }: CreateDialogProps): ReactNode {
  const [name, setName] = useState(template === undefined ? '' : `${template.name}-copy`)
  const [description, setDescription] = useState(template?.description ?? '')
  const [whenToUse, setWhenToUse] = useState(template?.whenToUse ?? '')
  const [content, setContent] = useState('')
  const [target, setTarget] = useState<'global' | 'workspace'>('workspace')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | undefined>(undefined)

  const nameValid = SKILL_NAME_RE.test(name)
  const canSubmit = !busy && nameValid && description.trim() !== ''

  const submit = useCallback(async (): Promise<void> => {
    setBusy(true)
    setError(undefined)
    try {
      await api.create({
        target,
        name,
        description: description.trim(),
        whenToUse: whenToUse.trim() === '' ? undefined : whenToUse.trim(),
        content,
        workspace,
      })
      onCreated()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(false)
    }
  }, [api, content, description, name, onCreated, target, whenToUse, workspace])

  return (
    <Dialog
      title={tt('create.title')}
      wide
      onClose={onClose}
      footer={
        <>
          <button type="button" className="dsm-btn" onClick={onClose}>
            {tt('common.cancel')}
          </button>
          <button type="button" className="dsm-btn dsm-btnPrimary" disabled={!canSubmit} onClick={() => void submit()}>
            {busy ? <span className="dsm-spinner" /> : null}
            {tt('create.submit')}
          </button>
        </>
      }
    >
      {error === undefined ? null : (
        <div className="dsm-banner" data-tone="error">
          {error}
        </div>
      )}
      <label className="dsm-field">
        <span className="dsm-label">{tt('upload.nameLabel')}</span>
        {/* The naming rule is stated only when it was broken. A permanent hint
            under a filled-in field is noise: the field already shows a correct
            value, so the sentence explains nothing. */}
        <input
          className="dsm-input"
          value={name}
          spellCheck={false}
          aria-invalid={!nameValid}
          onChange={(event) => setName(event.target.value)}
        />
        {nameValid ? null : <span className="dsm-hintError">{tt('common.nameInvalid')}</span>}
      </label>
      <label className="dsm-field">
        <span className="dsm-label">{tt('create.description')}</span>
        <input className="dsm-input" value={description} onChange={(event) => setDescription(event.target.value)} />
      </label>
      <label className="dsm-field">
        <span className="dsm-label">{tt('create.whenToUse')}</span>
        <input className="dsm-input" value={whenToUse} onChange={(event) => setWhenToUse(event.target.value)} />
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
      <label className="dsm-field">
        <span className="dsm-label">{tt('create.content')}</span>
        <textarea className="dsm-textarea" value={content} onChange={(event) => setContent(event.target.value)} />
      </label>
    </Dialog>
  )
}

/** Props for the delete confirmation. */
export interface ConfirmDeleteDialogProps {
  readonly api: Api
  readonly tt: Translate
  readonly row: SkillRow
  readonly workspace: string | undefined
  readonly onClose: () => void
  readonly onDeleted: () => void
}

/** Render the delete confirmation. */
export function ConfirmDeleteDialog({ api, tt, row, workspace, onClose, onDeleted }: ConfirmDeleteDialogProps): ReactNode {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | undefined>(undefined)

  const confirm = useCallback(async (): Promise<void> => {
    const skillPath = row.path
    if (skillPath === null) return
    setBusy(true)
    setError(undefined)
    try {
      await api.remove(row.name, skillPath, workspace)
      onDeleted()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(false)
    }
  }, [api, onDeleted, row.name, row.path, workspace])

  return (
    <Dialog
      title={tt('delete.title')}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="dsm-btn" onClick={onClose}>
            {tt('common.cancel')}
          </button>
          <button type="button" className="dsm-btn dsm-btnDanger" disabled={busy} onClick={() => void confirm()}>
            {busy ? <span className="dsm-spinner" /> : null}
            {tt('common.confirm')}
          </button>
        </>
      }
    >
      {error === undefined ? null : (
        <div className="dsm-banner" data-tone="error">
          {error}
        </div>
      )}
      {/* A linked skill is only a link: deleting it must not sound like it
          deletes the source folder the user keeps elsewhere. */}
      <p className="dsm-hint">
        {tt(row.linked ? 'delete.confirmLinked' : 'delete.confirm', { name: row.name })}
      </p>
    </Dialog>
  )
}
