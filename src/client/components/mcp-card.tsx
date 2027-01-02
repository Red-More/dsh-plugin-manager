/**
 * One MCP server card.
 *
 * The card mirrors the skill module's three-region layout. Its status pill
 * names the layer that makes the row effective: the global config file
 * (`mcp.json`), this workspace's `.agent/mcp.json`, or neither. The row button
 * toggles only this workspace's entry; the global switch is repo-wide and lives
 * in the panel header.
 *
 * @module dsh-plugin-manager/client/components/mcp-card
 */

import { useRef, type ReactNode } from 'react'
import type { McpRow } from '../../shared/mcp-types.js'
import { usePopover, type Translate } from '../hooks.js'
import {
  endpointOf,
  mcpRowActions,
  runtimeLabelKey,
  runtimeTone,
} from '../mcp-view.js'
import { AnchoredMenu } from './anchored-menu.js'
import { McpGlyph } from './icons.js'
import { EnablementSplit } from './split-button.js'

/** Props for {@link McpCard}. */
export interface McpCardProps {
  readonly row: McpRow
  readonly busy: boolean
  readonly tt: Translate
  readonly error: string | undefined
  readonly onCommand: (row: McpRow, action: ReturnType<typeof mcpRowActions>['main']) => void
  readonly onEdit: (row: McpRow) => void
  readonly onDuplicate: (row: McpRow) => void
  readonly onDelete: (row: McpRow) => void
  readonly onTest: (row: McpRow) => void
  readonly onReconnect: (row: McpRow) => void
}

/** The transport label a tag shows. */
function transportKey(row: McpRow): 'mcp.transport.stdio' | 'mcp.transport.http' {
  return row.definition.transport === 'stdio' ? 'mcp.transport.stdio' : 'mcp.transport.http'
}

/** Render one MCP server card. */
export function McpCard(props: McpCardProps): ReactNode {
  const { row, busy, tt, error } = props
  const reason = row.reason === null ? '' : tt(`mcp.reason.${row.reason}`)
  const endpoint = endpointOf(row.definition)
  const workspaceScoped = row.source === 'workspace'
  const workspaceListed = row.workspaceEnabled || row.override === 'enabled'

  const overrideMenu = usePopover()
  const moreMenu = usePopover()
  const caretRef = useRef<HTMLButtonElement | null>(null)
  const moreRef = useRef<HTMLButtonElement | null>(null)

  const statusLabel = row.globalEnabled
    ? tt('mcp.statusPill.globalEnabled')
    : workspaceListed
      ? tt('mcp.statusPill.workspaceEnabled')
      : tt('mcp.statusPill.globalDisabled')

  const actions = mcpRowActions(row, tt)
  const connectionKey = runtimeLabelKey(row.runtime.state)
  const connectionTone = runtimeTone(row.runtime.state)
  const showConnection = row.effectiveEnabled || row.runtime.state === 'failed'

  const moreButton = (
    <button
      ref={moreRef}
      type="button"
      className="dsm-toolBtn"
      aria-label={tt('action.more')}
      aria-haspopup="menu"
      aria-expanded={moreMenu.open}
      title={tt('action.more')}
      disabled={busy}
      onClick={moreMenu.toggle}
    >
      ⋯
    </button>
  )

  return (
    <div className="dsm-cardWrap">
      <div
        className="dsm-card"
        data-enabled={row.effectiveEnabled ? 'true' : undefined}
        data-mcp-source={row.source}
        data-mcp-global={row.globalEnabled ? 'on' : 'off'}
        data-mcp-workspace={workspaceListed ? 'on' : 'off'}
        data-mcp-effective={row.effectiveEnabled ? 'on' : 'off'}
      >
        <div className="dsm-cardHead">
          <span className="dsm-tile" aria-hidden="true">
            <McpGlyph size={9} />
          </span>
          <span className="dsm-name" title={row.name}>{row.name}</span>
          <span className="dsm-tags">
            {workspaceScoped ? (
              <span className="dsm-tag" data-tone="muted" title={tt('mcp.row.workspaceTagHint')}>
                {tt('mcp.row.workspaceTag')}
              </span>
            ) : null}
            <span className="dsm-tag" data-tone="muted" title={endpoint}>
              {tt(transportKey(row))}
            </span>
            {row.definition.toolLoading === 'on-demand' ? (
              <span className="dsm-tag" data-tone="muted" title={tt('mcp.row.lazyHint')}>
                {tt('mcp.row.lazyTag')}
              </span>
            ) : null}
          </span>
        </div>

        <span className="dsm-mcpEndpoint" title={endpoint}>{endpoint}</span>
        <span className="dsm-desc" title={row.description}>
          {row.description === '' ? tt('mcp.row.noDescription') : row.description}
        </span>

        <div className="dsm-cardFoot">
          <span
            className="dsm-statusPill"
            data-on={row.effectiveEnabled ? 'true' : undefined}
            data-scoped={!row.globalEnabled && workspaceListed ? 'true' : undefined}
            title={statusLabel}
          >
            {statusLabel}
          </span>
          {showConnection ? (
            <span
              className="dsm-callChip"
              data-tone={connectionTone === 'warn' ? 'warn' : undefined}
              title={row.runtime.lastError ?? tt(connectionKey)}
            >
              {row.runtime.state === 'connected'
                ? `${tt(connectionKey)} · ${tt('mcp.runtime.toolCount', { count: row.runtime.toolCount })}`
                : tt(connectionKey)}
            </span>
          ) : null}
          {reason === '' ? null : (
            <span className="dsm-cardNote" title={reason}>{reason}</span>
          )}
          <span className="dsm-spacer" />
          <EnablementSplit
            main={actions.main}
            busy={busy}
            tt={tt}
            caretRef={caretRef}
            menuOpen={overrideMenu.open}
            onMenuToggle={overrideMenu.toggle}
            onRun={(action) => props.onCommand(row, action)}
            showCaret={false}
          />
          {moreButton}
        </div>

        <AnchoredMenu anchor={moreRef} open={moreMenu.open} onClose={moreMenu.close} label={tt('action.more')}>
          <button
            type="button"
            role="menuitem"
            className="dsm-menuItem"
            onClick={() => {
              moreMenu.close()
              props.onEdit(row)
            }}
          >
            {tt('action.edit')}
          </button>
          <button
            type="button"
            role="menuitem"
            className="dsm-menuItem"
            disabled={busy}
            onClick={() => {
              moreMenu.close()
              props.onTest(row)
            }}
          >
            {tt('mcp.action.test')}
          </button>
          <button
            type="button"
            role="menuitem"
            className="dsm-menuItem"
            disabled={busy || !row.effectiveEnabled}
            title={row.effectiveEnabled ? tt('mcp.action.reconnect') : tt('mcp.reason.notRunning')}
            onClick={() => {
              moreMenu.close()
              props.onReconnect(row)
            }}
          >
            {tt('mcp.action.reconnect')}
          </button>
          <button
            type="button"
            role="menuitem"
            className="dsm-menuItem"
            onClick={() => {
              moreMenu.close()
              props.onDuplicate(row)
            }}
          >
            {tt('action.duplicate')}
          </button>
          <button
            type="button"
            role="menuitem"
            className="dsm-menuItem"
            data-danger="true"
            disabled={busy}
            onClick={() => {
              moreMenu.close()
              props.onDelete(row)
            }}
          >
            {tt('action.delete')}
          </button>
        </AnchoredMenu>
      </div>

      {error === undefined ? null : (
        <div className="dsm-banner" data-tone="error">{error}</div>
      )}
    </div>
  )
}
