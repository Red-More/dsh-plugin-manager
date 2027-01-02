/**
 * The plugin's MCP tab.
 *
 * It is a second window onto the official Connectors custom-server rows: the
 * list and editor follow the official `connectors` and `mcpManager` Remote
 * streams, and every change to a server definition or global switch is
 * submitted through the official services. The workspace layer beside them is
 * this plugin's own `mcp:<serverName>` record for the workspace the top picker
 * is on, read and written through the plugin's host routes.
 *
 * @module dsh-plugin-manager/client/mcp-panel
 */

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import type { McpCustomServerView, McpManagedServerView, McpServerVisibilityState } from '../shared/mcp-types.js'
import type { OverrideValue } from '../shared/types.js'
import { usePopover, type Translate } from './hooks.js'
import {
  EMPTY_MCP_SYNC_STATE,
  type McpSyncController,
  type McpSyncFailure,
  type McpSyncState,
} from './mcp-controller.js'
import {
  mcpRowActions,
  mcpRowEnablement,
  runtimeSummary,
  runtimeViewOf,
  serverGlobalEnabled,
  serverTarget,
  type McpRowAction,
} from './mcp-view.js'
import { AnchoredMenu } from './components/anchored-menu.js'
import { InfoTip } from './components/info-tip.js'
import { McpEditor } from './components/mcp-editor.js'
import { McpRiskDialog } from './components/mcp-dialogs.js'
import { EnablementSplit } from './components/split-button.js'

const NOOP_SUBSCRIBE = (): (() => void) => () => undefined
const EMPTY_SNAPSHOT = (): McpSyncState => EMPTY_MCP_SYNC_STATE

type McpView = { readonly kind: 'list' } | { readonly kind: 'new' } | { readonly kind: 'edit'; readonly id: string }

/** Props for {@link McpPanel}. */
export interface McpPanelProps {
  readonly controller?: McpSyncController | undefined
  readonly tt: Translate
  /** The workspace the shared top picker is on; empty before it settles. */
  readonly workspace?: string | undefined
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

function McpRow({ server, runtimeView, managerAttached, ready, busy, saving, overridesBusy, workspace, override, globalEnabled, serverState, paused, enforcementAvailable, tt, onEdit, onCommand }: {
  readonly server: McpCustomServerView
  readonly runtimeView: McpManagedServerView | undefined
  readonly managerAttached: boolean
  readonly ready: boolean
  readonly busy: boolean
  readonly saving: boolean
  readonly overridesBusy: boolean
  readonly workspace: string
  readonly override: OverrideValue
  readonly globalEnabled: boolean
  readonly serverState: McpServerVisibilityState | undefined
  readonly paused: boolean
  readonly enforcementAvailable: boolean
  readonly tt: Translate
  readonly onEdit: (server: McpCustomServerView) => void
  readonly onCommand: (server: McpCustomServerView, action: McpRowAction) => void
}): ReactNode {
  const raw = server.raw
  const target = serverTarget(server)
  const runtime = managerAttached ? runtimeSummary(runtimeView, tt) : undefined
  const menu = usePopover()
  const caretRef = useRef<HTMLButtonElement | null>(null)

  const enablement = mcpRowEnablement(server, override, globalEnabled)
  const heldForWorkspace = !globalEnabled && serverState?.mountDesired === true
  const mountPending = serverState?.mountPending === true
  const mountError = serverState?.mountError
  const mountNotice = serverState?.mountNotice
  const visibleWorkspaceLabels = (serverState?.visibleWorkspaces ?? [])
    .map((root) => root.split(/[\\/]/).filter((part) => part !== '').pop() ?? root)
    .join(', ')
  const unreadableReason = tt('mcp.row.unreadableHint')
  const writing = busy || saving || overridesBusy
  const globalBlockedReason = raw === undefined
    ? unreadableReason
    : !ready ? tt('mcp.sync.loading') : undefined
  const workspaceBlockedReason = paused
    ? tt('mcp.reason.paused')
    : raw === undefined
      ? unreadableReason
      : workspace === ''
        ? tt('mcp.reason.workspaceUnavailable')
        : !enforcementAvailable
          ? tt('mcp.reason.enforcementUnavailable')
          : !ready
            ? tt('mcp.sync.loading')
            : undefined
  const actions = mcpRowActions({
    globalEnabled: enablement.globalEnabled,
    override: enablement.override,
    effectiveEnabled: enablement.effectiveEnabled,
    canWriteGlobal: raw !== undefined && ready && !writing,
    canWriteWorkspace: raw !== undefined && ready && workspace !== '' && enforcementAvailable && !writing,
    paused,
    ...(globalBlockedReason === undefined ? {} : { globalBlockedReason }),
    ...(workspaceBlockedReason === undefined ? {} : { workspaceBlockedReason }),
  }, tt)

  const globalPillLabel = server.state === 'failed'
    ? tt('mcp.row.state.failed')
    : globalEnabled ? tt('mcp.statusPill.globalEnabled') : tt('mcp.statusPill.globalDisabled')
  const globalTone = server.state === 'failed' ? 'error' : globalEnabled ? 'on' : undefined
  const overridePillLabel = enablement.override === 'disabled'
    ? tt('mcp.statusPill.overrideDisabled')
    : enablement.override === 'enabled'
      ? tt('mcp.statusPill.overrideEnabled')
      : null

  return (
    <li
      className="dsm-mcpRow"
      data-mcp-server={server.name}
      data-mcp-state={server.state}
      data-mcp-global={globalEnabled ? 'on' : 'off'}
      data-mcp-override={enablement.override}
      data-mcp-effective={enablement.effectiveEnabled ? 'on' : 'off'}
    >
      <button
        type="button"
        className="dsm-mcpRowMain"
        disabled={raw === undefined}
        onClick={() => onEdit(server)}
        title={raw === undefined ? unreadableReason : tt('mcp.row.editHint')}
        aria-label={tt('mcp.row.editLabel', { name: server.name })}
      >
        <span className="dsm-mcpRowTitle">
          <span className="dsm-mcpRowName">{server.name}</span>
          <span
            className="dsm-statusPill"
            data-on={globalTone === 'on' ? 'true' : undefined}
            data-tone={globalTone === 'error' ? 'error' : undefined}
            data-mcp-pill="global"
          >
            {globalPillLabel}
          </span>
          {overridePillLabel === null ? null : (
            <span
              className="dsm-statusPill"
              data-scoped="true"
              data-mcp-pill="override"
            >
              {overridePillLabel}
            </span>
          )}
          <span
            className="dsm-statusPill"
            data-on={enablement.effectiveEnabled ? 'true' : undefined}
            data-tone={enablement.effectiveEnabled ? undefined : 'warn'}
            data-mcp-pill="effective"
          >
            {enablement.effectiveEnabled ? tt('mcp.statusPill.effectiveEnabled') : tt('mcp.statusPill.effectiveDisabled')}
          </span>
          {transportTag(server, tt)}
          {server.inherited ? (
            <span className="dsm-tag" title={tt('mcp.row.inheritedHint')}>{tt('mcp.row.inheritedTag')}</span>
          ) : null}
          {raw === undefined ? (
            <span className="dsm-tag" data-tone="warn">{tt('mcp.row.unreadableTag')}</span>
          ) : null}
          {heldForWorkspace ? (
            <span
              className="dsm-tag"
              data-tone="ok"
              data-mcp-held="true"
              title={tt('mcp.row.heldForWorkspaceHint', { workspaces: visibleWorkspaceLabels })}
            >
              {tt('mcp.row.heldForWorkspace')}
            </span>
          ) : null}
          {mountPending ? (
            <span className="dsm-tag" data-mcp-mount-pending="true">{tt('mcp.row.mountSyncing')}</span>
          ) : null}
          {mountNotice === 'official-toggle-reverted' ? (
            <span className="dsm-tag" data-tone="warn" data-mcp-mount-notice="reverted">
              {tt('mcp.row.mountNoticeReverted')}
            </span>
          ) : mountNotice === 'official-toggle-adopted' ? (
            <span className="dsm-tag" data-tone="muted" data-mcp-mount-notice="adopted">
              {tt('mcp.row.mountNoticeAdopted')}
            </span>
          ) : null}
        </span>
        {target !== undefined && target !== '' ? <span className="dsm-mcpEndpoint">{target}</span> : null}
        {server.state === 'failed' ? (
          <span className="dsm-mcpRowError">{tt('mcp.row.failed', { message: server.error })}</span>
        ) : null}
        {mountError === undefined ? null : (
          <span className="dsm-mcpRowError" data-mcp-mount-error>{tt('mcp.row.mountError', { message: mountError })}</span>
        )}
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
      <div className="dsm-mcpRowActions" data-mcp-actions>
        <EnablementSplit
          main={actions.main}
          busy={writing}
          tt={tt}
          caretRef={caretRef}
          menuOpen={menu.open}
          onMenuToggle={menu.toggle}
          onRun={(action) => onCommand(server, action)}
          showCaret={actions.choices.length > 0}
        />
        <AnchoredMenu
          anchor={caretRef}
          open={menu.open}
          onClose={menu.close}
          label={tt('switch.submenu')}
        >
          {actions.choices.map((choice) => (
            <button
              key={choice.key}
              type="button"
              role="menuitem"
              className="dsm-menuItem"
              title={choice.title}
              disabled={writing || choice.disabled}
              onClick={() => {
                menu.close()
                onCommand(server, choice)
              }}
            >
              {choice.label}
            </button>
          ))}
        </AnchoredMenu>
      </div>
    </li>
  )
}

/**
 * Render the MCP tab: the list of official custom-server rows, or the editor
 * for one row (or a new one).
 *
 * @param props - the shared controller, dictionary and current workspace.
 */
export function McpPanel(props: McpPanelProps): ReactNode {
  const { controller, tt } = props
  const workspace = props.workspace ?? ''
  const snapshot = useSyncExternalStore(
    controller?.subscribe ?? NOOP_SUBSCRIBE,
    controller?.getSnapshot ?? EMPTY_SNAPSHOT,
    controller?.getSnapshot ?? EMPTY_SNAPSHOT,
  )
  const [view, setView] = useState<McpView>({ kind: 'list' })
  const [risk, setRisk] = useState<{
    readonly server: McpCustomServerView
    readonly action: McpRowAction
    readonly workspace: string
  } | undefined>(undefined)

  useEffect(() => {
    controller?.ensure()
  }, [controller])

  useEffect(() => {
    if (typeof controller?.setWorkspace === 'function') controller.setWorkspace(workspace)
  }, [controller, workspace])

  const execute = useCallback(async (
    server: McpCustomServerView,
    action: McpRowAction,
    targetWorkspace: string,
  ): Promise<void> => {
    if (controller === undefined) return
    if (action.command.global !== undefined) {
      const result = await controller.setGlobal(server.name, action.command.global)
      if (!result.ok) return
    }
    const override = action.command.override
    if (override === 'disabled' || override === 'enabled' || override === 'default') {
      const current = controller.getSnapshot().overrides[server.name] ?? 'default'
      // A global action on a row with no workspace override has nothing to
      // clear; skipping the write keeps the global switch usable even before
      // the workspace picker settled.
      if (override !== current) await controller.setOverride(server.name, override, targetWorkspace)
    }
  }, [controller])

  const runCommand = useCallback((server: McpCustomServerView, action: McpRowAction): void => {
    if (controller === undefined) return
    // A local command needs the same explicit risk acknowledgement as creating
    // or saving one whenever this action starts a process: enabling globally or
    // enabling in a workspace while the official row is currently off. Clearing
    // an override or switching off never starts one.
    const startsServer = server.state === 'off'
      && (action.command.global === true || action.command.override === 'enabled')
    if (startsServer && server.raw?.transport === 'stdio') {
      setRisk({ server, action, workspace: snapshot.workspace })
      return
    }
    void execute(server, action, snapshot.workspace)
  }, [controller, execute, snapshot.workspace])

  const connected = snapshot.connectorsAttached
  const ready = connected && snapshot.status === 'ready'
  const overrideOf = (server: McpCustomServerView): OverrideValue =>
    snapshot.overridesPaused ? 'default' : snapshot.overrides[server.name] ?? 'default'
  const globalOf = (server: McpCustomServerView): boolean =>
    snapshot.serverStates[server.name]?.globalEnabled ?? serverGlobalEnabled(server)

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

  const overridesErrorBanner = workspace !== '' && snapshot.overridesStatus === 'error' ? (
    <div className="dsm-banner" data-tone="error" role="alert">
      <span>{tt('mcp.overrides.error', { message: snapshot.overridesError ?? '' })}</span>
      <span className="dsm-bannerActions">
        <button
          type="button"
          className="dsm-btn dsm-btnSm"
          onClick={() => {
            if (typeof controller?.reloadOverrides === 'function') void controller.reloadOverrides()
          }}
        >
          {tt('mcp.retry')}
        </button>
      </span>
    </div>
  ) : null

  const pausedBanner = workspace !== '' && snapshot.overridesPaused ? (
    <div className="dsm-banner" data-tone="warn" role="alert">
      {tt('mcp.overrides.pausedBanner')}
    </div>
  ) : null

  const enforcementBanner = workspace !== '' && snapshot.overridesStatus === 'ready'
    && !snapshot.enforcement.available && snapshot.servers.length > 0 ? (
      <div className="dsm-banner" data-tone="warn" role="alert">
        {tt('mcp.enforcement.unavailable')}
      </div>
    ) : null

  const degradedBanner = snapshot.enforcement.available && snapshot.enforcement.visibilityDegraded === true ? (
    <div className="dsm-banner" data-tone="warn" role="alert" data-mcp-enforcement-degraded>
      {tt('mcp.enforcement.degraded')}
    </div>
  ) : null

  const orphanBanner = snapshot.orphans.length > 0 && snapshot.status === 'ready' ? (
    <div className="dsm-banner" data-tone="warn" role="alert" data-mcp-orphans>
      <span>{tt('mcp.overrides.orphans', { names: snapshot.orphans.join(', ') })}</span>
      <span className="dsm-bannerActions">
        <button
          type="button"
          className="dsm-btn dsm-btnSm"
          disabled={snapshot.overridesBusy}
          onClick={() => {
            if (typeof controller?.pruneOrphans !== 'function') return
            void controller.pruneOrphans(snapshot.servers.map((server) => server.name))
          }}
        >
          {tt('mcp.overrides.clearOrphans')}
        </button>
      </span>
    </div>
  ) : null

  const notices = (
    <>
      {failureBanner}
      {streamBanner}
      {runtimeBanner}
      {managerHint}
      {overridesErrorBanner}
      {pausedBanner}
      {enforcementBanner}
      {degradedBanner}
      {orphanBanner}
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

  let enabled = 0
  for (const server of snapshot.servers) {
    if (mcpRowEnablement(server, overrideOf(server), globalOf(server)).effectiveEnabled) enabled += 1
  }
  const total = snapshot.servers.length

  return (
    <div className="dsm-mcpPane" data-mcp-panel data-mcp-workspace={workspace}>
      <div className="dsm-mcpHead">
        <div className="dsm-mcpTitleBlock">
          <div className="dsm-mcpTitleRow">
            <h2 className="dsm-mcpTitle">{tt('mcp.title')}</h2>
            <InfoTip label={tt('mcp.workspace.infoLabel')}>
              <span>{tt('mcp.workspace.hint')}</span>
            </InfoTip>
          </div>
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
                overridesBusy={snapshot.overridesBusy}
                workspace={workspace}
                override={overrideOf(server)}
                globalEnabled={globalOf(server)}
                serverState={snapshot.serverStates[server.name]}
                paused={snapshot.overridesPaused}
                enforcementAvailable={snapshot.enforcement.available}
                tt={tt}
                onEdit={(target) => setView({ kind: 'edit', id: target.id })}
                onCommand={runCommand}
              />
            ))}
          </ul>
        </>
      )}

      {risk === undefined ? null : (
        <McpRiskDialog
          tt={tt}
          title={tt('mcp.form.riskTitle')}
          body={tt('mcp.form.riskEnableBody', {
            command: serverTarget(risk.server) ?? risk.server.name,
          })}
          confirmLabel={tt('mcp.form.riskEnableConfirm')}
          onCancel={() => setRisk(undefined)}
          onConfirm={() => {
            const pending = risk
            setRisk(undefined)
            void execute(pending.server, pending.action, pending.workspace)
          }}
        />
      )}
    </div>
  )
}
