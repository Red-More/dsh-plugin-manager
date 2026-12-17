/**
 * The MCP tab body: data flow and composition.
 *
 * Deliberately the twin of `panel.tsx`. It owns fetching and the wiring around it
 * only; filtering lives in `mcp-view.ts`, and the cards and groups are their own
 * components. The top bar — the segmented control and the workspace picker — is
 * *not* rendered here: it belongs to the shared panel, so switching tabs never
 * changes the workspace and the two tabs cannot disagree about which one is
 * selected.
 *
 * Every behaviour a user can observe — the optimistic patch and its rollback, the
 * restore banner, and the one-question-per-retirement rule — follows the same code
 * path as the skills tab rather than a second implementation that would drift.
 *
 * @module dsh-plugin-manager/client/mcp-panel
 */

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type UIEvent } from 'react'
import type { McpListPayload, McpRow, McpScope } from '../shared/mcp-types.js'
import type { ScopeFilter, StatusFilter } from '../shared/types.js'
import { FilterRow, SearchBox } from './components/filters.js'
import { McpGroupSection, mcpRowKey } from './components/mcp-group.js'
import { RestoreBanner } from './components/restore-banner.js'
import { RestoreDialog } from './components/restore-dialog.js'
import { dictionaryFor, format, type Translate } from './hooks.js'
import type { McpApi } from './mcp-api.js'
import { countMcpRows, filterMcpGroups, mcpScopeOf, type McpActions } from './mcp-view.js'
import { loadViewState, normalizeInitialScope, saveViewState } from './view-state.js'

/** Counters shown before the first load. */
const EMPTY_STATS = { total: 0, enabled: 0, disabled: 0 } as const

/** Which MCP dialog is open, and for which row. */
export type McpDialogState =
  | { readonly kind: 'create'; readonly scope: McpScope }
  | { readonly kind: 'edit'; readonly row: McpRow }
  | { readonly kind: 'duplicate'; readonly row: McpRow }
  | { readonly kind: 'delete'; readonly row: McpRow }

/**
 * The scope chips this tab offers.
 *
 * Only two buckets exist here, because a custom MCP server is either global or
 * owned by one workspace. Offering the skills tab's "built-in" and "extension"
 * chips would be dead controls that promise a filter with no rows behind it.
 */
const MCP_SCOPE_FILTERS: ReadonlyArray<{
  readonly id: ScopeFilter
  readonly labelKey: 'mcp.scope.all' | 'mcp.scope.global' | 'mcp.scope.workspace'
}> = [
  { id: 'all', labelKey: 'mcp.scope.all' },
  { id: 'global', labelKey: 'mcp.scope.global' },
  { id: 'workspace', labelKey: 'mcp.scope.workspace' },
]

/** Props for {@link McpPanel}. */
export interface McpPanelProps {
  readonly api: McpApi
  readonly locale: string
  /** The workspace chosen in the shared top bar. */
  readonly workspace: string
  /** Asked when the host resolves a different workspace than the one requested. */
  readonly onWorkspaceSettled: (root: string) => void
  readonly revision: number
  readonly onOpenDialog: (dialog: McpDialogState) => void
  readonly onPayload: (payload: McpListPayload | undefined) => void
  readonly onRestore: (root: string, restore: boolean) => void
  /** Open the shared settings dialog from the header. */
  readonly onOpenSettings?: (() => void) | undefined
}

/**
 * Render the MCP tab body.
 *
 * @param props - the API client, the locale and the dialog hooks.
 */
export function McpPanel(props: McpPanelProps): ReactNode {
  const { api, locale, onPayload, workspace } = props

  const tt: Translate = useMemo(() => {
    const dictionary = dictionaryFor(locale)
    return (key, values) => format(key, values, dictionary)
  }, [locale])

  const [payload, setPayload] = useState<McpListPayload | undefined>(undefined)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | undefined>(undefined)
  const [query, setQuery] = useState('')
  // The filters are shared with the skills tab through the same remembered view,
  // so a user who chose "全局" there finds the same choice here. Only the two
  // buckets this tab actually has are honoured; a remembered "builtin" falls back
  // to "all" rather than showing an empty list for a filter that has no chip.
  const [initialView] = useState(() => loadViewState())
  const [scope, setScope] = useState<ScopeFilter>(
    initialView.scope === 'builtin' || initialView.scope === 'extension' ? 'all' : initialView.scope,
  )
  const [status, setStatus] = useState<StatusFilter>(initialView.status)
  /**
   * Drop the stale default workspace-only filter when this workspace has no
   * workspace-scoped MCP servers, mirroring the skills tab.
   */
  const scopeNormalized = useRef(false)
  useEffect(() => {
    if (scopeNormalized.current || payload === undefined) return
    scopeNormalized.current = true
    const hasWorkspaceRows = payload.groups.some((group) => group.scope === 'workspace')
    const next = normalizeInitialScope(mcpScopeOf(scope), hasWorkspaceRows)
    if (next !== scope) setScope(next)
  }, [payload, scope])
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>(initialView.collapsed)
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({})
  const [restoreOpen, setRestoreOpen] = useState(false)
  const [restoreBusy, setRestoreBusy] = useState(false)
  /** The retirement instant already answered in this session. */
  const handledRetirement = useRef<number | null>(null)

  const generation = useRef(0)
  const remembered = useRef(initialView.scrollTop)
  const listNode = useRef<HTMLDivElement | null>(null)
  const scrollTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const restorable = payload?.restorable ?? null

  /**
   * Ask on every re-registration.
   *
   * Keyed by `retiredAt`, not by root: every re-registration stamps a new instant,
   * so a fresh delete-and-re-create asks again while the same pending question is
   * never reopened twice.
   */
  useEffect(() => {
    setRestoreBusy(false)
    if (restorable === null) return
    if (handledRetirement.current === restorable.retiredAt) return
    setRestoreOpen(true)
  }, [restorable])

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

  // A pending offset must not be lost when the page is left mid-scroll.
  useEffect(
    () => () => {
      if (scrollTimer.current === null) return
      clearTimeout(scrollTimer.current)
      scrollTimer.current = null
      saveViewState({ scrollTop: remembered.current })
    },
    [],
  )

  // The filters and the collapsed groups share one writer. The search text stays
  // out of it, because a restored query would silently hide rows on the next visit.
  useEffect(() => {
    saveViewState({ scope, status, collapsed })
  }, [scope, status, collapsed])

  /**
   * Load the MCP catalog for the workspace in view.
   *
   * Every read also settles the picker: the payload names the workspace the host
   * answered for, so a selection that no longer exists is replaced in the same pass
   * instead of surviving as a locked row.
   */
  const fill = useCallback(async (): Promise<void> => {
    generation.current += 1
    const mine = generation.current
    setLoading(true)
    setError(undefined)
    try {
      const next = await api.list(workspace === '' ? undefined : workspace)
      if (mine !== generation.current) return
      setPayload(next)
      onPayload(next)
      if (next.workspace !== workspace && next.workspace !== '') props.onWorkspaceSettled(next.workspace)
    } catch (caught) {
      if (mine !== generation.current) return
      setError(tt('list.error', { error: caught instanceof Error ? caught.message : String(caught) }))
    } finally {
      // Clear the flag only for the read that owns it: an older request settling
      // after a newer one started must not flip `loading` off while the newer
      // request is still in flight.
      if (mine === generation.current) setLoading(false)
    }
  }, [api, tt, onPayload, props, workspace])

  const fillRef = useRef(fill)
  fillRef.current = fill

  // A workspace change starts a new offset: the old one would land in the middle
  // of an unrelated list.
  useEffect(() => {
    remembered.current = 0
    if (listNode.current !== null) listNode.current.scrollTop = 0
    void fillRef.current()
  }, [workspace])

  /**
   * Re-read on a filter change and on an explicit revision bump.
   *
   * `fill` is deliberately not in this list: it changes identity with the
   * workspace, and including it would fetch twice for one switch.
   */
  useEffect(() => {
    void fillRef.current()
  }, [scope, status, props.revision])

  /** Also refresh when the page becomes visible again. Never a timer. */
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

  /** Patch one row in place so a toggle does not refetch the whole catalog. */
  const patchRow = useCallback((key: string, patch: Partial<McpRow>): void => {
    setPayload((current) => {
      if (current === undefined) return current
      let enabledDelta = 0
      const groups = current.groups.map((group) => ({
        ...group,
        servers: group.servers.map((row) => {
          if (mcpRowKey(row) !== key) return row
          const next = { ...row, ...patch }
          enabledDelta += Number(next.effectiveEnabled) - Number(row.effectiveEnabled)
          return next
        }),
      }))
      return {
        ...current,
        groups,
        stats: {
          ...current.stats,
          enabled: current.stats.enabled + enabledDelta,
          disabled: current.stats.disabled - enabledDelta,
        },
      }
    })
  }, [])

  /**
   * Run a mutation optimistically and roll it back if the route refuses.
   */
  const mutate = useCallback(
    async (row: McpRow, optimistic: Partial<McpRow>, action: () => Promise<unknown>, reload = false): Promise<void> => {
      const key = mcpRowKey(row)
      setBusyKey(key)
      setRowErrors((current) => {
        const next = { ...current }
        delete next[key]
        return next
      })
      patchRow(key, optimistic)
      try {
        await action()
        if (reload) await fillRef.current()
      } catch (caught) {
        const revert: Record<string, unknown> = {}
        for (const field of Object.keys(optimistic)) revert[field] = row[field as keyof McpRow]
        patchRow(key, revert as Partial<McpRow>)
        setRowErrors((current) => ({
          ...current,
          [key]: caught instanceof Error ? caught.message : String(caught),
        }))
      } finally {
        setBusyKey(null)
      }
    },
    [patchRow],
  )

  /**
   * Run one enablement action for a row.
   *
   * A global action also clears the workspace override, because an override left
   * behind would keep deciding the row and the button would appear to do nothing.
   * The optimistic patch is the state after *both* writes, so the main label, the
   * status pill and the caret menu all refresh in the same commit.
   */
  const runCommand = useCallback(
    (row: McpRow, action: McpActions['main']): void => {
      // A retired configuration is paused until the user answers; the route refuses
      // the write, so ask first instead of surfacing an error.
      if (restorable !== null) {
        setRestoreOpen(true)
        return
      }
      const nextOverride = action.override ?? row.override
      const givesBack = action.override === 'default' && action.global === undefined
      const nextGlobal = action.global ?? (givesBack ? true : row.globalEnabled)
      const effective = nextOverride === 'enabled' ? true : nextOverride === 'disabled' ? false : nextGlobal

      void mutate(
        row,
        { override: nextOverride, globalEnabled: nextGlobal, effectiveEnabled: effective },
        async () => {
          if (action.global !== undefined) {
            await api.setGlobal(row.name, action.global, workspace)
            return
          }
          await api.setOverride(row.name, action.override ?? 'default', workspace)
        },
        // Clearing an override hands the row back to the global layer, whose real
        // value this panel cannot predict.
        action.override === 'default' && action.global === undefined,
      )
    },
    [api, mutate, restorable, workspace],
  )

  /** Answer the restore question; closing the dialog only postpones it. */
  const decideRestore = (root: string, restore: boolean): void => {
    if (restorable !== null) handledRetirement.current = restorable.retiredAt
    setRestoreOpen(false)
    setRestoreBusy(true)
    props.onRestore(root, restore)
  }

  const groups = useMemo(
    () => filterMcpGroups(payload?.groups ?? [], { query, scope: mcpScopeOf(scope), status }),
    [payload, query, scope, status],
  )
  const shown = countMcpRows(groups)
  const stats = payload?.stats ?? EMPTY_STATS
  const warnings = payload?.warnings ?? []

  const toggleGroup = useCallback((key: string): void => {
    setCollapsed((current) => ({ ...current, [key]: current[key] !== true }))
  }, [])

  const clearFilters = useCallback((): void => {
    setQuery('')
    setStatus('all')
    setScope('all')
  }, [])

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
  } else if (loading && payload === undefined) {
    listArea = (
      <div className="dsm-empty">
        <span className="dsm-emptyTitle">{tt('browse.loading')}</span>
      </div>
    )
  } else if (shown === 0) {
    const filtered = query !== '' || scope !== 'all' || status !== 'all'
    listArea = (
      <div className="dsm-empty">
        <span className="dsm-emptyTitle">{filtered ? tt('mcp.list.emptyFiltered') : tt('mcp.list.empty')}</span>
        <span className="dsm-emptyHint">{filtered ? '' : tt('mcp.list.emptyHint')}</span>
        {filtered ? (
          <button type="button" className="dsm-btn" onClick={clearFilters}>
            {tt('list.clearFilters')}
          </button>
        ) : (
          <button
            type="button"
            className="dsm-btn dsm-btnPrimary"
            onClick={() => props.onOpenDialog({ kind: 'create', scope: 'global' })}
          >
            {tt('mcp.add')}
          </button>
        )}
      </div>
    )
  } else {
    listArea = (
      <div className="dsm-list" ref={listRef} onScroll={onListScroll}>
        {groups.map((group) => (
          <McpGroupSection
            key={group.scope}
            group={group}
            collapsed={collapsed[group.scope] === true}
            locale={locale}
            tt={tt}
            busyKey={busyKey}
            rowErrors={rowErrors}
            onToggle={() => toggleGroup(group.scope)}
            onAdd={() => props.onOpenDialog({ kind: 'create', scope: group.scope })}
            onCommand={runCommand}
            onEdit={(row) => props.onOpenDialog({ kind: 'edit', row })}
            onDuplicate={(row) => props.onOpenDialog({ kind: 'duplicate', row })}
            onDelete={(row) => props.onOpenDialog({ kind: 'delete', row })}
            onTest={(row) => props.onOpenDialog({ kind: 'edit', row })}
            onReconnect={(row) => {
              void mutate(row, {}, () => api.reconnect(row.name, workspace), true)
            }}
          />
        ))}
      </div>
    )
  }

  return (
    <>
      <div className="dsm-titleRow">
        <h2 className="dsm-title">{tt('mcp.title')}</h2>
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
            title={tt('mcp.add')}
            onClick={() => props.onOpenDialog({ kind: 'create', scope: 'global' })}
          >
            {tt('mcp.add')}
          </button>
        </div>
      </div>

      <p className="dsm-stats">
        {tt('mcp.stats.line', { total: stats.total, enabled: stats.enabled, disabled: stats.disabled })}
      </p>

      {restorable === null ? null : (
        <RestoreBanner
          info={restorable}
          busy={restoreBusy}
          tt={tt}
          onDecide={(restore) => decideRestore(restorable.root, restore)}
        />
      )}

      {payload !== undefined && !payload.available ? (
        <div className="dsm-banner" data-tone="warn">
          {tt('mcp.list.unavailable')}
        </div>
      ) : null}
      {error !== undefined && payload !== undefined ? (
        <div className="dsm-banner" data-tone="error">
          {error}
        </div>
      ) : null}
      {warnings.length > 0 ? (
        <div className="dsm-banner" data-tone="warn" title={warnings.join('\n')}>
          {`${tt('list.warnings', { count: warnings.length })} · ${warnings[0] ?? ''}`}
        </div>
      ) : null}

      <SearchBox value={query} tt={tt} onChange={setQuery} />
      <FilterRow
        scope={scope}
        status={status}
        shown={shown}
        tt={tt}
        onScope={setScope}
        onStatus={setStatus}
        scopeFilters={MCP_SCOPE_FILTERS}
      />
      {listArea}

      {restoreOpen && restorable !== null ? (
        <RestoreDialog
          info={restorable}
          busy={restoreBusy}
          tt={tt}
          onClose={() => setRestoreOpen(false)}
          onDecide={(restore) => decideRestore(restorable.root, restore)}
        />
      ) : null}
    </>
  )
}
