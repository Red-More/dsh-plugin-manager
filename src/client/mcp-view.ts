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
import { resolveMcpEnablement, type McpEnablement } from '../shared/mcp-enablement.js'
import type { OverrideValue } from '../shared/types.js'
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

/** Whether the official row switch is on (a failed row is still enabled). */
export function serverGlobalEnabled(server: McpCustomServerView): boolean {
  return server.state !== 'off'
}

/** The merged enablement of one server in the workspace in view. */
export interface McpRowEnablement extends McpEnablement {
  /** The logical global switch shown for the row. */
  readonly globalEnabled: boolean
}

/**
 * Merge one official row with the workspace override in view.
 *
 * @param server - the official row.
 * @param override - the workspace override, `default` when none is recorded.
 * @param globalEnabled - the logical global switch; defaults to the official row state.
 * @returns the global, override and effective state shown on the row.
 */
export function mcpRowEnablement(
  server: McpCustomServerView,
  override: OverrideValue,
  globalEnabled: boolean = serverGlobalEnabled(server),
): McpRowEnablement {
  return { globalEnabled, ...resolveMcpEnablement({ globalEnabled, override }) }
}

/** Which layer decides one row, the same four names the other modules use. */
export type McpRowState = 'global-enabled' | 'workspace-enabled' | 'global-disabled' | 'workspace-disabled'

/** Which of the four states one row is in. */
export function mcpRowStateOf(globalEnabled: boolean, override: OverrideValue): McpRowState {
  if (override === 'enabled') return 'workspace-enabled'
  if (override === 'disabled') return 'workspace-disabled'
  return globalEnabled ? 'global-enabled' : 'global-disabled'
}

/** The writes one MCP row action performs. An omitted layer is untouched. */
export interface McpActionCommand {
  /** The official global switch's new value. */
  readonly global?: boolean
  /** The workspace override to write; `default` clears it. */
  readonly override?: OverrideValue
}

/** One thing an MCP row control can do. */
export interface McpRowAction {
  readonly key: string
  readonly label: string
  readonly title: string
  readonly disabled: boolean
  readonly command: McpActionCommand
}

/** Everything an MCP row's split control shows. */
export interface McpRowActions {
  readonly state: McpRowState
  readonly main: McpRowAction
  readonly choices: readonly McpRowAction[]
}

/** The derived facts the action builder needs. */
export interface McpActionInput {
  readonly globalEnabled: boolean
  readonly override: OverrideValue
  readonly effectiveEnabled: boolean
  /** Whether the logical global switch can be written from this row. */
  readonly canWriteGlobal: boolean
  /** Whether a workspace override can be written for this row. */
  readonly canWriteWorkspace: boolean
  readonly paused: boolean
  /** Why the global layer cannot be written, when it cannot. */
  readonly globalBlockedReason?: string | undefined
  /** Why the workspace layer cannot be written, when it cannot. */
  readonly workspaceBlockedReason?: string | undefined
}

/**
 * Derive the main action and the caret menu for one MCP row.
 *
 * Mirrors the skill/agent/rule split control:
 * - the main button always performs the reverse of the effective state on the
 *   global layer when possible, otherwise on the workspace layer;
 * - the caret offers the two reverse directions for the current state.
 *
 * "Enable (workspace)" writes an `enabled` override when the logical global
 * switch is off (the Host keeps the official row mounted for that workspace
 * only), and clears a workspace disable when the global switch is on.
 *
 * @param input - the row's layer state and available writes.
 * @param tt - the active dictionary.
 * @returns the state, main action and menu choices.
 */
export function mcpRowActions(input: McpActionInput, tt: Translate): McpRowActions {
  const unreadableReason = tt('mcp.row.unreadableHint')
  const globalReason = input.globalBlockedReason ?? unreadableReason
  const workspaceReason = input.workspaceBlockedReason ?? tt('mcp.reason.enforcementUnavailable')
  const pausedReason = tt('mcp.reason.paused')

  const disableGlobal: McpRowAction = {
    key: 'global-off',
    label: tt('mcp.split.disable'),
    title: input.canWriteGlobal ? tt('mcp.action.disableGlobal') : globalReason,
    disabled: !input.canWriteGlobal,
    command: { global: false, override: 'default' },
  }

  const enableGlobal: McpRowAction = {
    key: 'global-on',
    label: tt('mcp.split.enable'),
    title: input.canWriteGlobal ? tt('mcp.action.enableGlobal') : globalReason,
    disabled: !input.canWriteGlobal,
    command: { global: true, override: 'default' },
  }

  const disableHere: McpRowAction = {
    key: 'workspace-off',
    label: tt('mcp.split.disableWorkspace'),
    title: input.paused ? pausedReason : input.canWriteWorkspace ? tt('mcp.action.disableWorkspace') : workspaceReason,
    disabled: input.paused || !input.canWriteWorkspace,
    command: { override: 'disabled' },
  }

  const enableHere: McpRowAction = {
    key: 'workspace-on',
    label: tt('mcp.split.enableWorkspace'),
    title: input.paused
      ? pausedReason
      : !input.canWriteWorkspace
        ? workspaceReason
        : input.globalEnabled
          ? tt('mcp.action.enableWorkspace')
          : tt('mcp.action.enableWorkspaceOnly'),
    disabled: input.paused || !input.canWriteWorkspace,
    // A globally disabled server is enabled in this workspace by writing an
    // explicit `enabled` override; a workspace disable under a globally enabled
    // server is restored by clearing the override.
    command: { override: input.globalEnabled ? 'default' : 'enabled' },
  }

  const enabled = input.effectiveEnabled
  const choices: McpRowAction[] = enabled ? [disableHere, disableGlobal] : [enableGlobal, enableHere]

  // A workspace-disabled row whose server is still enabled globally is
  // restored by clearing the override alone, without rewriting the global
  // switch or asking for a risk acknowledgement again.
  const restoreHereOnly = !enabled && input.override === 'disabled' && input.globalEnabled
  const main: McpRowAction = enabled
    ? input.canWriteGlobal
      ? { ...disableGlobal, key: 'main' }
      : {
          ...disableHere,
          key: 'main',
          label: tt('mcp.split.disable'),
          title: input.paused ? pausedReason : input.canWriteWorkspace ? tt('mcp.action.disableWorkspace') : workspaceReason,
          disabled: input.paused || !input.canWriteWorkspace,
        }
    : restoreHereOnly
      ? { ...enableHere, key: 'main', label: tt('mcp.split.enable') }
      : input.canWriteGlobal
        ? { ...enableGlobal, key: 'main' }
        : { ...enableHere, key: 'main', label: tt('mcp.split.enable') }

  return { state: mcpRowStateOf(input.globalEnabled, input.override), main, choices }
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
