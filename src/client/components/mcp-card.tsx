/**
 * One MCP server card.
 *
 * It is the same three-region card the skill module uses — identity, a clamped
 * description, and one action bar — because a user who has learned the skills tab
 * should not have to learn a second layout to manage MCP servers. The differences
 * are the ones MCP genuinely needs:
 *
 * - the tile carries a plug glyph instead of a file glyph;
 * - the description region also names the endpoint (a command line or a URL),
 *   because "what does it connect to" is the first question about a server;
 * - the action bar carries a **connection capsule** beside the status pill, which
 *   is the one thing the official connectors page shows and skills have no analogue
 *   for;
 * - the more menu adds "test connection" and "reconnect".
 *
 * Both menus are hosted at the card root for the reason documented in
 * `skill-card.tsx`: the card has no `overflow`, `transform` or reduced opacity, so a
 * fixed-position menu can escape the scrolling column.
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
  /** Run one enablement action for this row. */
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

/**
 * Render one MCP server card.
 *
 * @param props - the row and its handlers.
 */
export function McpCard(props: McpCardProps): ReactNode {
  const { row, busy, tt, error } = props
  const reason = row.reason === null ? '' : tt(`mcp.reason.${row.reason}`)
  const endpoint = endpointOf(row.definition)
  const workspaceScoped = row.scope === 'workspace'
  const overrideScoped = row.override !== 'default'
  // Rows declared in the profile composition are user custom servers, not
  // official connector components. The profile composition owns their writes:
  // this panel shows their state read-only because it must not offer writes it
  // cannot perform.
  const profileScoped = row.source === 'profile'

  const overrideMenu = usePopover()
  const moreMenu = usePopover()
  const caretRef = useRef<HTMLButtonElement | null>(null)
  const moreRef = useRef<HTMLButtonElement | null>(null)

  // The status line names the layer that currently decides the row, exactly as the
  // skill card does, so "why is this on/off" answers in the same words in both tabs.
  const statusLabel = profileScoped
    ? row.effectiveEnabled
      ? tt('mcp.statusPill.profile')
      : tt('mcp.statusPill.globalDisabled')
    : overrideScoped
    ? row.effectiveEnabled
      ? tt('mcp.statusPill.workspaceEnabled')
      : tt('mcp.statusPill.workspaceDisabled')
    : row.globalEnabled
      ? tt('mcp.statusPill.globalEnabled')
      : tt('mcp.statusPill.globalDisabled')

  const actions = mcpRowActions(row, tt)
  const connectionKey = runtimeLabelKey(row.runtime.state)
  const connectionTone = runtimeTone(row.runtime.state)
  // A disabled server has no connection to report: saying "disabled" beside a pill
  // that already says "disabled in this workspace" is noise, so it is dropped.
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
        data-paused={row.paused ? 'true' : undefined}
      >
        <div className="dsm-cardHead">
          <span className="dsm-tile" aria-hidden="true">
            <McpGlyph size={9} />
          </span>
          <span className="dsm-name" title={row.name}>
            {row.name}
          </span>
          <span className="dsm-tags">
            {workspaceScoped ? (
              <span className="dsm-tag" data-tone="muted" title={row.workspaceRoot ?? ''}>
                {tt('mcp.row.workspaceTag')}
              </span>
            ) : null}
            <span className="dsm-tag" data-tone="muted" title={endpoint}>
              {tt(transportKey(row))}
            </span>
            {profileScoped ? (
              <span className="dsm-tag" data-tone="muted" title={tt('mcp.row.profileHint')}>
                {tt('mcp.row.profileTag')}
              </span>
            ) : null}
            {row.definition.toolLoading === 'on-demand' ? (
              <span className="dsm-tag" data-tone="muted" title={tt('mcp.row.lazyHint')}>
                {tt('mcp.row.lazyTag')}
              </span>
            ) : null}
          </span>
        </div>

        {/* The endpoint is the server's identity in practice: two servers with the
            same name and different commands are not the same server. */}
        <span className="dsm-mcpEndpoint" title={endpoint}>
          {endpoint}
        </span>
        <span className="dsm-desc" title={row.description}>
          {row.description === '' ? tt('mcp.row.noDescription') : row.description}
        </span>

        <div className="dsm-cardFoot">
          <span
            className="dsm-statusPill"
            data-on={row.effectiveEnabled ? 'true' : undefined}
            data-scoped={overrideScoped ? 'true' : undefined}
            data-tone={row.paused ? 'warn' : undefined}
            title={row.paused ? tt('mcp.reason.paused') : statusLabel}
          >
            {row.paused ? tt('mcp.row.pausedPill') : statusLabel}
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
            <span className="dsm-cardNote" title={reason}>
              {reason}
            </span>
          )}
          <span className="dsm-spacer" />
          {profileScoped ? null : (
            <>
              <EnablementSplit
                main={actions.main}
                busy={busy}
                tt={tt}
                caretRef={caretRef}
                menuOpen={overrideMenu.open}
                onMenuToggle={overrideMenu.toggle}
                onRun={(action) => props.onCommand(row, action)}
                showCaret={actions.choices.length > 0}
              />
              {moreButton}
            </>
          )}
        </div>

        {profileScoped ? null : (
          <AnchoredMenu
            anchor={caretRef}
            open={overrideMenu.open}
            onClose={overrideMenu.close}
            label={tt('switch.submenu')}
          >
            {actions.choices.map((choice) => (
              <button
                key={choice.key}
                type="button"
                role="menuitem"
                className="dsm-menuItem"
                title={choice.title}
                disabled={busy || choice.disabled}
                onClick={() => {
                  overrideMenu.close()
                  props.onCommand(row, choice)
                }}
              >
                {choice.label}
              </button>
            ))}
          </AnchoredMenu>
        )}

        {profileScoped ? null : (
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
            {/* "Test connection" is the capability the official connectors page has
                and skills do not; it belongs in the menu so the action bar keeps the
                same geometry as a skill card. */}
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
        )}
      </div>

      {error === undefined ? null : (
        <div className="dsm-banner" data-tone="error">
          {error}
        </div>
      )}
    </div>
  )
}
