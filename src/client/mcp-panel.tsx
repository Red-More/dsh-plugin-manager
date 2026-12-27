/**
 * The plugin's MCP tab.
 *
 * It is a second window onto the official Connectors custom-server rows: the
 * list and editor follow the official `connectors` and `mcpManager` Remote
 * streams, and every change is submitted through the official services. The
 * official page and this tab therefore show the same rows and stay in sync.
 *
 * @module dsh-plugin-manager/client/mcp-panel
 */

import { useCallback, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import type { McpCustomServerView, McpManagedServerView } from '../shared/mcp-types.js'
import type { Translate } from './hooks.js'
import {
  EMPTY_MCP_SYNC_STATE,
  type McpSyncController,
  type McpSyncFailure,
  type McpSyncState,
} from './mcp-controller.js'
import {
  runtimeSummary,
  runtimeViewOf,
  serverStateLabel,
  serverTarget,
} from './mcp-view.js'
import { McpEditor } from './components/mcp-editor.js'
import { McpRiskDialog } from './components/mcp-dialogs.js'

const NOOP_SUBSCRIBE = (): (() => void) => () => undefined
const EMPTY_SNAPSHOT = (): McpSyncState => EMPTY_MCP_SYNC_STATE

type McpView = { readonly kind: 'list' } | { readonly kind: 'new' } | { readonly kind: 'edit'; readonly id: string }

/** Props for {@link McpPanel}. */
export interface McpPanelProps {
  readonly controller?: McpSyncController | undefined
  readonly tt: Translate
}

function failureText(failure: McpSyncFailure, tt: Translate): string {
  if (failure.kind === 'conflict') return tt('mcp.sync.conflict')
  if (failure.kind === 'refused') return tt('mcp.sync.refused', { message: failure.message })
  return tt('mcp.sync.errorAction', { message: failure.message })
}

function transportTag(server: McpCustomServerView, tt: Translate): ReactNode {
  if (server.raw === undefined) return null
  const stdio = server.raw['transport'] === 'stdio'
  return <span className="dsm-tag">{tt(stdio ? 'mcp.transport.stdio' : 'mcp.transport.http')}</span>
}

function McpRow({ server, runtimeView, managerAttached, ready, busy, saving, tt, onEdit, onToggle }: {
  readonly server: McpCustomServerView
  readonly runtimeView: McpManagedServerView | undefined
  readonly managerAttached: boolean
  readonly ready: boolean
  readonly busy: boolean
  readonly saving: boolean
  readonly tt: Translate
  readonly onEdit: (server: McpCustomServerView) => void
  readonly onToggle: (server: McpCustomServerView, next: boolean) => void
}): ReactNode {
  const raw = server.raw
  const target = serverTarget(server)
  const runtime = managerAttached ? runtimeSummary(runtimeView, tt) : undefined
  const toggleDisabled = raw === undefined || !ready || busy || saving
  const tone = server.state === 'on' ? 'on' : server.state === 'failed' ? 'error' : undefined
  return (
    <li className="dsm-mcpRow" data-mcp-server={server.name} data-mcp-state={server.state}>
      <button
        type="button"
        className="dsm-mcpRowMain"
        disabled={raw === undefined}
        onClick={() => onEdit(server)}
        title={raw === undefined ? tt('mcp.row.unreadableHint') : tt('mcp.row.editHint')}
        aria-label={tt('mcp.row.editLabel', { name: server.name })}
      >
        <span className="dsm-mcpRowTitle">
          <span className="dsm-mcpRowName">{server.name}</span>
          <span className="dsm-statusPill" data-on={tone === 'on' ? 'true' : undefined} data-tone={tone === 'error' ? 'error' : undefined}>
            {serverStateLabel(server, tt)}
          </span>
          {transportTag(server, tt)}
          {server.inherited ? (
            <span className="dsm-tag" title={tt('mcp.row.inheritedHint')}>{tt('mcp.row.inheritedTag')}</span>
          ) : null}
          {raw === undefined ? (
            <span className="dsm-tag" data-tone="warn">{tt('mcp.row.unreadableTag')}</span>
          ) : null}
        </span>
        {target !== undefined && target !== '' ? <span className="dsm-mcpEndpoint">{target}</span> : null}
        {server.state === 'failed' ? (
          <span className="dsm-mcpRowError">{tt('mcp.row.failed', { message: server.error })}</span>
        ) : null}
        {runtime === undefined ? null : (
          <span className="dsm-mcpRuntime">
            <span
              className="dsm-tag"
              data-tone={runtime.tone === 'ok' ? 'ok' : runtime.tone === 'error' ? 'error' : runtime.tone === 'warn' ? 'warn' : 'muted'}
            >
              {runtime.label}
            </span>
            {runtime.detail === undefined ? null : (
              <span className="dsm-mcpRuntimeDetail" title={runtime.detail}>{runtime.detail}</span>
            )}
          </span>
        )}
      </button>
      <div className="dsm-mcpRowActions">
        <button
          type="button"
          role="switch"
          aria-checked={server.state !== 'off'}
          aria-label={tt('mcp.row.enableLabel', { name: server.name })}
          title={raw === undefined ? tt('mcp.row.unreadableHint') : undefined}
          className="dsm-switch"
          data-on={server.state !== 'off' ? 'true' : undefined}
          data-mcp-toggle
          disabled={toggleDisabled}
          onClick={() => onToggle(server, server.state === 'off')}
        >
          <span className="dsm-switchKnob" aria-hidden="true" />
        </button>
      </div>
    </li>
  )
}

/**
 * Render the MCP tab: the list of official custom-server rows, or the editor
 * for one row (or a new one).
 *
 * @param props - the shared controller and dictionary.
 */
export function McpPanel(props: McpPanelProps): ReactNode {
  const { controller, tt } = props
  const snapshot = useSyncExternalStore(
    controller?.subscribe ?? NOOP_SUBSCRIBE,
    controller?.getSnapshot ?? EMPTY_SNAPSHOT,
    controller?.getSnapshot ?? EMPTY_SNAPSHOT,
  )
  const [view, setView] = useState<McpView>({ kind: 'list' })
  const [enabling, setEnabling] = useState<McpCustomServerView | undefined>(undefined)

  useEffect(() => {
    controller?.ensure()
  }, [controller])

  const toggleServer = useCallback((server: McpCustomServerView, next: boolean): void => {
    if (controller === undefined) return
    if (next && server.raw?.transport === 'stdio') {
      setEnabling(server)
      return
    }
    void controller.setEnabled(server.id, next)
  }, [controller])

  const connected = snapshot.connectorsAttached
  const ready = connected && snapshot.status === 'ready'

  const failureBanner = snapshot.failure === undefined ? null : (
    <div className="dsm-banner" data-tone={snapshot.failure.kind === 'conflict' ? 'warn' : 'error'} role="alert">
      <span>{failureText(snapshot.failure, tt)}</span>
      <span className="dsm-bannerActions">
        <button
          type="button"
          className="dsm-btn dsm-btnSm"
          onClick={() => controller?.dismissFailure()}
        >
          {tt('common.close')}
        </button>
      </span>
    </div>
  )

  const streamBanner = snapshot.status === 'error' ? (
    <div className="dsm-banner" data-tone="error" role="alert">
      <span>{snapshot.streamError === undefined
        ? tt('mcp.sync.streamErrorGeneric')
        : tt('mcp.sync.streamError', { message: snapshot.streamError })}</span>
      <span className="dsm-bannerActions">
        <button type="button" className="dsm-btn dsm-btnSm" onClick={() => controller?.retry()}>
          {tt('mcp.retry')}
        </button>
      </span>
    </div>
  ) : null

  const runtimeBanner = snapshot.managerAttached && snapshot.runtimeStatus === 'error' ? (
    <div className="dsm-banner" data-tone="warn" role="alert">
      <span>{tt('mcp.sync.runtimeError', { message: snapshot.runtimeError ?? '' })}</span>
      <span className="dsm-bannerActions">
        <button type="button" className="dsm-btn dsm-btnSm" onClick={() => controller?.retry()}>
          {tt('mcp.retry')}
        </button>
      </span>
    </div>
  ) : null

  const managerHint = connected && snapshot.status !== 'unavailable' && !snapshot.managerAttached ? (
    <div className="dsm-banner" data-tone="warn">
      {tt('mcp.sync.managerUnavailable')}
    </div>
  ) : null

  const notices = (
    <>
      {failureBanner}
      {streamBanner}
      {runtimeBanner}
      {managerHint}
    </>
  )

  if (view.kind !== 'list') {
    const editingId = view.kind === 'edit' ? view.id : undefined
    const selectedRow = editingId === undefined
      ? undefined
      : snapshot.servers.find((server) => server.id === editingId)
    return (
      <div className="dsm-mcpPane" data-mcp-panel>
        {notices}
        {controller === undefined ? (
          <div className="dsm-banner" data-tone="warn" role="alert">{tt('mcp.sync.unavailableTitle')}</div>
        ) : (
          <McpEditor
            key={editingId ?? 'new'}
            controller={controller}
            state={snapshot}
            tt={tt}
            row={selectedRow}
            editingId={editingId}
            servers={snapshot.servers}
            onClose={() => setView({ kind: 'list' })}
            onSaved={() => setView({ kind: 'list' })}
          />
        )}
      </div>
    )
  }

  const enabled = snapshot.servers.filter((server) => server.state !== 'off').length
  const total = snapshot.servers.length

  return (
    <div className="dsm-mcpPane" data-mcp-panel>
      <div className="dsm-mcpHead">
        <div className="dsm-mcpTitleBlock">
          <h2 className="dsm-mcpTitle">{tt('mcp.title')}</h2>
          <p className="dsm-hint">{tt('mcp.subtitle')}</p>
        </div>
        <span className="dsm-spacer" />
        {snapshot.status === 'ready' ? (
          <span className="dsm-tag" data-tone="ok">{tt('mcp.sync.live')}</span>
        ) : snapshot.status === 'loading' ? (
          <span className="dsm-tag">{tt('mcp.sync.loadingShort')}</span>
        ) : null}
        <button
          type="button"
          className="dsm-btn dsm-btnSm"
          disabled={!controller || !connected}
          onClick={() => controller?.refresh()}
          data-mcp-refresh
        >
          {tt('mcp.refresh')}
        </button>
        <button
          type="button"
          className="dsm-btn dsm-btnSm dsm-btnPrimary"
          disabled={!controller || !ready}
          onClick={() => setView({ kind: 'new' })}
          data-mcp-add
        >
          {tt('mcp.addServer')}
        </button>
      </div>

      {notices}

      {controller === undefined || !connected ? (
        <div className="dsm-empty">
          <span className="dsm-emptyTitle">{tt('mcp.sync.unavailableTitle')}</span>
          <span className="dsm-emptyHint">{tt('mcp.sync.unavailableHint')}</span>
        </div>
      ) : snapshot.status === 'unavailable' ? (
        <div className="dsm-banner" data-tone="warn" role="alert">{tt('mcp.sync.unavailableHost')}</div>
      ) : snapshot.status === 'idle' || snapshot.status === 'loading' ? (
        <div className="dsm-empty">
          <span className="dsm-emptyTitle">{tt('mcp.sync.loading')}</span>
        </div>
      ) : snapshot.servers.length === 0 && snapshot.status === 'ready' ? (
        <div className="dsm-empty">
          <span className="dsm-emptyTitle">{tt('mcp.list.empty')}</span>
          <span className="dsm-emptyHint">{tt('mcp.list.emptyHint')}</span>
        </div>
      ) : (
        <>
          {total > 0 ? (
            <p className="dsm-stats">{tt('mcp.stats.line', { total, enabled, disabled: total - enabled })}</p>
          ) : null}
          <ul className="dsm-mcpList">
            {snapshot.servers.map((server) => (
              <McpRow
                key={server.id}
                server={server}
                runtimeView={runtimeViewOf(snapshot.runtime, server.name)}
                managerAttached={snapshot.managerAttached}
                ready={ready}
                busy={snapshot.busy}
                saving={snapshot.saving}
                tt={tt}
                onEdit={(target) => setView({ kind: 'edit', id: target.id })}
                onToggle={toggleServer}
              />
            ))}
          </ul>
        </>
      )}

      {enabling === undefined ? null : (
        <McpRiskDialog
          tt={tt}
          title={tt('mcp.form.riskTitle')}
          body={tt('mcp.form.riskEnableBody', {
            command: serverTarget(enabling) ?? enabling.name,
          })}
          confirmLabel={tt('mcp.form.riskEnableConfirm')}
          onCancel={() => setEnabling(undefined)}
          onConfirm={() => {
            const target = enabling
            setEnabling(undefined)
            if (target !== undefined) void controller?.setEnabled(target.id, true)
          }}
        />
      )}
    </div>
  )
}
