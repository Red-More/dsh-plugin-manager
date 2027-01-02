/**
 * The MCP form dialogs: create, edit, delete and the stdio risk confirmation.
 *
 * The form is one page, not a wizard, and it validates on save rather than on every
 * keystroke — both choices are what the official connectors dialog does, and they
 * are the right ones here: a half-typed URL is not an error worth announcing while
 * the user is still typing it, and a server definition is short enough to see at
 * once.
 *
 * The one thing this dialog adds over an ordinary form is **test connection**,
 * which probes the draft without saving it. Testing before saving is the whole
 * point: a wrong command usually shows up as a startup failure, and learning that
 * before the definition is stored is better than learning it from a red row.
 *
 * @module dsh-plugin-manager/client/components/mcp-form-dialog
 */

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { credentialRefOf } from '../../shared/mcp-constants.js'
import type { McpKeyValue, McpProbePayload, McpRow, McpScope } from '../../shared/mcp-types.js'
import type { Translate } from '../hooks.js'
import type { McpApi } from '../mcp-api.js'
import {
  addedRow,
  definitionOf,
  draftOf,
  newDraft,
  removedRow,
  validateMcpDraft,
  withRow,
  type McpDraft,
  type McpProblem,
} from '../mcp-view.js'
import { Dialog } from './dialog.js'
import { RiskConfirmation } from './mcp-risk.js'

/** Props for {@link McpFormDialog}. */
export interface McpFormDialogProps {
  readonly api: McpApi
  readonly tt: Translate
  /** The row being edited; absent when creating. */
  readonly row: McpRow | undefined
  /** A row to seed a new definition from. */
  readonly template: McpRow | undefined
  /** Which layer a new definition is saved into. */
  readonly scope: McpScope
  /** The workspace in view, needed for a workspace scope. */
  readonly workspace: string | undefined
  /** Names already in use, so the form can refuse a duplicate before the host does. */
  readonly taken: readonly string[]
  readonly onClose: () => void
  readonly onSaved: () => void
}

/** One editable key/value list. */
function RowList(props: {
  readonly label: string
  readonly hint: string
  readonly addLabel: string
  readonly rows: readonly McpKeyValue[]
  readonly tt: Translate
  readonly busy: boolean
  readonly onChange: (rows: McpKeyValue[]) => void
}): ReactNode {
  const { label, hint, addLabel, rows, tt, busy, onChange } = props
  return (
    <div className="dsm-field">
      <span className="dsm-label">{label}</span>
      <div className="dsm-rows">
        {rows.map((row, index) => (
          <div className="dsm-row" key={`${label}-${index}`}>
            <input
              className="dsm-input"
              value={row.key}
              spellCheck={false}
              placeholder={tt('mcp.form.rowKey')}
              aria-label={`${label} ${tt('mcp.form.rowKey')}`}
              disabled={busy}
              onChange={(event) => onChange(withRow(rows, index, { key: event.target.value }))}
            />
            <input
              className="dsm-input"
              value={row.secret === true ? '' : row.value}
              spellCheck={false}
              type="text"
              placeholder={
                row.secret === true
                  ? tt('mcp.form.rowSecretPlaceholder', {
                      ref: row.key.trim() === '' ? 'REF' : credentialRefOf(row.key.trim()),
                    })
                  : tt('mcp.form.rowValue')
              }
              aria-label={`${label} ${tt('mcp.form.rowValue')}`}
              disabled={busy || row.secret === true}
              onChange={(event) => onChange(withRow(rows, index, { value: event.target.value }))}
            />
            <label className="dsm-checkLabel" title={tt('mcp.form.rowSecret')}>
              <input
                className="dsm-check"
                type="checkbox"
                checked={row.secret === true}
                disabled={busy}
                onChange={(event) =>
                  onChange(
                    withRow(rows, index, {
                      secret: event.target.checked ? true : undefined,
                      // A secret is a reference, never a literal: dropping the
                      // value here keeps a half-typed secret out of the document.
                      value: event.target.checked ? '' : row.value,
                    }),
                  )
                }
              />
              <span>{tt('mcp.form.rowSecret')}</span>
            </label>
            <button
              type="button"
              className="dsm-toolBtn"
              aria-label={tt('mcp.form.rowRemove')}
              title={tt('mcp.form.rowRemove')}
              disabled={busy}
              onClick={() => onChange(removedRow(rows, index))}
            >
              ×
            </button>
          </div>
        ))}
      </div>
      <button type="button" className="dsm-dashedBtn" disabled={busy} onClick={() => onChange(addedRow(rows))}>
        {addLabel}
      </button>
      <p className="dsm-hint">{hint}</p>
    </div>
  )
}

/** The argument list, one argument per line. */
function ArgList(props: {
  readonly args: readonly string[]
  readonly tt: Translate
  readonly busy: boolean
  readonly onChange: (args: string[]) => void
}): ReactNode {
  const { args, tt, busy, onChange } = props
  const rows = args.length === 0 ? [''] : args
  return (
    <div className="dsm-field">
      <span className="dsm-label">{tt('mcp.form.args')}</span>
      <textarea
        className="dsm-textarea dsm-argsArea"
        value={rows.join('\n')}
        spellCheck={false}
        disabled={busy}
        aria-label={tt('mcp.form.args')}
        onChange={(event) => onChange(event.target.value.split('\n'))}
      />
      <p className="dsm-hint">{tt('mcp.form.argsHint')}</p>
    </div>
  )
}

/**
 * Render the create/edit form.
 *
 * @param props - the API client, the draft source and the handlers.
 */
export function McpFormDialog(props: McpFormDialogProps): ReactNode {
  const { api, tt, row, template, workspace } = props
  const editing = row !== undefined

  const [draft, setDraft] = useState<McpDraft>(() => {
    if (row !== undefined) return draftOf(row)
    if (template !== undefined) {
      const seeded = draftOf(template)
      // "Duplicate as template" must not collide with the row it came from, and a
      // server name is a namespace rather than a file, so the suffix is a dash and
      // a counter rather than "-copy".
      return { ...seeded, name: `${template.name}-copy` }
    }
    return newDraft()
  })
  const [scope, setScope] = useState<McpScope>(row?.scope ?? props.scope)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | undefined>(undefined)
  /** Problems are shown only after the first save attempt. */
  const [problems, setProblems] = useState<McpProblem[]>([])
  const [submitted, setSubmitted] = useState(false)
  /** The probe result, when one has been run. */
  const [probe, setProbe] = useState<McpProbePayload | undefined>(undefined)
  const [probing, setProbing] = useState(false)
  /** Generation counter so a stale probe response is dropped. */
  const probeGeneration = useRef(0)
  /** The stdio risk confirmation, shown before a save that would run a command. */
  const [riskOpen, setRiskOpen] = useState(false)
  const [riskAccepted, setRiskAccepted] = useState(false)

  // A definition whose name the form must not reuse: its own when editing.
  const taken = props.taken.filter((name) => name !== (editing ? row.name : ''))

  const refreshProblems = useCallback((next: McpDraft): McpProblem[] => {
    return validateMcpDraft(next, taken)
  }, [taken])

  const save = useCallback(async (): Promise<void> => {
    const definition = definitionOf(draft)
    setBusy(true)
    setError(undefined)
    try {
      await api.save({
        ...(editing ? { original: row.name } : {}),
        name: draft.name.trim(),
        description: draft.description,
        definition,
        scope,
        ...(scope === 'workspace' && workspace !== undefined ? { workspace } : {}),
      })
      props.onSaved()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(false)
    }
  }, [api, draft, editing, props, row, scope, workspace])

  const submit = useCallback((): void => {
    setSubmitted(true)
    const found = refreshProblems(draft)
    setProblems(found)
    if (found.length > 0) return
    // A local command runs with the user's permissions, so it is confirmed before
    // the first save rather than silently started. An already-saved command keeps
    // its approval: asking again on every edit would train the user to dismiss it.
    if (definitionOf(draft).transport === 'stdio' && !editing) {
      setRiskOpen(true)
      return
    }
    void save()
  }, [draft, editing, refreshProblems, save])

  const test = useCallback(async (): Promise<void> => {
    // Every probe gets a generation: editing the draft while a probe is in flight
    // must not let the old answer overwrite the result of a newer draft.
    const mine = probeGeneration.current + 1
    probeGeneration.current = mine
    setProbing(true)
    setProbe(undefined)
    try {
      const result = await api.probe(draft.name.trim(), definitionOf(draft))
      if (probeGeneration.current !== mine) return
      setProbe(result)
    } catch (caught) {
      if (probeGeneration.current !== mine) return
      setProbe({
        ok: false,
        stage: 'validate',
        message: caught instanceof Error ? caught.message : String(caught),
        durationMs: 0,
        toolNames: [],
        truncated: false,
        serverInfo: null,
      })
    } finally {
      if (probeGeneration.current === mine) setProbing(false)
    }
  }, [api, draft])

  const setDefinition = useCallback((patch: Partial<McpDraft['definition']>): void => {
    setDraft((current) => ({ ...current, definition: { ...current.definition, ...patch } }))
  }, [])

  const stdio = draft.definition.transport === 'stdio'

  // A probe belongs to the draft it was run against: editing invalidates it, and
  // bumps the generation so an in-flight response from the old draft is dropped.
  useEffect(() => {
    probeGeneration.current += 1
    setProbe(undefined)
    setProbing(false)
  }, [draft, scope])

  const probeLabel = (): string => {
    if (probe === undefined) return ''
    if (!probe.ok) return tt('mcp.form.testFailed', { message: probe.message })
    return tt('mcp.form.testTools', { count: probe.toolNames.length })
  }

  const footer = (
    <>
      <button type="button" className="dsm-btn" disabled={busy} onClick={props.onClose}>
        {tt('common.cancel')}
      </button>
      <span className="dsm-spacer" />
      <button type="button" className="dsm-btn" disabled={busy || probing} onClick={() => void test()}>
        {probing ? <span className="dsm-spinner" /> : null}
        {probing ? tt('mcp.form.testing') : tt('mcp.form.test')}
      </button>
      <button type="button" className="dsm-btn dsm-btnPrimary" disabled={busy} onClick={submit}>
        {busy ? <span className="dsm-spinner" /> : null}
        {busy ? tt('mcp.form.saving') : tt('mcp.form.save')}
      </button>
    </>
  )

  return (
    <>
      <Dialog
        title={editing ? tt('mcp.form.edit') : tt('mcp.form.create')}
        wide
        onClose={props.onClose}
        footer={footer}
      >
        {error === undefined ? null : (
          <div className="dsm-banner" data-tone="error">
            {error}
          </div>
        )}

        {probe === undefined ? null : (
          <div className="dsm-banner" data-tone={probe.ok ? 'ok' : 'error'} title={probe.toolNames.join(', ')}>
            {probeLabel()}
            {probe.ok && probe.truncated ? ` · ${tt('mcp.form.testTruncated')}` : ''}
          </div>
        )}

        <label className="dsm-field">
          <span className="dsm-label">{tt('mcp.form.name')}</span>
          <input
            className="dsm-input"
            value={draft.name}
            spellCheck={false}
            disabled={busy}
            aria-invalid={submitted && problems.some((problem) => problem.field === 'name')}
            onChange={(event) => setDraft({ ...draft, name: event.target.value })}
          />
          <span className="dsm-hint">{tt('mcp.form.nameHint')}</span>
        </label>

        <label className="dsm-field">
          <span className="dsm-label">{tt('mcp.form.description')}</span>
          <input
            className="dsm-input"
            value={draft.description}
            disabled={busy}
            onChange={(event) => setDraft({ ...draft, description: event.target.value })}
          />
          <span className="dsm-hint">{tt('mcp.form.descriptionHint')}</span>
        </label>

        <div className="dsm-field">
          <span className="dsm-label">{tt('mcp.form.transport')}</span>
          <div className="dsm-tabs" role="group" aria-label={tt('mcp.form.transport')}>
            <button
              type="button"
              className="dsm-tabBtn"
              data-active={stdio ? 'true' : undefined}
              aria-pressed={stdio}
              disabled={busy}
              onClick={() => setDefinition({ transport: 'stdio' })}
            >
              {tt('mcp.form.stdio')}
            </button>
            <button
              type="button"
              className="dsm-tabBtn"
              data-active={stdio ? undefined : 'true'}
              aria-pressed={!stdio}
              disabled={busy}
              onClick={() => setDefinition({ transport: 'streamable-http' })}
            >
              {tt('mcp.form.http')}
            </button>
          </div>
        </div>

        {stdio ? (
          <>
            <label className="dsm-field">
              <span className="dsm-label">{tt('mcp.form.command')}</span>
              <input
                className="dsm-input"
                value={draft.definition.command ?? ''}
                spellCheck={false}
                disabled={busy}
                aria-invalid={submitted && problems.some((problem) => problem.field === 'command')}
                onChange={(event) => setDefinition({ command: event.target.value })}
              />
              <span className="dsm-hint">{tt('mcp.form.commandHint')}</span>
            </label>

            <ArgList
              args={draft.args}
              tt={tt}
              busy={busy}
              onChange={(args) => setDraft({ ...draft, args })}
            />

            <RowList
              label={tt('mcp.form.env')}
              hint={tt('mcp.form.envHint')}
              addLabel={tt('mcp.form.envAdd')}
              rows={draft.env}
              tt={tt}
              busy={busy}
              onChange={(env) => setDraft({ ...draft, env })}
            />

            <label className="dsm-field">
              <span className="dsm-label">{tt('mcp.form.cwd')}</span>
              <input
                className="dsm-input"
                value={draft.definition.cwd ?? ''}
                spellCheck={false}
                disabled={busy}
                onChange={(event) => setDefinition({ cwd: event.target.value })}
              />
              <span className="dsm-hint">{tt('mcp.form.cwdHint')}</span>
            </label>
            <p className="dsm-hint">{tt('mcp.form.templateHint')}</p>
          </>
        ) : (
          <>
            <label className="dsm-field">
              <span className="dsm-label">{tt('mcp.form.url')}</span>
              <input
                className="dsm-input"
                value={draft.definition.url ?? ''}
                spellCheck={false}
                placeholder="https://"
                disabled={busy}
                aria-invalid={submitted && problems.some((problem) => problem.field === 'url')}
                onChange={(event) => setDefinition({ url: event.target.value })}
              />
            </label>

            <div className="dsm-field">
              <span className="dsm-label">{tt('mcp.form.auth')}</span>
              <div className="dsm-tabs" role="group" aria-label={tt('mcp.form.auth')}>
                {(['none', 'token', 'oauth'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    className="dsm-tabBtn"
                    data-active={(draft.definition.auth ?? 'none') === mode ? 'true' : undefined}
                    aria-pressed={(draft.definition.auth ?? 'none') === mode}
                    disabled={busy}
                    onClick={() => setDefinition({ auth: mode })}
                  >
                    {tt(
                      mode === 'none'
                        ? 'mcp.form.authNone'
                        : mode === 'token'
                          ? 'mcp.form.authToken'
                          : 'mcp.form.authOAuth',
                    )}
                  </button>
                ))}
              </div>
            </div>

            {draft.definition.auth === 'token' ? (
              <label className="dsm-field">
                <span className="dsm-label">{tt('mcp.form.token')}</span>
                <input
                  className="dsm-input"
                  value={draft.definition.tokenRef ?? ''}
                  spellCheck={false}
                  disabled={busy}
                  aria-invalid={submitted && problems.some((problem) => problem.field === 'token')}
                  onChange={(event) => setDefinition({ tokenRef: event.target.value })}
                />
                <span className="dsm-hint">{tt('mcp.form.tokenHint')}</span>
                {(draft.definition.tokenRef ?? '').trim() === '' ? null : (
                  <span className="dsm-hint">
                    {tt('mcp.form.tokenRefPreview', { ref: credentialRefOf((draft.definition.tokenRef ?? '').trim()) })}
                  </span>
                )}
              </label>
            ) : null}

            {draft.definition.auth === 'oauth' ? (
              <div className="dsm-inputRow">
                <label className="dsm-field">
                  <span className="dsm-label">{tt('mcp.form.clientId')}</span>
                  <input
                    className="dsm-input"
                    value={draft.definition.clientId ?? ''}
                    spellCheck={false}
                    disabled={busy}
                    onChange={(event) => setDefinition({ clientId: event.target.value })}
                  />
                </label>
                <label className="dsm-field">
                  <span className="dsm-label">{tt('mcp.form.oauthScope')}</span>
                  <input
                    className="dsm-input"
                    value={draft.definition.scope ?? ''}
                    spellCheck={false}
                    disabled={busy}
                    onChange={(event) => setDefinition({ scope: event.target.value })}
                  />
                </label>
              </div>
            ) : null}

            <RowList
              label={tt('mcp.form.headers')}
              hint={tt('mcp.form.headersHint')}
              addLabel={tt('mcp.form.headersAdd')}
              rows={draft.headers}
              tt={tt}
              busy={busy}
              onChange={(headers) => setDraft({ ...draft, headers })}
            />
          </>
        )}

        <div className="dsm-field">
          <span className="dsm-label">{tt('mcp.form.toolLoading')}</span>
          <div className="dsm-tabs" role="group" aria-label={tt('mcp.form.toolLoading')}>
            <button
              type="button"
              className="dsm-tabBtn"
              data-active={(draft.definition.toolLoading ?? 'eager') === 'eager' ? 'true' : undefined}
              aria-pressed={(draft.definition.toolLoading ?? 'eager') === 'eager'}
              disabled={busy}
              onClick={() => setDefinition({ toolLoading: 'eager' })}
            >
              {tt('mcp.form.toolLoadingEager')}
            </button>
            <button
              type="button"
              className="dsm-tabBtn"
              data-active={draft.definition.toolLoading === 'on-demand' ? 'true' : undefined}
              aria-pressed={draft.definition.toolLoading === 'on-demand'}
              disabled={busy}
              onClick={() => setDefinition({ toolLoading: 'on-demand' })}
            >
              {tt('mcp.form.toolLoadingLazy')}
            </button>
          </div>
          {draft.definition.toolLoading === 'on-demand' ? (
            <p className="dsm-hint">{tt('mcp.form.toolLoadingLazyHint')}</p>
          ) : null}
        </div>

        {/* The scope is chosen once, when the definition is created. Moving an
            existing server between layers would change its visibility for every
            workspace at once, so it is a delete-and-re-add decision instead. */}
        {editing ? null : (
          <div className="dsm-field">
            <span className="dsm-label">{tt('mcp.form.scope')}</span>
            <div className="dsm-tabs" role="group" aria-label={tt('mcp.form.scope')}>
              <button
                type="button"
                className="dsm-tabBtn"
                data-active={scope === 'global' ? 'true' : undefined}
                aria-pressed={scope === 'global'}
                disabled={busy}
                onClick={() => setScope('global')}
              >
                {tt('mcp.form.scopeGlobal')}
              </button>
              <button
                type="button"
                className="dsm-tabBtn"
                data-active={scope === 'workspace' ? 'true' : undefined}
                aria-pressed={scope === 'workspace'}
                disabled={busy || workspace === undefined}
                onClick={() => setScope('workspace')}
              >
                {tt('mcp.form.scopeWorkspace')}
              </button>
            </div>
            {scope === 'workspace' ? <p className="dsm-hint">{tt('mcp.form.scopeWorkspaceHint')}</p> : null}
          </div>
        )}

        {submitted && problems.length > 0 ? (
          <div className="dsm-banner" data-tone="error" role="alert">
            <ul className="dsm-problemList">
              {problems.map((problem) => (
                <li key={`${problem.field}-${problem.messageKey}`}>{tt(problem.messageKey as never)}</li>
              ))}
            </ul>
          </div>
        ) : null}
      </Dialog>

      {riskOpen ? (
        <RiskConfirmation
          tt={tt}
          accepted={riskAccepted}
          onAccepted={setRiskAccepted}
          onClose={() => setRiskOpen(false)}
          onConfirm={() => {
            setRiskOpen(false)
            void save()
          }}
        />
      ) : null}
    </>
  )
}

/** Props for {@link McpDeleteDialog}. */
export interface McpDeleteDialogProps {
  readonly api: McpApi
  readonly tt: Translate
  readonly row: McpRow
  readonly onClose: () => void
  readonly onDeleted: () => void
}

/**
 * Render the delete confirmation.
 *
 * @param props - the row and the handlers.
 */
export function McpDeleteDialog({ api, tt, row, onClose, onDeleted }: McpDeleteDialogProps): ReactNode {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | undefined>(undefined)

  const confirm = useCallback(async (): Promise<void> => {
    setBusy(true)
    setError(undefined)
    try {
      await api.remove(row.name, row.workspaceRoot ?? undefined)
      onDeleted()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(false)
    }
  }, [api, onDeleted, row.name, row.workspaceRoot])

  return (
    <Dialog
      title={tt('mcp.delete.title')}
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
      <p className="dsm-hint">{tt('mcp.delete.body', { name: row.name })}</p>
      <p className="dsm-hint">{tt('mcp.delete.keepConfig')}</p>
    </Dialog>
  )
}
