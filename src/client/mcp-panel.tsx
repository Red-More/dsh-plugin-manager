/**
 * The plugin's MCP tab.
 *
 * The tab manages the plugin's own MCP repository and its two config files:
 * the global enable file (`mcp.json`, whole-repository) and the workspace file
 * (`<workspace>/.agent/mcp.json`, per-server entries). It never talks to the
 * official Connectors page or MCP manager; every operation goes through this
 * plugin's own routes.
 *
 * @module dsh-plugin-manager/client/mcp-panel
 */

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { McpListPayload, McpRow, McpScope } from '../shared/mcp-types.js'
import type { ScopeFilter, StatusFilter } from '../shared/types.js'
import { FilterRow, SearchBox } from './components/filters.js'
import { McpDeleteDialog, McpFormDialog } from './components/mcp-form-dialog.js'
import { McpGroupSection, mcpRowKey } from './components/mcp-group.js'
import { Dialog } from './components/dialog.js'
import { InfoTip } from './components/info-tip.js'
import type { Translate } from './hooks.js'
import { createMcpApi, type McpApi } from './mcp-api.js'
import { countMcpRows, filterMcpGroups, mcpScopeOf, type McpActions } from './mcp-view.js'

/** Which dialog is open, and for which row. */
export type McpDialogState =
  | { readonly kind: 'create'; readonly scope: McpScope }
  | { readonly kind: 'edit'; readonly row: McpRow }
  | { readonly kind: 'duplicate'; readonly row: McpRow }
  | { readonly kind: 'delete'; readonly row: McpRow }

/** Props for {@link McpPanel}. */
export interface McpPanelProps {
  readonly api?: McpApi | undefined
  readonly tt: Translate
  readonly locale?: string | undefined
  /** The workspace chosen in the shared top bar. */
  readonly workspace: string
  /** Pre-rendered payload used by the static preview; the live panel loads its own. */
  readonly initialPayload?: McpListPayload | undefined
}

const MCP_SCOPE_FILTERS: ReadonlyArray<{
  readonly id: ScopeFilter
  readonly labelKey: 'mcp.scope.all' | 'mcp.scope.global' | 'mcp.scope.workspace'
}> = [
  { id: 'all', labelKey: 'mcp.scope.all' },
  { id: 'global', labelKey: 'mcp.scope.global' },
  { id: 'workspace', labelKey: 'mcp.scope.workspace' },
]

/** Render the MCP tab body. */
export function McpPanel(props: McpPanelProps): ReactNode {
  const { tt, workspace } = props
  const api = useMemo(() => props.api ?? createMcpApi(), [props.api])

  const [payload, setPayload] = useState<McpListPayload | undefined>(props.initialPayload)
  const [loading, setLoading] = useState(props.initialPayload === undefined)
  const [error, setError] = useState<string | undefined>(undefined)
  const [query, setQuery] = useState('')
  const [scope, setScope] = useState<ScopeFilter>('all')
  const [status, setStatus] = useState<StatusFilter>('all')
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({})
  const [dialog, setDialog] = useState<McpDialogState | undefined>(undefined)
  const [confirm, setConfirm] = useState<'global-off' | 'workspace-clear' | undefined>(undefined)
  const [globalBusy, setGlobalBusy] = useState(false)
  const generation = useRef(0)
  const alive = useRef(true)

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  const load = useCallback(async (): Promise<void> => {
    const mine = ++generation.current
    setLoading(true)
    try {
      const next = await api.list(workspace === '' ? undefined : workspace)
      if (!alive.current || mine !== generation.current) return
      setPayload(next)
      setError(undefined)
    } catch (caught) {
      if (!alive.current || mine !== generation.current) return
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      if (alive.current && mine === generation.current) setLoading(false)
    }
  }, [api, workspace])

  useEffect(() => {
    void load()
  }, [load])

  const groups = useMemo(
    () => filterMcpGroups(payload?.groups ?? [], { query, scope: mcpScopeOf(scope), status }),
    [payload, query, scope, status],
  )
  const rows = useMemo(() => (payload?.groups ?? []).flatMap((group) => group.servers), [payload])
  const shown = countMcpRows(groups)
  const stats = payload?.stats ?? { total: 0, enabled: 0, disabled: 0 }
  const warnings = payload?.warnings ?? []

  const setRowBusy = (row: McpRow, busy: boolean): void => {
    setBusyKey(busy ? mcpRowKey(row) : null)
  }

  const mutate = useCallback(async (
    row: McpRow,
    run: () => Promise<unknown>,
  ): Promise<void> => {
    setRowBusy(row, true)
    setRowErrors((current) => {
      const next = { ...current }
      delete next[mcpRowKey(row)]
      return next
    })
    try {
      await run()
      await load()
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : String(caught)
      setRowErrors((current) => ({ ...current, [mcpRowKey(row)]: message }))
    } finally {
      setBusyKey(null)
    }
  }, [load])

  const runCommand = useCallback((row: McpRow, action: McpActions['main']): void => {
    void mutate(row, () => api.setWorkspace(row.name, action.workspace, workspace))
  }, [api, mutate, workspace])

  const toggleGlobal = useCallback(async (enabled: boolean): Promise<void> => {
    setGlobalBusy(true)
    setError(undefined)
    try {
      await api.setGlobal(enabled)
      await load()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setGlobalBusy(false)
    }
  }, [api, load])

  const clearWorkspace = useCallback(async (): Promise<void> => {
    setGlobalBusy(true)
    setError(undefined)
    try {
      await api.clearWorkspace(workspace)
      await load()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setGlobalBusy(false)
    }
  }, [api, load, workspace])

  const clearFilters = useCallback((): void => {
    setQuery('')
    setStatus('all')
    setScope('all')
  }, [])

  const toggleGroup = useCallback((key: string): void => {
    setCollapsed((current) => ({ ...current, [key]: current[key] !== true }))
  }, [])

  const editing = dialog?.kind === 'edit' ? dialog.row : undefined
  const taken = rows.filter((row) => row.name !== editing?.name).map((row) => row.name)

  const listArea = error !== undefined && payload === undefined ? (
    <div className="dsm-empty">
      <span className="dsm-emptyTitle">{error}</span>
      <button type="button" className="dsm-btn" onClick={() => void load()}>{tt('list.retry')}</button>
    </div>
  ) : loading && payload === undefined ? (
    <div className="dsm-empty">
      <span className="dsm-emptyTitle">{tt('browse.loading')}</span>
    </div>
  ) : shown === 0 ? (
    <div className="dsm-empty">
      <span className="dsm-emptyTitle">
        {query !== '' || scope !== 'all' || status !== 'all' ? tt('mcp.list.emptyFiltered') : tt('mcp.list.empty')}
      </span>
      <span className="dsm-emptyHint">
        {query !== '' || scope !== 'all' || status !== 'all' ? '' : tt('mcp.list.emptyHint')}
      </span>
      {query !== '' || scope !== 'all' || status !== 'all' ? (
        <button type="button" className="dsm-btn" onClick={clearFilters}>{tt('list.clearFilters')}</button>
      ) : (
        <button
          type="button"
          className="dsm-btn dsm-btnPrimary"
          onClick={() => setDialog({ kind: 'create', scope: 'global' })}
        >
          {tt('mcp.add')}
        </button>
      )}
    </div>
  ) : (
    <div className="dsm-list">
      {groups.map((group) => (
        <McpGroupSection
          key={group.scope}
          group={group}
          collapsed={collapsed[group.scope] === true}
          locale={props.locale ?? 'zh'}
          tt={tt}
          busyKey={busyKey}
          rowErrors={rowErrors}
          onToggle={() => toggleGroup(group.scope)}
          onAdd={() => setDialog({ kind: 'create', scope: group.scope })}
          onCommand={runCommand}
          onEdit={(row) => setDialog({ kind: 'edit', row })}
          onDuplicate={(row) => setDialog({ kind: 'duplicate', row })}
          onDelete={(row) => setDialog({ kind: 'delete', row })}
          onTest={(row) => setDialog({ kind: 'edit', row })}
          onReconnect={(row) => {
            void mutate(row, () => api.reconnect(row.name, workspace))
          }}
        />
      ))}
    </div>
  )

  return (
    <>
      <div className="dsm-titleRow">
        <h2 className="dsm-title">{tt('mcp.title')}</h2>
        <InfoTip label={tt('mcp.workspace.infoLabel')}>
          <span>{tt('mcp.workspace.info')}</span>
        </InfoTip>
        <span className="dsm-spacer" />
        <div className="dsm-actions">
          <button
            type="button"
            className="dsm-btn"
            disabled={loading}
            aria-busy={loading}
            title={tt('refresh')}
            onClick={() => void load()}
          >
            {loading ? <span className="dsm-spinner" /> : null}
            <span>{loading ? tt('refreshing') : tt('refresh')}</span>
          </button>
          <button
            type="button"
            className="dsm-btn dsm-btnPrimary"
            title={tt('mcp.add')}
            onClick={() => setDialog({ kind: 'create', scope: 'global' })}
          >
            {tt('mcp.add')}
          </button>
        </div>
      </div>

      <p className="dsm-stats">
        {tt('mcp.stats.line', { total: stats.total, enabled: stats.enabled, disabled: stats.disabled })}
      </p>

      <div className="dsm-banner" data-tone={payload?.globalEnabled ? 'ok' : 'warn'} data-mcp-global-banner>
        <span>
          {payload?.globalEnabled
            ? tt('mcp.global.enabledHint', { file: payload.profile.globalFile })
            : tt('mcp.global.disabledHint', { file: payload?.profile.globalFile ?? '' })}
        </span>
        <span className="dsm-bannerActions">
          {payload?.globalEnabled ? (
            <button
              type="button"
              className="dsm-btn dsm-btnSm"
              disabled={globalBusy}
              onClick={() => setConfirm('global-off')}
              data-mcp-global-toggle
            >
              {tt('mcp.global.disable')}
            </button>
          ) : (
            <button
              type="button"
              className="dsm-btn dsm-btnSm"
              disabled={globalBusy || rows.length === 0}
              onClick={() => void toggleGlobal(true)}
              data-mcp-global-toggle
            >
              {tt('mcp.global.enable')}
            </button>
          )}
        </span>
      </div>

      <div className="dsm-banner" data-tone={payload?.workspaceEnabled ? 'ok' : 'warn'} data-mcp-workspace-banner>
        <span>
          {payload?.workspaceEnabled
            ? tt('mcp.workspace.enabledHint', {
                file: payload.profile.workspaceFile,
                count: payload.profile.workspaceEntryCount,
              })
            : tt('mcp.workspace.disabledHint', { file: payload?.profile.workspaceFile ?? '' })}
        </span>
        {payload?.workspaceEnabled ? (
          <span className="dsm-bannerActions">
            <button
              type="button"
              className="dsm-btn dsm-btnSm"
              disabled={globalBusy}
              onClick={() => setConfirm('workspace-clear')}
              data-mcp-workspace-clear
            >
              {tt('mcp.workspace.clear')}
            </button>
          </span>
        ) : null}
      </div>

      {payload !== undefined && !payload.available ? (
        <div className="dsm-banner" data-tone="warn">{tt('mcp.list.unavailable')}</div>
      ) : null}
      {error !== undefined && payload !== undefined ? (
        <div className="dsm-banner" data-tone="error">{error}</div>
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

      {dialog !== undefined && dialog.kind !== 'delete' ? (
        <McpFormDialog
          key={dialog.kind === 'create' ? `new-${dialog.scope}` : `${dialog.kind}-${dialog.row.name}`}
          api={api}
          tt={tt}
          row={dialog.kind === 'edit' ? dialog.row : undefined}
          template={dialog.kind === 'duplicate' ? dialog.row : undefined}
          scope={dialog.kind === 'edit' ? dialog.row.scope : dialog.kind === 'duplicate' ? dialog.row.scope : dialog.scope}
          workspace={workspace === '' ? undefined : workspace}
          taken={taken}
          onClose={() => setDialog(undefined)}
          onSaved={() => {
            setDialog(undefined)
            void load()
          }}
        />
      ) : null}

      {dialog !== undefined && dialog.kind === 'delete' ? (
        <McpDeleteDialog
          api={api}
          tt={tt}
          row={dialog.row}
          onClose={() => setDialog(undefined)}
          onDeleted={() => {
            setDialog(undefined)
            void load()
          }}
        />
      ) : null}

      {confirm !== undefined ? (
        <Dialog
          title={tt(confirm === 'global-off' ? 'mcp.global.confirmDisableTitle' : 'mcp.workspace.clearTitle')}
          onClose={() => setConfirm(undefined)}
          footer={(
            <>
              <button type="button" className="dsm-btn" onClick={() => setConfirm(undefined)}>
                {tt('common.cancel')}
              </button>
              <button
                type="button"
                className="dsm-btn dsm-btnPrimary"
                data-mcp-confirm
                onClick={() => {
                  const action = confirm
                  setConfirm(undefined)
                  if (action === 'global-off') void toggleGlobal(false)
                  else void clearWorkspace()
                }}
              >
                {tt('common.confirm')}
              </button>
            </>
          )}
          elevated
        >
          <p className="dsm-noticeLine">
            {tt(confirm === 'global-off' ? 'mcp.global.confirmDisableBody' : 'mcp.workspace.clearBody')}
          </p>
        </Dialog>
      ) : null}
    </>
  )
}
