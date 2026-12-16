/**
 * The agent pane: grouped cards, the three disclaimers, and the editor dialogs.
 *
 * The disclaimers are not decoration. Each one names something a user moving from
 * a preset-based agent manager would reasonably assume and that this mode does
 * **not** do. Saying so up front is cheaper than supporting the assumption
 * afterwards, and it keeps the panel from over-promising what a "role" is here.
 *
 * @module dsh-plugin-manager/client/components/agents-pane
 */

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { AgentCard, AgentCategory, AgentDetail, AgentsPayload } from '../../shared/agent-types.js'
import type { AgentSaveRequest, Api } from '../api.js'
import type { Translate } from '../hooks.js'
import { AgentRow } from './agent-card.js'
import { Dialog } from './dialog.js'

/** Props for {@link AgentsPane}. */
export interface AgentsPaneProps {
  readonly api: Api
  readonly tt: Translate
  /** The workspace the panel is showing. */
  readonly workspace: string | undefined
  /** Bumped by the page after a dialog finishes, to force a refetch. */
  readonly revision: number
}

/** Which dialog is open. */
type PaneDialog =
  | { readonly kind: 'none' }
  | { readonly kind: 'preview'; readonly card: AgentCard }
  | { readonly kind: 'edit'; readonly card: AgentCard | undefined }
  | { readonly kind: 'delete'; readonly card: AgentCard }

/** Group cards by category, keeping source order inside each group. */
export function groupCards(cards: readonly AgentCard[], tt: Translate): Array<{ title: string; cards: AgentCard[] }> {
  const workspace = cards.filter((card) => card.category === 'workspace')
  // A configured custom directory is global in reach but not part of the DSH
  // home, so it gets its own group instead of being mixed into "Global".
  const custom = cards.filter((card) => card.category === 'global' && card.source === 'custom')
  const global = cards.filter((card) => card.category === 'global' && card.source !== 'custom')
  const groups: Array<{ title: string; cards: AgentCard[] }> = []
  if (workspace.length > 0) groups.push({ title: tt('agents.groupWorkspace'), cards: workspace })
  if (custom.length > 0) groups.push({ title: tt('agents.groupCustom'), cards: custom })
  if (global.length > 0) groups.push({ title: tt('agents.groupGlobal'), cards: global })
  return groups
}

/**
 * Render the agent pane.
 *
 * @param props - the API client, copy, and the workspace in view.
 */
export function AgentsPane(props: AgentsPaneProps): ReactNode {
  const { api, tt, workspace, revision } = props
  const [payload, setPayload] = useState<AgentsPayload | undefined>(undefined)
  const [error, setError] = useState<string | undefined>(undefined)
  const [notice, setNotice] = useState<string | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const [dialog, setDialog] = useState<PaneDialog>({ kind: 'none' })
  const [detail, setDetail] = useState<AgentDetail | undefined>(undefined)

  useEffect(() => {
    let alive = true
    setError(undefined)
    // Switching workspace must not leave the previous workspace's cards on
    // screen while the new list is loading.
    setPayload(undefined)
    setNotice(undefined)
    api
      .agents(workspace)
      .then((next) => {
        if (alive) setPayload(next)
      })
      .catch((caught: unknown) => {
        if (alive) setError(tt('agents.loadFailed', { error: caught instanceof Error ? caught.message : String(caught) }))
      })
    return () => {
      alive = false
    }
  }, [api, workspace, revision, tt])

  /** Reload the pane from disk. */
  const refresh = useCallback((): void => {
    setBusy(true)
    setError(undefined)
    api
      .agents(workspace)
      .then(setPayload)
      .catch((caught: unknown) => {
        setError(tt('agents.loadFailed', { error: caught instanceof Error ? caught.message : String(caught) }))
      })
      .finally(() => setBusy(false))
  }, [api, workspace, tt])

  /** Show a one-line success message until the next action replaces it. */
  const announce = useCallback((message: string): void => {
    setNotice(message)
    setError(undefined)
  }, [])

  /** Open the preview dialog and load the card's body. */
  const openPreview = useCallback(
    (card: AgentCard): void => {
      setDetail(undefined)
      setError(undefined)
      setDialog({ kind: 'preview', card })
      api
        .agentRead(card.name, workspace)
        .then(setDetail)
        .catch((caught: unknown) => {
          // Without this the dialog would sit on "loading" forever: the body
          // read failing is exactly what the user needs to be told.
          setError(caught instanceof Error ? caught.message : String(caught))
        })
    },
    [api, workspace],
  )

  const copy = useCallback(
    (card: AgentCard): void => {
      const scope: AgentCategory = 'workspace'
      setBusy(true)
      setNotice(undefined)
      api
        .agentCopy(card.name, scope, workspace)
        .then(() => {
          announce(tt('agents.copied'))
          refresh()
        })
        .catch((caught: unknown) => {
          setError(caught instanceof Error ? caught.message : String(caught))
        })
        .finally(() => setBusy(false))
    },
    [announce, api, refresh, workspace],
  )

  const remove = useCallback(
    (card: AgentCard): void => {
      setBusy(true)
      setNotice(undefined)
      api
        .agentDelete(card.name, workspace)
        .then(() => {
          announce(tt('agents.deleted'))
          refresh()
        })
        .catch((caught: unknown) => {
          setError(caught instanceof Error ? caught.message : String(caught))
        })
        .finally(() => setBusy(false))
    },
    [announce, api, refresh, workspace],
  )

  const groups = useMemo(() => groupCards(payload?.cards ?? [], tt), [payload, tt])

  return (
    <div className="dsm-agentPane">
      <div className="dsm-banner" data-tone="info">
        {tt('agents.intro')}
      </div>
      {payload !== undefined && !payload.delegationReady ? (
        <div className="dsm-banner" data-tone="warn">
          {tt('agents.noDelegation')}
        </div>
      ) : null}
      {error === undefined ? null : (
        <div className="dsm-banner" data-tone="error">
          {error}
        </div>
      )}
      {notice === undefined ? null : (
        <div className="dsm-banner" data-tone="ok" role="status">
          {notice}
        </div>
      )}
      {payload !== undefined && payload.warnings.length > 0 ? (
        <AgentWarningsBanner warnings={payload.warnings} tt={tt} />
      ) : null}
      {payload !== undefined && payload.shadowedCount > 0 ? (
        <div className="dsm-banner" data-tone="info">
          {tt('agents.shadowedCount', { count: payload.shadowedCount })}
        </div>
      ) : null}

      <div className="dsm-agentToolbar">
        <span className="dsm-spacer" />
        <button
          type="button"
          className="dsm-btn dsm-btnPrimary"
          disabled={busy}
          onClick={() => {
            setNotice(undefined)
            setDialog({ kind: 'edit', card: undefined })
          }}
        >
          {tt('agents.new')}
        </button>
      </div>

      {payload === undefined ? (
        <div className="dsm-empty">
          <span className="dsm-emptyHint">{tt('browse.loading')}</span>
        </div>
      ) : payload.cards.length === 0 ? (
        <div className="dsm-empty dsm-emptyPanel">
          <span className="dsm-emptyTitle">{tt('agents.empty')}</span>
          <span className="dsm-emptyHint">{tt('agents.emptyHint')}</span>
        </div>
      ) : (
        groups.map((group) => (
          <section key={group.title} className="dsm-group">
            <div className="dsm-groupHead" role="presentation">
              <span className="dsm-groupTitle">{group.title}</span>
              <span className="dsm-groupCount">{group.cards.length}</span>
              <span className="dsm-groupRule" />
            </div>
            <div className="dsm-list">
              {group.cards.map((card) => (
                <AgentRow
                  key={`${card.source}:${card.path}`}
                  card={card}
                  busy={busy}
                  tt={tt}
                  onPreview={openPreview}
                  onEdit={(target) => setDialog({ kind: 'edit', card: target })}
                  onCopy={copy}
                  onDelete={(target) => setDialog({ kind: 'delete', card: target })}
                />
              ))}
            </div>
          </section>
        ))
      )}

      <div className="dsm-agentNotes">
        <p>{tt('agents.disclaimer.tools')}</p>
        <p>{tt('agents.disclaimer.notSystem')}</p>
        <p>{tt('agents.disclaimer.mcp')}</p>
      </div>

      {dialog.kind === 'preview' ? (
        <Dialog
          title={dialog.card.name}
          wide
          onClose={() => setDialog({ kind: 'none' })}
          footer={(
            <button type="button" className="dsm-btn" onClick={() => setDialog({ kind: 'none' })}>
              {tt('common.close')}
            </button>
          )}
        >
          <div className="dsm-field">
            <span className="dsm-label">{tt('agents.bodyPreviewTitle')}</span>
            {detail === undefined && error !== undefined ? (
              <div className="dsm-banner" data-tone="error">
                {tt('agents.loadFailed', { error })}
              </div>
            ) : (
              <pre className="dsm-pre">{detail === undefined ? tt('browse.loading') : detail.body}</pre>
            )}
          </div>
        </Dialog>
      ) : null}

      {dialog.kind === 'edit' ? (
        <AgentEditor
          api={api}
          tt={tt}
          workspace={workspace}
          card={dialog.card}
          onClose={() => setDialog({ kind: 'none' })}
          onSaved={() => {
            setDialog({ kind: 'none' })
            announce(tt('agents.saved'))
            refresh()
          }}
        />
      ) : null}

      {dialog.kind === 'delete' ? (
        <AgentDeleteDialog
          tt={tt}
          card={dialog.card}
          busy={busy}
          onClose={() => setDialog({ kind: 'none' })}
          onConfirm={() => {
            const target = dialog.card
            setDialog({ kind: 'none' })
            remove(target)
          }}
        />
      ) : null}
    </div>
  )
}

/** Props for the reading-notices banner. */
export interface AgentWarningsBannerProps {
  readonly warnings: readonly string[]
  readonly tt: Translate
}

/**
 * Every reading notice, one line each.
 *
 * The list is rendered in full rather than showing only the first with a
 * tooltip: a tooltip is not readable in every shell, and one missing member
 * must not hide another.
 */
export function AgentWarningsBanner({ warnings, tt }: AgentWarningsBannerProps): ReactNode {
  return (
    <div className="dsm-banner" data-tone="warn">
      <div className="dsm-agentWarnings">
        <span className="dsm-agentWarningsTitle">{tt('agents.warningsTitle')}</span>
        <ul className="dsm-agentWarningsList">
          {warnings.map((warning, index) => (
            <li key={`${index}:${warning}`}>{warning}</li>
          ))}
        </ul>
      </div>
    </div>
  )
}

/** Props for the delete confirmation dialog. */
interface AgentDeleteDialogProps {
  readonly tt: Translate
  readonly card: AgentCard
  readonly busy: boolean
  readonly onClose: () => void
  readonly onConfirm: () => void
}

/**
 * The delete confirmation.
 *
 * Skills and MCP both confirm before removing a record; an agent card is no
 * different — it is a file the user wrote, and one misplaced click should not
 * move it to `.trash` without a word.
 */
function AgentDeleteDialog({ tt, card, busy, onClose, onConfirm }: AgentDeleteDialogProps): ReactNode {
  return (
    <Dialog
      title={tt('agents.delete.title')}
      onClose={onClose}
      footer={(
        <>
          <button type="button" className="dsm-btn" onClick={onClose}>
            {tt('common.cancel')}
          </button>
          <button type="button" className="dsm-btn dsm-btnDanger" disabled={busy} onClick={onConfirm}>
            {tt('common.confirm')}
          </button>
        </>
      )}
    >
      <p className="dsm-hint">{tt('agents.delete.confirm', { name: card.name })}</p>
    </Dialog>
  )
}

/** Props for the editor dialog. */
interface AgentEditorProps {
  readonly api: Api
  readonly tt: Translate
  readonly workspace: string | undefined
  /** The card being edited, or undefined for a new one. */
  readonly card: AgentCard | undefined
  readonly onClose: () => void
  readonly onSaved: () => void
}

/**
 * The create/edit dialog.
 *
 * Editing an existing card loads its body first: the list payload deliberately
 * carries metadata only, so the body has to be fetched for the one card being
 * edited rather than for every card in the panel.
 */
function AgentEditor(props: AgentEditorProps): ReactNode {
  const { api, tt, workspace, card } = props
  const [name, setName] = useState(card?.name ?? '')
  const [description, setDescription] = useState(card?.description ?? '')
  const [whenToUse, setWhenToUse] = useState(card?.whenToUse ?? '')
  const [model, setModel] = useState(card?.model === null || card?.model === undefined ? '' : `${card.model.provider}/${card.model.model}`)
  const [team, setTeam] = useState(card?.team ?? false)
  const [members, setMembers] = useState((card?.members ?? []).join(', '))
  const [body, setBody] = useState('')
  const [scope, setScope] = useState<AgentCategory>(card?.category ?? 'workspace')
  const [error, setError] = useState<string | undefined>(undefined)
  const [saving, setSaving] = useState(false)
  const [loadingBody, setLoadingBody] = useState(card !== undefined)
  /** The body read failed, so the editor must not be saved with an empty body. */
  const [bodyError, setBodyError] = useState<string | undefined>(undefined)

  useEffect(() => {
    if (card === undefined) return undefined
    let alive = true
    api
      .agentRead(card.name, workspace)
      .then((detail) => {
        if (alive) setBody(detail.body)
      })
      .catch((caught: unknown) => {
        // A failed read must not look like an empty body: saving would then
        // erase the card's real prompt. Surface it and keep Save disabled.
        if (alive) setBodyError(caught instanceof Error ? caught.message : String(caught))
      })
      .finally(() => {
        if (alive) setLoadingBody(false)
      })
    return () => {
      alive = false
    }
  }, [api, card, workspace])

  const submit = (): void => {
    const request: AgentSaveRequest = {
      ...(workspace === undefined ? {} : { workspace }),
      name: name.trim(),
      scope,
      description: description.trim(),
      ...(whenToUse.trim() === '' ? {} : { whenToUse: whenToUse.trim() }),
      ...(model.trim() === '' ? {} : { model: model.trim() }),
      team,
      ...(team && members.trim() !== '' ? { members: members.trim() } : {}),
      body,
      // Editing must write back to the file the user is looking at; without
      // this a bundle card would be duplicated as a flat file and shadowed.
      ...(card === undefined ? {} : { existingPath: card.path }),
    }
    setSaving(true)
    setError(undefined)
    api
      .agentSave(request)
      .then(props.onSaved)
      .catch((caught: unknown) => {
        setError(caught instanceof Error ? caught.message : String(caught))
      })
      .finally(() => setSaving(false))
  }

  return (
    <Dialog
      title={card === undefined ? tt('agents.dialogNew') : tt('agents.dialogEdit')}
      wide
      onClose={props.onClose}
      footer={(
        <div className="dsm-dialogFoot">
          <button type="button" className="dsm-btn" disabled={saving} onClick={props.onClose}>
            {tt('common.cancel')}
          </button>
          <button type="button" className="dsm-btn dsm-btnPrimary" disabled={saving || loadingBody || bodyError !== undefined} onClick={submit}>
            {tt('edit.submit')}
          </button>
        </div>
      )}
    >
      <div className="dsm-field">
        <span className="dsm-label">{tt('agents.fieldName')}</span>
        <input
          className="dsm-input"
          aria-label={tt('agents.fieldName')}
          value={name}
          disabled={card !== undefined}
          onChange={(event) => setName(event.target.value)}
        />
        <span className="dsm-hint">{tt('agents.fieldNameHint')}</span>
      </div>

      <div className="dsm-field">
        <span className="dsm-label">{tt('agents.fieldDescription')}</span>
        <input
          className="dsm-input"
          aria-label={tt('agents.fieldDescription')}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
        />
        <span className="dsm-hint">{tt('agents.fieldDescriptionHint')}</span>
      </div>

      <div className="dsm-field">
        <span className="dsm-label">{tt('agents.fieldWhenToUse')}</span>
        <input
          className="dsm-input"
          aria-label={tt('agents.fieldWhenToUse')}
          value={whenToUse}
          onChange={(event) => setWhenToUse(event.target.value)}
        />
      </div>

      <div className="dsm-field">
        <span className="dsm-label">{tt('agents.fieldModel')}</span>
        <input
          className="dsm-input"
          aria-label={tt('agents.fieldModel')}
          value={model}
          onChange={(event) => setModel(event.target.value)}
        />
        <span className="dsm-hint">{tt('agents.fieldModelHint')}</span>
      </div>

      <label className="dsm-check">
        <input
          type="checkbox"
          aria-label={tt('agents.fieldTeam')}
          checked={team}
          onChange={(event) => setTeam(event.target.checked)}
        />
        <span>{tt('agents.fieldTeam')}</span>
      </label>

      {team ? (
        <div className="dsm-field">
          <span className="dsm-label">{tt('agents.fieldMembers')}</span>
          <input
            className="dsm-input"
            aria-label={tt('agents.fieldMembers')}
            value={members}
            onChange={(event) => setMembers(event.target.value)}
          />
          <span className="dsm-hint">{tt('agents.fieldMembersHint')}</span>
        </div>
      ) : null}

      <div className="dsm-field">
        <span className="dsm-label">{tt('agents.fieldBody')}</span>
        <textarea
          className="dsm-textarea"
          aria-label={tt('agents.fieldBody')}
          rows={10}
          value={loadingBody ? tt('browse.loading') : body}
          disabled={loadingBody}
          onChange={(event) => setBody(event.target.value)}
        />
        <span className="dsm-hint">{tt('agents.fieldBodyHint')}</span>
      </div>

      <div className="dsm-field">
        <span className="dsm-label">{tt('agents.fieldScope')}</span>
        <select
          className="dsm-input"
          aria-label={tt('agents.fieldScope')}
          value={scope}
          disabled={card !== undefined}
          onChange={(event) => setScope(event.target.value === 'global' ? 'global' : 'workspace')}
        >
          <option value="workspace">{tt('agents.scopeWorkspace')}</option>
          <option value="global">{tt('agents.scopeGlobal')}</option>
        </select>
      </div>

      {error === undefined ? null : (
        <div className="dsm-banner" data-tone="error">
          {error}
        </div>
      )}
      {bodyError === undefined ? null : (
        <div className="dsm-banner" data-tone="error">
          {tt('agents.loadFailed', { error: bodyError })}
        </div>
      )}
    </Dialog>
  )
}
