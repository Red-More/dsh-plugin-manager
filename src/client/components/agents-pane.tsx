/**
 * The agent pane: data flow and composition.
 *
 * Unified with the skills and MCP tabs: the same header (title, counters,
 * refresh, settings, primary add), the same search and filter row, collapsible
 * card grids, and the same four-cell enablement split on every card. The pane
 * does not render the top bar (segmented control + workspace picker): that
 * belongs to the shared panel so switching tabs never changes the workspace.
 *
 * @module dsh-plugin-manager/client/components/agents-pane
 */

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type UIEvent } from 'react'
import type { AgentCard, AgentCategory, AgentDetail, AgentsPayload } from '../../shared/agent-types.js'
import type { ScopeFilter, StatusFilter } from '../../shared/types.js'
import type { AgentSaveRequest, Api } from '../api.js'
import {
  AGENT_SCOPE_FILTERS,
  agentRowActions,
  agentScopeOf,
  agentStatsOf,
  countAgentCards,
  filterAgentGroups,
  groupAgentCards,
  type AgentGroup,
} from '../agent-view.js'
import type { Translate } from '../hooks.js'
import { loadViewState, normalizeInitialScope, saveViewState } from '../view-state.js'
import { AgentRow } from './agent-card.js'
import { Dialog } from './dialog.js'
import { FilterRow, SearchBox } from './filters.js'
import { RestoreBanner } from './restore-banner.js'
import { RestoreDialog } from './restore-dialog.js'

/** Props for {@link AgentsPane}. */
export interface AgentsPaneProps {
  readonly api: Api
  readonly tt: Translate
  /** The workspace the panel is showing. */
  readonly workspace: string | undefined
  /** Bumped by the page after a dialog finishes, to force a refetch. */
  readonly revision: number
  /** Answer the restore question, shared with the skills and MCP tabs. */
  readonly onRestore?: (root: string, restore: boolean) => void
  /** Open the shared settings dialog. */
  readonly onOpenSettings?: () => void
  /** Asked when the host resolves a different workspace than the one requested. */
  readonly onWorkspaceSettled?: (root: string) => void
}

/** Which dialog is open. */
type PaneDialog =
  | { readonly kind: 'none' }
  | { readonly kind: 'preview'; readonly card: AgentCard }
  | { readonly kind: 'edit'; readonly card: AgentCard | undefined }
  | { readonly kind: 'delete'; readonly card: AgentCard }

/** Group cards by category, keeping source order inside each group. */
export function groupCards(cards: readonly AgentCard[], tt: Translate): Array<{ title: string; cards: AgentCard[] }> {
  return groupAgentCards(cards, tt).map((group) => ({ title: group.title, cards: [...group.cards] }))
}

/** Stable key for one card in the list. */
export function agentRowKey(card: AgentCard): string {
  return `${card.source}\u0000${card.name}\u0000${card.path}`
}

/** Counters shown before the first load. */
const EMPTY_STATS = { total: 0, enabled: 0, disabled: 0 } as const

/**
 * Render the agent pane.
 *
 * @param props - the API client, copy, and the workspace in view.
 */
export function AgentsPane(props: AgentsPaneProps): ReactNode {
  const { api, tt, workspace, revision } = props
  const [payload, setPayload] = useState<AgentsPayload | undefined>(undefined)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | undefined>(undefined)
  const [notice, setNotice] = useState<string | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({})
  const [dialog, setDialog] = useState<PaneDialog>({ kind: 'none' })
  const [detail, setDetail] = useState<AgentDetail | undefined>(undefined)

  const [initialView] = useState(() => loadViewState())
  const [query, setQuery] = useState('')
  const [scope, setScope] = useState<ScopeFilter>(() => agentScopeOf(initialView.scope))
  const [status, setStatus] = useState<StatusFilter>(initialView.status)
  /**
   * Drop the stale default workspace-only filter when this workspace has no
   * workspace-scoped cards, mirroring the skills and MCP tabs.
   */
  const scopeNormalized = useRef(false)
  useEffect(() => {
    if (scopeNormalized.current || payload === undefined) return
    scopeNormalized.current = true
    const hasWorkspaceRows = payload.cards.some((card) => card.category === 'workspace')
    const next = normalizeInitialScope(agentScopeOf(scope), hasWorkspaceRows)
    if (next !== scope) setScope(next)
  }, [payload, scope])
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>(initialView.collapsed)
  const [restoreOpen, setRestoreOpen] = useState(false)

  const generation = useRef(0)
  const remembered = useRef(initialView.scrollTop)
  const listNode = useRef<HTMLDivElement | null>(null)
  const scrollTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const restorable = payload?.restorable ?? null

  /** Ask when a pending restore question appears, sharing the skills/MCP rule. */
  useEffect(() => {
    if (restorable !== null) setRestoreOpen(true)
    else setRestoreOpen(false)
  }, [restorable])

  /** Load the catalog for the workspace in view. */
  const { onWorkspaceSettled } = props
  const fill = useCallback(async (): Promise<void> => {
    generation.current += 1
    const mine = generation.current
    setLoading(true)
    setError(undefined)
    try {
      const next = await api.agents(workspace)
      if (mine !== generation.current) return
      setPayload(next)
      if (workspace !== undefined && next.workspace !== workspace && next.workspace !== '') {
        onWorkspaceSettled?.(next.workspace)
      }
    } catch (caught: unknown) {
      if (mine !== generation.current) return
      setError(tt('agents.loadFailed', { error: caught instanceof Error ? caught.message : String(caught) }))
    } finally {
      if (mine === generation.current) setLoading(false)
    }
  }, [api, workspace, tt, onWorkspaceSettled])

  const fillRef = useRef(fill)
  fillRef.current = fill

  // Switching workspace starts at the top, exactly as the skills and MCP tabs do.
  useEffect(() => {
    remembered.current = 0
    if (listNode.current !== null) listNode.current.scrollTop = 0
    void fillRef.current()
  }, [workspace])

  // Re-read on an explicit revision bump or when the tab becomes visible again.
  useEffect(() => {
    void fillRef.current()
  }, [revision])

  useEffect(() => {
    const onVisible = (): void => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
      void fillRef.current()
    }
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible)
    if (typeof window !== 'undefined') window.addEventListener('pageshow', onVisible)
    return () => {
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisible)
      if (typeof window !== 'undefined') window.removeEventListener('pageshow', onVisible)
    }
  }, [])

  /** Persist the filters and collapsed groups, like the sibling tabs. */
  useEffect(() => {
    saveViewState({ scope, status, collapsed })
  }, [scope, status, collapsed])

  /** Restore the remembered offset as soon as the list exists. */
  const listRef = useCallback((node: HTMLDivElement | null): void => {
    listNode.current = node
    if (node === null) return
    if (remembered.current > 0) node.scrollTop = remembered.current
  }, [])

  /** Track the offset; the write is trailing so scrolling stays cheap. */
  const onListScroll = useCallback((event: UIEvent<HTMLDivElement>): void => {
    remembered.current = event.currentTarget.scrollTop
    if (scrollTimer.current !== null) return
    scrollTimer.current = setTimeout(() => {
      scrollTimer.current = null
      saveViewState({ scrollTop: remembered.current })
    }, 200)
  }, [])

  useEffect(
    () => () => {
      if (scrollTimer.current === null) return
      clearTimeout(scrollTimer.current)
      scrollTimer.current = null
      saveViewState({ scrollTop: remembered.current })
    },
    [],
  )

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

  /** Patch one card in place so a toggle does not refetch the whole catalog. */
  const patchCard = useCallback((key: string, patch: Partial<AgentCard>): void => {
    setPayload((current) => {
      if (current === undefined) return current
      const cards = current.cards.map((card) => (agentRowKey(card) === key ? { ...card, ...patch } : card))
      return { ...current, cards }
    })
  }, [])

  /**
   * Run one enablement action for a card, optimistically, rolling back when the
   * host refuses -- identical to the skills and MCP panels.
   */
  const runCommand = useCallback(
    (card: AgentCard, action: ReturnType<typeof agentRowActions>['main']): void => {
      if (restorable !== null) {
        setRestoreOpen(true)
        return
      }
      const key = agentRowKey(card)
      const original = { ...card }
      const nextOverride = action.override ?? card.override ?? 'default'
      const givesBack = action.override === 'default' && action.global === undefined
      const nextGlobal = action.global ?? (givesBack ? true : (card.globalEnabled ?? !card.disabled))
      const effective = nextOverride === 'enabled' ? true : nextOverride === 'disabled' ? false : nextGlobal
      setBusyKey(key)
      setRowErrors((current) => {
        const next = { ...current }
        delete next[key]
        return next
      })
      patchCard(key, {
        override: nextOverride,
        globalEnabled: nextGlobal,
        effectiveEnabled: effective,
        disabled: !nextGlobal,
      })
      void (async () => {
        try {
          if (action.global !== undefined) {
            await api.agentSetGlobal(card.name, action.global, workspace)
          } else if (action.override !== undefined) {
            await api.agentSetOverride(card.name, action.override, workspace)
          }
          await fillRef.current()
        } catch (caught: unknown) {
          patchCard(key, {
            override: original.override,
            globalEnabled: original.globalEnabled,
            effectiveEnabled: original.effectiveEnabled,
            disabled: original.disabled,
          })
          setRowErrors((current) => ({
            ...current,
            [key]: caught instanceof Error ? caught.message : String(caught),
          }))
        } finally {
          setBusyKey(null)
        }
      })()
    },
    [api, patchCard, restorable, workspace],
  )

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
          setError(caught instanceof Error ? caught.message : String(caught))
        })
    },
    [api, workspace],
  )

  const copy = useCallback(
    (card: AgentCard): void => {
      const targetScope: AgentCategory = 'workspace'
      setBusy(true)
      setNotice(undefined)
      api
        .agentCopy(card.name, targetScope, workspace)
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

  const allGroups = useMemo(
    () => groupAgentCards(payload?.cards ?? [], tt),
    [payload, tt],
  ) as readonly AgentGroup[]
  const groups = useMemo(
    () => filterAgentGroups(allGroups, { query, scope, status }),
    [allGroups, query, scope, status],
  )
  const shown = countAgentCards(groups)
  const stats = payload === undefined ? EMPTY_STATS : agentStatsOf(payload.cards)

  const toggleGroup = useCallback((key: string): void => {
    setCollapsed((current) => ({ ...current, [key]: current[key] !== true }))
  }, [])

  const clearFilters = useCallback((): void => {
    setQuery('')
    setStatus('all')
    setScope('all')
  }, [])

  const decideRestore = useCallback(
    (root: string, restore: boolean): void => {
      setRestoreOpen(false)
      props.onRestore?.(root, restore)
    },
    [props],
  )

  let listArea: ReactNode
  if (error !== undefined && payload === undefined) {
    listArea = (
      <div className="dsm-empty">
        <span className="dsm-emptyTitle">{error}</span>
        <button type="button" className="dsm-btn" onClick={() => void fillRef.current()}>
          {tt('list.retry')}
        </button>
      </div>
    )
  } else if (payload === undefined && loading) {
    listArea = (
      <div className="dsm-empty">
        <span className="dsm-emptyTitle">{tt('browse.loading')}</span>
      </div>
    )
  } else if (shown === 0) {
    const filtered = query !== '' || scope !== 'all' || status !== 'all'
    listArea = (
      <div className="dsm-empty dsm-emptyPanel">
        <span className="dsm-emptyTitle">{filtered ? tt('agents.emptyFiltered') : tt('agents.empty')}</span>
        <span className="dsm-emptyHint">{filtered ? '' : tt('agents.emptyHint')}</span>
        {filtered ? (
          <button type="button" className="dsm-btn" onClick={clearFilters}>
            {tt('list.clearFilters')}
          </button>
        ) : (
          <button
            type="button"
            className="dsm-btn dsm-btnPrimary"
            onClick={() => setDialog({ kind: 'edit', card: undefined })}
          >
            {tt('agents.new')}
          </button>
        )}
      </div>
    )
  } else {
    listArea = (
      <div className="dsm-list" ref={listRef} onScroll={onListScroll}>
        {groups.map((group) => (
          <section key={group.key} className="dsm-group">
            <button
              type="button"
              className="dsm-groupHead"
              aria-expanded={collapsed[group.key] !== true}
              title={group.title}
              onClick={() => toggleGroup(group.key)}
            >
              <span className="dsm-caret" aria-hidden="true" />
              <span className="dsm-groupTitle">{group.title}</span>
              <span className="dsm-groupCount">{tt('list.count', { count: group.cards.length })}</span>
              <span className="dsm-groupRule" aria-hidden="true" />
            </button>
            {collapsed[group.key] === true ? null : (
              <div className="dsm-grid">
                {group.cards.map((card) => {
                  const key = agentRowKey(card)
                  return (
                    <AgentRow
                      key={`${card.source}:${card.path}`}
                      card={card}
                      busy={busy || busyKey === key}
                      tt={tt}
                      error={rowErrors[key]}
                      onCommand={runCommand}
                      onPreview={openPreview}
                      onEdit={(target) => setDialog({ kind: 'edit', card: target })}
                      onCopy={copy}
                      onDelete={(target) => setDialog({ kind: 'delete', card: target })}
                    />
                  )
                })}
              </div>
            )}
          </section>
        ))}
      </div>
    )
  }

  return (
    <>
      <div className="dsm-titleRow">
        <h2 className="dsm-title">{tt('agents.title')}</h2>
        <span className="dsm-spacer" />
        <div className="dsm-actions">
          <button
            type="button"
            className="dsm-btn"
            disabled={loading}
            aria-busy={loading}
            title={tt('refresh')}
            onClick={() => void fillRef.current()}
          >
            {loading ? <span className="dsm-spinner" /> : null}
            <span>{loading ? tt('refreshing') : tt('refresh')}</span>
          </button>
          {props.onOpenSettings === undefined ? null : (
            <button
              type="button"
              className="dsm-btn"
              title={tt('settings.title')}
              onClick={props.onOpenSettings}
            >
              {tt('settings.title')}
            </button>
          )}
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
      </div>

      <div className="dsm-agentOverview">
        <p className="dsm-stats">
          {tt('agents.stats.line', { total: stats.total, enabled: stats.enabled, disabled: stats.disabled })}
        </p>
        <AgentInfoTip tt={tt} />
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
      {restorable === null ? null : (
        <RestoreBanner
          info={restorable}
          busy={false}
          tt={tt}
          onDecide={(restore) => decideRestore(restorable.root, restore)}
        />
      )}

      <SearchBox value={query} tt={tt} onChange={setQuery} />
      <FilterRow
        scope={scope}
        status={status}
        shown={shown}
        tt={tt}
        onScope={setScope}
        onStatus={setStatus}
        scopeFilters={AGENT_SCOPE_FILTERS}
      />
      {listArea}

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

      {restoreOpen && restorable !== null ? (
        <RestoreDialog
          info={restorable}
          busy={false}
          tt={tt}
          onClose={() => setRestoreOpen(false)}
          onDecide={(restore) => decideRestore(restorable.root, restore)}
        />
      ) : null}
    </>
  )
}

/**
 * The overview's on-demand runtime notes.
 *
 * The four explanatory sentences used to occupy a banner at the top and a
 * paragraph block at the bottom of every visit. They remain reachable from
 * one icon beside the counts — via hover, keyboard focus or a click — and are
 * repeated in the settings dialog, so the main view stays about the cards.
 */
function AgentInfoTip({ tt }: { readonly tt: Translate }): ReactNode {
  const notes = [
    tt('agents.intro'),
    tt('agents.disclaimer.tools'),
    tt('agents.disclaimer.notSystem'),
    tt('agents.disclaimer.mcp'),
  ]
  const label = tt('agents.infoLabel')
  return (
    <span className="dsm-infoTip">
      <button type="button" className="dsm-infoBtn" aria-label={label} title={label}>
        i
      </button>
      <span className="dsm-infoPop" role="tooltip">
        {notes.map((note, index) => (
          <span key={`${index}:${note}`} className="dsm-infoLine">{note}</span>
        ))}
      </span>
    </span>
  )
}

/** Props for the reading-notices banner. */
export interface AgentWarningsBannerProps {
  readonly warnings: readonly string[]
  readonly tt: Translate
}

/**
 * Every reading notice, one line each.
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

/** The delete confirmation. */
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
