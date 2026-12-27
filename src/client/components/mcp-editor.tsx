/**
 * The MCP server editor: a JSON view (the default) and a form view over the
 * same server row, with live validation and an explicit save through the
 * official Connectors Remote.
 *
 * JSON is the official server row config (`serverName` included, `enabled`
 * excluded). The form edits the same row as the official Connectors form does.
 * Both views produce an official `ServerDraft` and submit through the same
 * controller, so the official page and this tab stay in sync.
 *
 * @module dsh-plugin-manager/client/components/mcp-editor
 */

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type ReactNode,
} from 'react'
import {
  applySecretValues,
  draftFromEntry,
  editorJsonForRow,
  emptyDraft,
  entryFromDraft,
  entryRefs,
  formatMcpJsonText,
  missingSecretProblems,
  MCP_JSON_EXAMPLES,
  MCP_JSON_NEW_TEMPLATE,
  validateDraftForSave,
  validateMcpJson,
  type McpJsonValidationResult,
  type McpProblem,
  type McpSaveContext,
} from '../../shared/mcp-json.js'
import type {
  McpCustomServerView,
  McpDraftRow,
  McpProbeState,
  McpRawEntry,
  McpServerDraft,
} from '../../shared/mcp-types.js'
import type { MessageKey } from '../i18n.js'
import type { Translate } from '../hooks.js'
import type { McpSyncController, McpSyncState } from '../mcp-controller.js'
import {
  probeSummary,
  preservedFieldNames,
  rowSignature,
  runtimeViewOf,
} from '../mcp-view.js'
import { McpDeleteDialog, McpRiskDialog } from './mcp-dialogs.js'

/** One editing baseline: what the editor loaded, used to notice external changes. */
interface EditorBaseline {
  readonly signature: string
  readonly name: string
  readonly raw: McpRawEntry | undefined
  readonly draft: McpServerDraft
  readonly text: string
}

function baselineFor(row: McpCustomServerView | undefined, editingId: string | undefined): EditorBaseline {
  if (editingId === undefined) {
    return { signature: 'new', name: '', raw: undefined, draft: emptyDraft(), text: MCP_JSON_NEW_TEMPLATE }
  }
  if (row === undefined || row.raw === undefined) {
    return {
      signature: rowSignature(row, editingId),
      name: row?.name ?? '',
      raw: undefined,
      draft: emptyDraft(),
      text: '',
    }
  }
  return {
    signature: rowSignature(row, editingId),
    name: row.name,
    raw: row.raw,
    draft: draftFromEntry(row.name, row.raw),
    text: editorJsonForRow(row.name, row.raw),
  }
}

function contextFor(
  editingId: string | undefined,
  base: EditorBaseline,
  servers: readonly McpCustomServerView[],
): McpSaveContext {
  const others = servers.filter((server) => server.id !== editingId)
  return {
    previous: base.raw,
    ...(editingId === undefined ? {} : { rowName: base.name }),
    takenNames: others.map((server) => server.name),
    otherRaws: others.flatMap((server) => (server.raw === undefined ? [] : [server.raw])),
  }
}

/** Props for {@link McpEditor}. */
export interface McpEditorProps {
  readonly controller: McpSyncController
  readonly state: McpSyncState
  readonly tt: Translate
  /** The row being edited; undefined for a new server or a row that disappeared. */
  readonly row?: McpCustomServerView | undefined
  /** The row id being edited; undefined for a new server. */
  readonly editingId?: string | undefined
  readonly servers: readonly McpCustomServerView[]
  readonly onClose: () => void
  /** Called after a successful save; the parent closes the editor. */
  readonly onSaved?: (() => void) | undefined
}

/** Render the list of validation problems. */
export function McpProblemList({ problems, tt }: {
  readonly problems: readonly McpProblem[]
  readonly tt: Translate
}): ReactNode {
  if (problems.length === 0) return null
  return (
    <ul className="dsm-problemList dsm-mcpProblems" role="alert">
      {problems.map((problem, index) => (
        <li key={`${problem.code}:${problem.path ?? ''}:${index}`} className="dsm-mcpProblem" data-problem-code={problem.code}>
          {problem.line !== undefined && problem.column !== undefined ? (
            <span className="dsm-mcpProblemLoc">{tt('mcp.problem.at', { line: problem.line, column: problem.column })}</span>
          ) : null}
          {problem.path !== undefined ? <code className="dsm-mcpProblemPath">{problem.path}</code> : null}
          <span>{tt(problem.messageKey as MessageKey, problem.args)}</span>
        </li>
      ))}
    </ul>
  )
}

function Field({ label, value, disabled, type, placeholder, onChange, inputLabel, testId }: {
  readonly label: string
  readonly value: string
  readonly disabled?: boolean | undefined
  readonly type?: string | undefined
  readonly placeholder?: string | undefined
  readonly onChange: (value: string) => void
  readonly inputLabel?: string | undefined
  readonly testId?: string | undefined
}): ReactNode {
  const edit = useCallback((event: ChangeEvent<HTMLInputElement>): void => {
    onChange(event.target.value)
  }, [onChange])
  return (
    <label className="dsm-field">
      <span className="dsm-label">{label}</span>
      <input
        className="dsm-input"
        value={value}
        disabled={disabled}
        type={type ?? 'text'}
        placeholder={placeholder}
        aria-label={inputLabel ?? label}
        spellCheck={false}
        data-mcp-field={testId}
        onChange={edit}
      />
    </label>
  )
}

function ArgsEditor({ args, tt, onChange }: {
  readonly args: readonly string[]
  readonly tt: Translate
  readonly onChange: (args: readonly string[]) => void
}): ReactNode {
  const add = (): void => onChange([...args, ''])
  const remove = (index: number): void => onChange(args.filter((_, at) => at !== index))
  return (
    <fieldset className="dsm-mcpFieldset">
      <legend className="dsm-label">{tt('mcp.form.args')}</legend>
      <div className="dsm-rows">
        {args.map((arg, index) => (
          <div key={index} className="dsm-mcpArgLine">
            <input
              className="dsm-input"
              value={arg}
              aria-label={tt('mcp.form.argLabel', { index: index + 1 })}
              placeholder={tt('mcp.form.argLabel', { index: index + 1 })}
              onChange={(event) => onChange(args.map((item, at) => (at === index ? event.target.value : item)))}
            />
            <button
              type="button"
              className="dsm-btn dsm-btnSm"
              aria-label={tt('mcp.form.rowRemove')}
              onClick={() => remove(index)}
            >
              ×
            </button>
          </div>
        ))}
      </div>
      <button type="button" className="dsm-dashedBtn" onClick={add}>
        {tt('mcp.form.argsAdd')}
      </button>
    </fieldset>
  )
}

function RowsEditor({ label, addLabel, rows, usedRefs, tt, onChange }: {
  readonly label: string
  readonly addLabel: string
  readonly rows: readonly McpDraftRow[]
  readonly usedRefs: ReadonlySet<string>
  readonly tt: Translate
  readonly onChange: (rows: readonly McpDraftRow[]) => void
}): ReactNode {
  const update = (index: number, change: Partial<McpDraftRow>): void => {
    onChange(rows.map((row, at) => (at === index ? { ...row, ...change } : row)))
  }
  const remove = (index: number): void => onChange(rows.filter((_, at) => at !== index))
  return (
    <fieldset className="dsm-mcpFieldset">
      <legend className="dsm-label">{label}</legend>
      <div className="dsm-rows">
        {rows.map((row, index) => (
          <div key={index} className="dsm-mcpRowLine">
            <input
              className="dsm-input"
              value={row.key}
              aria-label={tt('mcp.form.rowKey')}
              placeholder={tt('mcp.form.rowKey')}
              spellCheck={false}
              onChange={(event) => update(index, { key: event.target.value })}
            />
            <input
              className="dsm-input"
              type={row.secret ? 'password' : 'text'}
              value={row.value}
              aria-label={tt('mcp.form.rowValue')}
              placeholder={row.secret
                ? (row.ref !== undefined && usedRefs.has(row.ref)
                  ? tt('mcp.form.storedSecret')
                  : tt('mcp.form.secretValue'))
                : tt('mcp.form.rowValue')}
              autoComplete="off"
              spellCheck={false}
              onChange={(event) => update(index, { value: event.target.value })}
            />
            <label className="dsm-checkLabel">
              <input
                className="dsm-check"
                type="checkbox"
                checked={row.secret}
                onChange={(event) => update(index, { secret: event.target.checked, value: '', ref: undefined })}
              />
              <span>{tt('mcp.form.rowSecret')}</span>
            </label>
            <button
              type="button"
              className="dsm-btn dsm-btnSm"
              aria-label={tt('mcp.form.rowRemove')}
              onClick={() => remove(index)}
            >
              ×
            </button>
          </div>
        ))}
      </div>
      <button
        type="button"
        className="dsm-dashedBtn"
        onClick={() => onChange([...rows, { key: '', value: '', secret: false }])}
      >
        {addLabel}
      </button>
    </fieldset>
  )
}

function Segmented<T extends string>({ label, options, value, onChange }: {
  readonly label: string
  readonly options: readonly { readonly value: T; readonly label: string }[]
  readonly value: T
  readonly onChange: (value: T) => void
}): ReactNode {
  return (
    <div className="dsm-tabs" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          className="dsm-tabBtn"
          data-active={value === option.value ? 'true' : undefined}
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

/**
 * Render the editor for a new or existing server row.
 *
 * @param props - the row identity, live official state, dictionary and handlers.
 */
export function McpEditor(props: McpEditorProps): ReactNode {
  const { controller, state, tt, row, editingId, servers } = props
  const isNew = editingId === undefined
  const gone = !isNew && row === undefined
  const unreadable = !isNew && row !== undefined && row.raw === undefined
  const editable = !gone && !unreadable

  const baselineRef = useRef<EditorBaseline | undefined>(undefined)
  if (baselineRef.current === undefined) baselineRef.current = baselineFor(row, editingId)
  const baseline = baselineRef.current

  const [mode, setMode] = useState<'json' | 'form'>('json')
  const [jsonText, setJsonText] = useState<string>(() => baseline.text)
  const [draft, setDraft] = useState<McpServerDraft>(() => baseline.draft)
  const [secretValues, setSecretValues] = useState<Record<string, string>>({})
  const [dirty, setDirty] = useState(false)
  const [stale, setStale] = useState(false)
  const [modeNotice, setModeNotice] = useState<string | undefined>(undefined)
  const [localError, setLocalError] = useState<string | undefined>(undefined)
  const [localBusy, setLocalBusy] = useState(false)
  const [riskDraft, setRiskDraft] = useState<McpServerDraft | undefined>(undefined)
  const [deletingOpen, setDeletingOpen] = useState(false)

  const dirtyRef = useRef(false)
  dirtyRef.current = dirty
  const currentSignature = rowSignature(row, editingId)

  useEffect(() => {
    const base = baselineRef.current
    if (base === undefined || editingId === undefined) return
    if (currentSignature === base.signature) return
    if (dirtyRef.current) {
      setStale(true)
      return
    }
    if (row === undefined || row.raw === undefined) {
      baselineRef.current = baselineFor(row, editingId)
      setStale(false)
      setModeNotice(undefined)
      setLocalError(undefined)
      return
    }
    const next = baselineFor(row, editingId)
    baselineRef.current = next
    setJsonText(next.text)
    setDraft(next.draft)
    setSecretValues({})
    setDirty(false)
    setStale(false)
    setModeNotice(undefined)
    setLocalError(undefined)
  }, [currentSignature, editingId, row])

  const base = baselineRef.current ?? baseline
  const context = contextFor(editingId, base, servers)
  const jsonValidation: McpJsonValidationResult | undefined = editable && mode === 'json'
    ? validateMcpJson(jsonText, context)
    : undefined
  const jsonProblems: readonly McpProblem[] = jsonValidation === undefined
    ? []
    : jsonValidation.ok
      ? missingSecretProblems(jsonValidation.slots, secretValues)
      : jsonValidation.problems
  const formCheck = editable && mode === 'form' ? validateDraftForSave(draft, context) : undefined
  const formProblems: readonly McpProblem[] = formCheck?.problems ?? []
  const visibleProblems = mode === 'json' ? jsonProblems : formProblems
  const jsonRequiredMissing = jsonValidation?.ok === true
    && missingSecretProblems(jsonValidation.slots, secretValues).length > 0
  const validationOk = mode === 'json'
    ? jsonValidation?.ok === true && !jsonRequiredMissing
    : formCheck?.ok === true
  const usedRefs = new Set(entryRefs(base.raw ?? {}))
  const preserved = preservedFieldNames(base.raw)
  const ready = state.connectorsAttached && state.status === 'ready'
  const canSave = editable && !stale && ready && validationOk
    && !state.saving && !localBusy
  const runtimeView = row === undefined ? undefined : runtimeViewOf(state.runtime, row.name)
  const probe: McpProbeState | undefined = row === undefined ? undefined : state.probes[row.name]
  const probeText = probeSummary(probe, tt)
  const probeDisabled = row === undefined || row.state !== 'on' || !state.managerAttached
    || probe?.status === 'running' || dirty || localBusy || state.saving
  const restartDisabled = row === undefined || !state.managerAttached
    || runtimeView?.configured !== true || state.runtimeStatus !== 'ready'
    || state.restarting !== undefined || localBusy || state.saving
  const formattedJson = mode === 'json' ? formatMcpJsonText(jsonText) : undefined

  const markDirty = (): void => {
    setDirty(true)
    setLocalError(undefined)
    setModeNotice(undefined)
  }

  const editJson = (value: string): void => {
    setJsonText(value)
    markDirty()
  }

  const editSecret = (ref: string, value: string): void => {
    setSecretValues((current) => ({ ...current, [ref]: value }))
    markDirty()
  }

  const editForm = (change: Partial<McpServerDraft>): void => {
    setDraft((current) => ({ ...current, ...change }))
    markDirty()
  }

  const changeMode = (next: 'json' | 'form'): void => {
    if (next === mode || !editable) return
    setLocalError(undefined)
    setModeNotice(undefined)
    if (next === 'form') {
      if (mode === 'json') {
        if (jsonValidation?.ok !== true || jsonRequiredMissing) {
          setModeNotice(tt('mcp.editor.fixJsonFirst'))
          return
        }
        setDraft(applySecretValues(jsonValidation.draft, jsonValidation.slots, secretValues))
      }
      setMode('form')
      return
    }
    const { entry, secrets } = entryFromDraft(draft, base.raw ?? {})
    const nextSecrets: Record<string, string> = {}
    for (const secret of secrets) nextSecrets[secret.ref] = secret.value
    setSecretValues(nextSecrets)
    setJsonText(editorJsonForRow(draft.name, entry))
    setMode('json')
  }

  const reloadLatest = (): void => {
    if (editingId === undefined) return
    if (row === undefined || row.raw === undefined) {
      baselineRef.current = baselineFor(row, editingId)
      setStale(false)
      setLocalError(undefined)
      return
    }
    const next = baselineFor(row, editingId)
    baselineRef.current = next
    setJsonText(next.text)
    setDraft(next.draft)
    setSecretValues({})
    setDirty(false)
    setStale(false)
    setModeNotice(undefined)
    setLocalError(undefined)
  }

  const performSave = async (target: McpServerDraft): Promise<void> => {
    setLocalBusy(true)
    setLocalError(undefined)
    const result = await controller.save(target, editingId)
    setLocalBusy(false)
    if (result.ok) {
      setDirty(false)
      setStale(false)
      props.onSaved?.()
    } else {
      setLocalError(result.message)
    }
  }

  const submit = (): void => {
    if (!canSave) return
    setLocalError(undefined)
    let target: McpServerDraft
    if (mode === 'json') {
      if (jsonValidation?.ok !== true) return
      target = applySecretValues(jsonValidation.draft, jsonValidation.slots, secretValues)
    } else {
      target = draft
    }
    setDeletingOpen(false)
    if (target.transport === 'stdio' && (isNew || row?.state !== 'off')) {
      setRiskDraft(target)
      return
    }
    void performSave(target)
  }

  const confirmDelete = async (): Promise<void> => {
    if (row === undefined || editingId === undefined) return
    setDeletingOpen(false)
    setLocalBusy(true)
    setLocalError(undefined)
    const result = await controller.remove(row.id)
    setLocalBusy(false)
    if (result.ok) props.onClose()
    else setLocalError(result.message)
  }

  const restart = async (): Promise<void> => {
    if (row === undefined) return
    setLocalError(undefined)
    const result = await controller.restart(row.name)
    if (!result.ok) setLocalError(result.message)
  }

  const headerTitle = isNew
    ? tt('mcp.editor.addTitle')
    : tt('mcp.editor.editTitle', { name: base.name || editingId })

  const stateLabel = isNew
    ? undefined
    : row === undefined
      ? tt('mcp.row.state.gone')
      : row.state === 'on'
        ? tt('mcp.row.state.on')
        : row.state === 'off'
          ? tt('mcp.row.state.off')
          : tt('mcp.row.state.failed')

  const header = (
    <div className="dsm-mcpEditorHead">
      <button type="button" className="dsm-btn dsm-btnSm" onClick={props.onClose} data-mcp-back>
        ← {tt('mcp.editor.back')}
      </button>
      <h3 className="dsm-mcpEditorTitle">{headerTitle}</h3>
      {stateLabel === undefined ? null : (
        <span
          className="dsm-statusPill"
          data-tone={row?.state === 'failed' ? 'error' : row?.state === 'on' ? 'on' : undefined}
        >
          {stateLabel}
        </span>
      )}
      <span className="dsm-spacer" />
      {editable ? (
        <div className="dsm-mcpMode" role="group" aria-label={tt('mcp.editor.mode.label')}>
          <Segmented<'json' | 'form'>
            label={tt('mcp.editor.mode.label')}
            value={mode}
            options={[
              { value: 'json', label: tt('mcp.editor.mode.json') },
              { value: 'form', label: tt('mcp.editor.mode.form') },
            ]}
            onChange={changeMode}
          />
        </div>
      ) : null}
    </div>
  )

  if (gone || unreadable) {
    return (
      <div className="dsm-mcpEditor" data-mcp-editor data-mcp-state={gone ? 'gone' : 'unreadable'}>
        {header}
        <div className="dsm-banner" data-tone="warn" role="alert">
          {tt(gone ? 'mcp.editor.gone' : 'mcp.editor.unreadable')}
        </div>
      </div>
    )
  }

  return (
    <div className="dsm-mcpEditor" data-mcp-editor data-mcp-mode={mode}>
      {header}
      {row?.state === 'failed' ? (
        <div className="dsm-banner" data-tone="error" role="alert">
          {tt('mcp.row.failed', { message: row.error })}
        </div>
      ) : null}
      {stale ? (
        <div className="dsm-banner" data-tone="warn" role="alert">
          <span>{tt('mcp.editor.externalChanged')}</span>
          <span className="dsm-bannerActions">
            <button type="button" className="dsm-btn dsm-btnSm" onClick={reloadLatest} data-mcp-reload>
              {tt('mcp.editor.reloadOfficial')}
            </button>
          </span>
        </div>
      ) : null}
      {localError === undefined ? null : (
        <div className="dsm-banner" data-tone="error" role="alert">
          <span>{localError}</span>
          <span className="dsm-bannerActions">
            <button type="button" className="dsm-btn dsm-btnSm" onClick={() => setLocalError(undefined)}>
              {tt('common.close')}
            </button>
          </span>
        </div>
      )}
      {modeNotice === undefined ? null : (
        <div className="dsm-banner" data-tone="warn" role="alert">{modeNotice}</div>
      )}

      {mode === 'json' ? (
        <div className="dsm-mcpJsonPane">
          <p className="dsm-hint">{tt('mcp.editor.jsonHint')}</p>
          <p className="dsm-hint">{tt('mcp.editor.jsonTemplateHint')}</p>
          <textarea
            className="dsm-textarea dsm-mcpJson"
            value={jsonText}
            aria-label={tt('mcp.editor.jsonLabel')}
            spellCheck={false}
            autoComplete="off"
            data-mcp-json
            onChange={(event) => editJson(event.target.value)}
          />
          <div className="dsm-mcpJsonTools">
            <button
              type="button"
              className="dsm-btn dsm-btnSm"
              disabled={formattedJson === undefined}
              onClick={() => {
                if (formattedJson === undefined) return
                editJson(formattedJson)
              }}
            >
              {tt('mcp.editor.format')}
            </button>
            <details className="dsm-mcpExamples">
              <summary>{tt('mcp.editor.examples')}</summary>
              <div className="dsm-mcpExampleList">
                {MCP_JSON_EXAMPLES.map((example) => (
                  <div key={example.id} className="dsm-mcpExampleItem">
                    <div className="dsm-mcpExampleHead">
                      <span className="dsm-label">{tt(`mcp.editor.example.${example.id}` as MessageKey)}</span>
                      <button
                        type="button"
                        className="dsm-btn dsm-btnSm"
                        data-mcp-example={example.id}
                        onClick={() => editJson(example.text)}
                      >
                        {tt('mcp.editor.useExample')}
                      </button>
                    </div>
                    <pre className="dsm-pre dsm-mcpExample">{example.text}</pre>
                  </div>
                ))}
              </div>
            </details>
          </div>
          <McpProblemList problems={visibleProblems} tt={tt} />
          {jsonValidation?.ok === true && jsonValidation.slots.length > 0 ? (
            <div className="dsm-mcpSecrets">
              <h4 className="dsm-mcpSectionTitle">{tt('mcp.editor.secretsTitle')}</h4>
              <p className="dsm-hint">{tt('mcp.editor.secretsHint')}</p>
              {jsonValidation.slots.map((slot) => {
                const kindLabel = slot.kind === 'token'
                  ? tt('mcp.editor.secretKindToken')
                  : slot.kind === 'env'
                    ? tt('mcp.editor.secretKindEnv', { key: slot.key ?? '' })
                    : tt('mcp.editor.secretKindHeader', { key: slot.key ?? '' })
                const kindTone = slot.stored ? 'stored' : 'required'
                return (
                  <label key={slot.ref} className="dsm-mcpSecretRow" data-secret-ref={slot.ref}>
                    <span className="dsm-mcpSecretHead">
                      <code className="dsm-mcpSecretRef">{slot.ref}</code>
                      <span className="dsm-mcpSecretKind">{kindLabel}</span>
                      <span className="dsm-tag" data-tone={kindTone === 'required' ? 'warn' : 'ok'}>
                        {tt(slot.stored ? 'mcp.editor.secretStored' : 'mcp.editor.secretRequired')}
                      </span>
                    </span>
                    <input
                      className="dsm-input"
                      type="password"
                      autoComplete="new-password"
                      spellCheck={false}
                      value={secretValues[slot.ref] ?? ''}
                      placeholder={tt(slot.stored
                        ? 'mcp.editor.secretPlaceholderStored'
                        : 'mcp.editor.secretPlaceholderNew')}
                      aria-label={tt('mcp.editor.secretRef', { ref: slot.ref })}
                      onChange={(event) => editSecret(slot.ref, event.target.value)}
                    />
                  </label>
                )
              })}
            </div>
          ) : null}
        </div>
      ) : (
        <div className="dsm-mcpForm">
          <Field
            label={tt('mcp.form.name')}
            value={draft.name}
            disabled={!isNew}
            onChange={(name) => editForm({ name })}
            inputLabel={tt('mcp.form.name')}
            testId="name"
          />
          <p className="dsm-hint">{isNew ? tt('mcp.form.nameHint') : tt('mcp.form.nameFixed')}</p>
          <div className="dsm-field">
            <span className="dsm-label">{tt('mcp.form.transport')}</span>
            <Segmented<'stdio' | 'streamable-http'>
              label={tt('mcp.form.transport')}
              value={draft.transport}
              options={[
                { value: 'stdio', label: tt('mcp.form.stdio') },
                { value: 'streamable-http', label: tt('mcp.form.http') },
              ]}
              onChange={(transport) => editForm({ transport })}
            />
          </div>
          {draft.transport === 'stdio' ? (
            <>
              <Field
                label={tt('mcp.form.command')}
                value={draft.command}
                onChange={(command) => editForm({ command })}
                inputLabel={tt('mcp.form.command')}
                testId="command"
              />
              <ArgsEditor
                args={draft.args}
                tt={tt}
                onChange={(args) => editForm({ args })}
              />
              <RowsEditor
                label={tt('mcp.form.env')}
                addLabel={tt('mcp.form.envAdd')}
                rows={draft.env}
                usedRefs={usedRefs}
                tt={tt}
                onChange={(env) => editForm({ env })}
              />
              <Field
                label={tt('mcp.form.cwd')}
                value={draft.cwd}
                onChange={(cwd) => editForm({ cwd })}
                inputLabel={tt('mcp.form.cwd')}
                testId="cwd"
              />
            </>
          ) : (
            <>
              <Field
                label={tt('mcp.form.url')}
                value={draft.url}
                placeholder="https://"
                onChange={(url) => editForm({ url })}
                inputLabel={tt('mcp.form.url')}
                testId="url"
              />
              <div className="dsm-field">
                <span className="dsm-label">{tt('mcp.form.auth')}</span>
                <Segmented<'none' | 'token' | 'oauth'>
                  label={tt('mcp.form.auth')}
                  value={draft.auth}
                  options={[
                    { value: 'none', label: tt('mcp.form.authNone') },
                    { value: 'token', label: tt('mcp.form.authToken') },
                    { value: 'oauth', label: tt('mcp.form.authOAuth') },
                  ]}
                  onChange={(auth) => editForm({ auth })}
                />
              </div>
              {draft.auth === 'token' ? (
                <Field
                  label={tt('mcp.form.token')}
                  value={draft.token}
                  type="password"
                  placeholder={draft.tokenRef === undefined ? tt('mcp.form.tokenPlaceholder') : tt('mcp.form.storedSecret')}
                  onChange={(token) => editForm({ token })}
                  inputLabel={tt('mcp.form.token')}
                  testId="token"
                />
              ) : null}
              {draft.auth === 'oauth' ? (
                <>
                  <Field
                    label={tt('mcp.form.clientId')}
                    value={draft.clientId}
                    onChange={(clientId) => editForm({ clientId })}
                    inputLabel={tt('mcp.form.clientId')}
                    testId="clientId"
                  />
                  <Field
                    label={tt('mcp.form.oauthScope')}
                    value={draft.scope}
                    onChange={(scope) => editForm({ scope })}
                    inputLabel={tt('mcp.form.oauthScope')}
                    testId="scope"
                  />
                </>
              ) : null}
              <RowsEditor
                label={tt('mcp.form.headers')}
                addLabel={tt('mcp.form.headersAdd')}
                rows={draft.headers}
                usedRefs={usedRefs}
                tt={tt}
                onChange={(headers) => editForm({ headers })}
              />
            </>
          )}
          <McpProblemList problems={visibleProblems} tt={tt} />
          {preserved.length > 0 ? (
            <p className="dsm-hint dsm-mcpPreserved">
              {tt('mcp.editor.preservedHint', { fields: preserved.join(', ') })}
            </p>
          ) : null}
        </div>
      )}

      <div className="dsm-mcpEditorFoot">
        {editingId !== undefined && row !== undefined && !row.inherited ? (
          <button
            type="button"
            className="dsm-btn dsm-btnSm dsm-btnDanger"
            disabled={localBusy || state.saving}
            onClick={() => setDeletingOpen(true)}
            data-mcp-delete
          >
            {tt('mcp.editor.delete')}
          </button>
        ) : null}
        {editingId !== undefined && row !== undefined ? (
          <>
            <button
              type="button"
              className="dsm-btn dsm-btnSm"
              disabled={probeDisabled}
              title={row.state !== 'on'
                ? tt('mcp.row.probeDisabledOn')
                : !state.managerAttached
                  ? tt('mcp.row.probeDisabledManager')
                  : dirty
                    ? tt('mcp.editor.probeDirty')
                    : undefined}
              onClick={() => void controller.probe(row.name)}
              data-mcp-probe
            >
              {probe?.status === 'running' ? tt('mcp.form.testing') : tt('mcp.form.test')}
            </button>
            <button
              type="button"
              className="dsm-btn dsm-btnSm"
              disabled={restartDisabled}
              title={!state.managerAttached
                ? tt('mcp.row.probeDisabledManager')
                : runtimeView?.configured !== true
                  ? tt('mcp.row.restartDisabled')
                  : undefined}
              onClick={() => void restart()}
              data-mcp-restart
            >
              {state.restarting === row.name ? tt('mcp.row.restarting') : tt('mcp.row.restart')}
            </button>
            {probeText === undefined ? null : (
              <span className="dsm-mcpProbeText" data-tone={probe?.status === 'failed' ? 'error' : probe?.status === 'passed' ? 'ok' : undefined}>
                {probeText}
              </span>
            )}
          </>
        ) : null}
        {isNew ? <span className="dsm-hint">{tt('mcp.editor.newProbeHint')}</span> : null}
        <span className="dsm-spacer" />
        {!ready ? <span className="dsm-hint">{tt('mcp.editor.notReady')}</span> : null}
        <button type="button" className="dsm-btn" onClick={props.onClose}>
          {tt('common.cancel')}
        </button>
        <button
          type="button"
          className="dsm-btn dsm-btnPrimary"
          disabled={!canSave}
          title={stale ? tt('mcp.editor.saveBlockedStale') : !ready ? tt('mcp.editor.notReady') : undefined}
          onClick={submit}
          data-mcp-save
        >
          {state.saving || localBusy ? tt('mcp.form.saving') : tt('mcp.form.save')}
        </button>
      </div>

      {riskDraft === undefined ? null : (
        <McpRiskDialog
          tt={tt}
          title={tt('mcp.form.riskTitle')}
          body={tt('mcp.form.riskBody', { command: riskDraft.command.trim() || riskDraft.name })}
          confirmLabel={tt('mcp.form.riskConfirm')}
          onCancel={() => setRiskDraft(undefined)}
          onConfirm={() => {
            const target = riskDraft
            setRiskDraft(undefined)
            if (target !== undefined) void performSave(target)
          }}
        />
      )}
      {deletingOpen && row !== undefined ? (
        <McpDeleteDialog
          tt={tt}
          name={row.name}
          onCancel={() => setDeletingOpen(false)}
          onConfirm={() => void confirmDelete()}
        />
      ) : null}
    </div>
  )
}
