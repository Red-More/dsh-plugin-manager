/**
 * One collapsible MCP group holding a grid of server cards.
 *
 * It is the skill group's twin, with one addition: the MCP group head carries a
 * "new server here" action, so a user reading "当前工作区 MCP" can add to that
 * bucket without first choosing a scope in a dialog. That is the same affordance
 * the official connectors page puts in its section heading.
 *
 * @module dsh-plugin-manager/client/components/mcp-group
 */

import type { ReactNode } from 'react'
import type { McpGroup, McpRow } from '../../shared/mcp-types.js'
import type { Translate } from '../hooks.js'
import type { McpActions } from '../mcp-view.js'
import { McpCard } from './mcp-card.js'

/** Props for {@link McpGroupSection}. */
export interface McpGroupSectionProps {
  readonly group: McpGroup
  readonly collapsed: boolean
  readonly locale: string
  readonly tt: Translate
  readonly busyKey: string | null
  readonly rowErrors: Readonly<Record<string, string>>
  readonly onToggle: () => void
  readonly onAdd: () => void
  readonly onCommand: (row: McpRow, action: McpActions['main']) => void
  readonly onEdit: (row: McpRow) => void
  readonly onDuplicate: (row: McpRow) => void
  readonly onDelete: (row: McpRow) => void
  readonly onTest: (row: McpRow) => void
  readonly onReconnect: (row: McpRow) => void
}

/** Stable key for one row. */
export function mcpRowKey(row: McpRow): string {
  return `${row.scope}\u0000${row.name}`
}

/**
 * Render an MCP group.
 *
 * @param props - the group plus card handlers, forwarded unchanged.
 */
export function McpGroupSection(props: McpGroupSectionProps): ReactNode {
  const { group, collapsed, tt } = props
  const label = props.locale.toLowerCase().startsWith('zh') ? group.label.zh : group.label.en

  return (
    <div className="dsm-group">
      <div className="dsm-groupHeadRow">
        <button
          type="button"
          className="dsm-groupHead"
          aria-expanded={!collapsed}
          title={label}
          onClick={props.onToggle}
        >
          <span className="dsm-caret" aria-hidden="true" />
          <span className="dsm-groupTitle">{label}</span>
          <span className="dsm-groupCount">{tt('list.count', { count: group.servers.length })}</span>
          <span className="dsm-groupRule" aria-hidden="true" />
        </button>
        <button
          type="button"
          className="dsm-groupAdd"
          title={tt(group.scope === 'workspace' ? 'mcp.addWorkspace' : 'mcp.addGlobal')}
          aria-label={tt(group.scope === 'workspace' ? 'mcp.addWorkspace' : 'mcp.addGlobal')}
          onClick={props.onAdd}
        >
          +
        </button>
      </div>

      {collapsed ? null : (
        <div className="dsm-grid">
          {group.servers.map((row) => {
            const key = mcpRowKey(row)
            return (
              <McpCard
                key={`card-${key}`}
                row={row}
                busy={props.busyKey === key}
                tt={tt}
                error={props.rowErrors[key]}
                onCommand={props.onCommand}
                onEdit={props.onEdit}
                onDuplicate={props.onDuplicate}
                onDelete={props.onDelete}
                onTest={props.onTest}
                onReconnect={props.onReconnect}
              />
            )
          })}
        </div>
      )}
    </div>
  )
}
