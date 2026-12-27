/**
 * Pure view helpers for the MCP tab.
 *
 * They turn the official state shapes (a custom-server row, a manager runtime
 * view, a probe result) into the small pieces of copy and tone the list and the
 * editor render, so those decisions are testable without React.
 *
 * @module dsh-plugin-manager/client/mcp-view
 */

import type {
  McpCustomServerView,
  McpManagedServerView,
  McpProbeState,
  McpRawEntry,
} from '../shared/mcp-types.js'
import type { Translate } from './hooks.js'

/** Fields the official form edits; top-level fields beyond these are preserved from the previous entry. */
const FORM_FIELD_NAMES: readonly string[] = [
  'serverName', 'transport', 'url', 'headers', 'command', 'args', 'env', 'cwd', 'enabled', 'oauth',
]
const FORM_FIELD_SET = new Set(FORM_FIELD_NAMES)
const OAUTH_EDITABLE = new Set(['clientId', 'scope'])

/** The visual tone of one badge. */
export type McpTone = 'ok' | 'warn' | 'error' | 'muted'

/** A runtime status rendered as text. */
export interface McpRuntimeSummary {
  readonly label: string
  readonly detail: string | undefined
  readonly tone: McpTone
}

/**
 * The runtime view of one server, preferring the configured record.
 *
 * @param runtime - the latest official manager list.
 * @param name - the configured server name.
 * @returns the matching record, or undefined.
 */
export function runtimeViewOf(
  runtime: readonly McpManagedServerView[],
  name: string,
): McpManagedServerView | undefined {
  let fallback: McpManagedServerView | undefined
  for (const view of runtime) {
    if (view.name !== name) continue
    if (view.configured) return view
    fallback ??= view
  }
  return fallback
}

/**
 * Render one manager runtime status.
 *
 * @param view - the manager record, when one exists.
 * @param tt - the active dictionary.
 * @returns the label, optional detail and badge tone; undefined when no record exists.
 */
export function runtimeSummary(
  view: McpManagedServerView | undefined,
  tt: Translate,
): McpRuntimeSummary | undefined {
  if (view === undefined) return undefined
  const status = view.status
  switch (status.state) {
    case 'connected':
      return {
        label: tt('mcp.runtime.connected'),
        detail: tt('mcp.runtime.toolCount', { count: status.toolCount }),
        tone: 'ok',
      }
    case 'connecting':
      return { label: tt('mcp.runtime.connecting'), detail: undefined, tone: 'warn' }
    case 'reconnecting':
      return {
        label: tt('mcp.runtime.reconnecting'),
        detail: tt('mcp.runtime.reconnectingDetail', { attempt: status.attempt, maxAttempts: status.maxAttempts }),
        tone: 'warn',
      }
    case 'waiting-credentials':
      return { label: tt('mcp.runtime.waitingCredentials'), detail: status.lastError, tone: 'warn' }
    case 'waiting-authorization':
      return {
        label: tt('mcp.runtime.waitingAuthorization'),
        detail: status.lastError,
        tone: 'warn',
      }
    case 'failed': {
      let detail: string | undefined
      if (status.reason === 'cleanup') {
        detail = status.result.cleanupError
          ?? (status.result.closeConfirmed ? undefined : tt('mcp.runtime.cleanupUnconfirmed'))
      } else {
        detail = status.lastError
      }
      return { label: tt('mcp.runtime.failed'), detail, tone: 'error' }
    }
    case 'closed':
      return {
        label: tt('mcp.runtime.closed'),
        detail: status.result.cleanupError
          ?? (status.result.closeConfirmed ? undefined : tt('mcp.runtime.cleanupUnconfirmed')),
        tone: 'muted',
      }
    case 'disabled':
      return { label: tt('mcp.runtime.disabled'), detail: undefined, tone: 'muted' }
    default:
      return { label: tt('mcp.runtime.unknown'), detail: undefined, tone: 'muted' }
  }
}

/**
 * The endpoint summary of a custom-server row.
 *
 * @param server - the row.
 * @returns the command line (stdio) or URL (http); undefined when the config cannot be read.
 */
export function serverTarget(server: McpCustomServerView): string | undefined {
  const raw = server.raw
  if (raw === undefined) return undefined
  if (raw['transport'] === 'stdio') {
    const command = typeof raw['command'] === 'string' ? raw['command'] : ''
    const args = Array.isArray(raw['args'])
      ? raw['args'].filter((arg): arg is string => typeof arg === 'string' && arg !== '')
      : []
    return [command, ...args].filter((part) => part !== '').join(' ')
  }
  return typeof raw['url'] === 'string' ? raw['url'] : undefined
}

/**
 * The state label of a custom-server row.
 *
 * @param server - the row.
 * @param tt - the active dictionary.
 * @returns the label for the official row state.
 */
export function serverStateLabel(server: McpCustomServerView, tt: Translate): string {
  if (server.state === 'on') return tt('mcp.row.state.on')
  if (server.state === 'off') return tt('mcp.row.state.off')
  return tt('mcp.row.state.failed')
}

/**
 * The visible label of the latest probe.
 *
 * @param probe - the probe state.
 * @param tt - the active dictionary.
 * @returns the label, or undefined before a probe.
 */
export function probeSummary(probe: McpProbeState | undefined, tt: Translate): string | undefined {
  if (probe === undefined) return undefined
  if (probe.status === 'running') return tt('mcp.probe.running')
  if (probe.status === 'passed') {
    return probe.truncated
      ? tt('mcp.probe.passedTruncated', { count: probe.tools })
      : tt('mcp.probe.passed', { count: probe.tools })
  }
  return tt('mcp.probe.failed', { message: probe.message })
}

/**
 * The preserved (form-untouched) field names of one entry, for the form's note.
 *
 * @param raw - the row's config.
 * @returns top-level preserved keys and OAuth metadata keys, in document order.
 */
export function preservedFieldNames(raw: McpRawEntry | undefined): string[] {
  if (raw === undefined) return []
  const names: string[] = []
  for (const key of Object.keys(raw)) {
    if (!FORM_FIELD_SET.has(key)) names.push(key)
  }
  const oauth = raw['oauth']
  if (typeof oauth === 'object' && oauth !== null && !Array.isArray(oauth)) {
    for (const key of Object.keys(oauth)) {
      if (!OAUTH_EDITABLE.has(key)) names.push(`oauth.${key}`)
    }
  }
  return names
}

/**
 * The raw-config signature used to notice an external change while editing.
 *
 * @param row - the current row, or undefined when it is gone.
 * @param editingId - the id of the row being edited; undefined for a new server.
 * @returns a stable signature string.
 */
export function rowSignature(
  row: McpCustomServerView | undefined,
  editingId: string | undefined,
): string {
  if (editingId === undefined) return 'new'
  if (row === undefined) return `gone:${editingId}`
  if (row.raw === undefined) return `${row.id}:unreadable`
  return `${row.id}:${JSON.stringify(row.raw)}`
}
