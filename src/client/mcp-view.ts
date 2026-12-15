/**
 * Pure filtering and form logic for the MCP module.
 *
 * Kept free of React so the rules can be tested directly: server-name grammar,
 * definition completeness, the four-cell enablement matrix, and the matching that
 * decides which rows a query shows. A render test cannot answer "which rows would
 * this query show", because server rendering never runs a keystroke.
 *
 * @module dsh-plugin-manager/client/mcp-view
 */

import { MCP_NAME_MAX, isMcpName, mcpToolPrefix } from '../shared/mcp-constants.js'
import type { MessageKey } from './i18n.js'
import type {
  McpDefinition,
  McpGroup,
  McpKeyValue,
  McpRow,
  McpRuntimeState,
  McpScope,
} from '../shared/mcp-types.js'

/** The active filter set. */
export interface McpFilter {
  readonly query: string
  readonly scope: 'all' | McpScope
  readonly status: 'all' | 'enabled' | 'disabled'
}

/**
 * Match rank: 0 name, 1 tool name, 2 description, undefined when no match.
 *
 * A tool-name hit outranks a description hit because a user who types a tool name
 * is looking for the server that owns it, not for prose that happens to mention it.
 *
 * @param row - the server.
 * @param needle - the lowercased query.
 * @returns the rank, or undefined.
 */
function matchRank(row: McpRow, needle: string): number | undefined {
  if (needle === '') return 0
  if (row.name.toLowerCase().includes(needle)) return 0
  for (const tool of row.runtime.tools) {
    if (tool.toLowerCase().includes(needle)) return 1
  }
  if (row.description.toLowerCase().includes(needle)) return 2
  if (endpointOf(row.definition).toLowerCase().includes(needle)) return 2
  return undefined
}

/** Whether a row survives the scope filter. */
function inScope(row: McpRow, scope: McpFilter['scope']): boolean {
  return scope === 'all' || row.scope === scope
}

/** Whether a row survives the status filter. */
function inStatus(row: McpRow, status: McpFilter['status']): boolean {
  if (status === 'all') return true
  if (status === 'enabled') return row.effectiveEnabled
  return !row.effectiveEnabled
}

/**
 * Apply every filter to the MCP groups.
 *
 * @param groups - the catalog groups.
 * @param filter - the active filter set.
 * @returns the surviving groups, each in match order.
 */
export function filterMcpGroups(groups: readonly McpGroup[], filter: McpFilter): McpGroup[] {
  const needle = filter.query.trim().toLowerCase()
  const result: McpGroup[] = []

  for (const group of groups) {
    const scored: Array<{ row: McpRow; rank: number }> = []
    for (const row of group.servers) {
      if (!inScope(row, filter.scope)) continue
      if (!inStatus(row, filter.status)) continue
      const rank = matchRank(row, needle)
      if (rank === undefined) continue
      scored.push({ row, rank })
    }
    if (scored.length === 0) continue
    scored.sort((a, b) => a.rank - b.rank || a.row.name.localeCompare(b.row.name))
    result.push({ ...group, servers: scored.map((entry) => entry.row) })
  }
  return result
}

/** Count the rows in a filtered view. */
export function countMcpRows(groups: readonly McpGroup[]): number {
  return groups.reduce((sum, group) => sum + group.servers.length, 0)
}

/** The endpoint a definition points at, for display and search. */
export function endpointOf(definition: McpDefinition): string {
  if (definition.transport === 'stdio') {
    const args = definition.args ?? []
    const command = definition.command ?? ''
    return args.length === 0 ? command : `${command} ${args.join(' ')}`
  }
  return definition.url ?? ''
}

/**
 * Which of the four states a row is in.
 *
 * Named by the layer that decides it, exactly like the skill split button, so the
 * two modules speak the same language.
 */
export type McpRowState = 'global-enabled' | 'workspace-enabled' | 'global-disabled' | 'workspace-disabled'

/**
 * The four states a row can display.
 *
 * @param row - the server.
 * @returns the displayed state.
 */
export function mcpRowStateOf(row: McpRow): McpRowState {
  if (row.override === 'enabled') return 'workspace-enabled'
  if (row.override === 'disabled') return 'workspace-disabled'
  return row.globalEnabled ? 'global-enabled' : 'global-disabled'
}

/** One thing a row control can do. */
export interface McpAction {
  readonly key: string
  readonly label: string
  readonly title: string
  readonly disabled: boolean
  /** What running it writes. */
  readonly global?: boolean
  readonly override?: 'enabled' | 'disabled' | 'default'
}

/** Everything the row's control shows. */
export interface McpActions {
  readonly state: McpRowState
  readonly main: McpAction
  readonly choices: readonly McpAction[]
}

/** A translate function, narrowed to what this module calls. */
type Translate = (key: MessageKey) => string

/**
 * Derive the main action and the caret menu for one server row.
 *
 * The labels and the commands are computed from the row on every render, so a
 * state change can never leave a stale option behind — the same rule the skill
 * split button follows.
 *
 * @param row - the server.
 * @param tt - the translate function.
 * @returns the state, the main action and the two menu choices.
 */
export function mcpRowActions(row: McpRow, tt: Translate): McpActions {
  const state = mcpRowStateOf(row)

  const disableGlobal: McpAction = {
    key: 'global-off',
    label: tt('mcp.split.disable'),
    title: tt('mcp.action.disableGlobal'),
    disabled: false,
    global: false,
    override: 'default',
  }
  const enableGlobal: McpAction = {
    key: 'global-on',
    label: tt('mcp.split.enable'),
    title: tt('mcp.action.enableGlobal'),
    disabled: false,
    global: true,
    override: 'default',
  }
  const disableHere: McpAction = {
    key: 'workspace-off',
    label: tt('mcp.split.disableWorkspace'),
    title: tt('mcp.action.disableWorkspace'),
    disabled: false,
    override: 'disabled',
  }
  const enableHere: McpAction = {
    key: 'workspace-on',
    label: tt('mcp.split.enableWorkspace'),
    title: tt('mcp.action.enableWorkspace'),
    disabled: false,
    override: 'enabled',
  }

  const enabled = row.effectiveEnabled
  // The menu always holds exactly the two reverse actions for the current state:
  // `disable here` + `disable` while on, `enable` + `enable here` while off.
  const choices = enabled ? [disableHere, disableGlobal] : [enableGlobal, enableHere]

  // The main button speaks for the row rather than naming a scope: the scope
  // follows from which layer can carry the intent. It always flips the *global*
  // layer, because that is the durable switch; the workspace layer is the
  // deliberate override and lives in the menu.
  const main: McpAction = enabled
    ? { ...disableGlobal, key: 'main' }
    : { ...enableGlobal, key: 'main' }

  return { state, main, choices }
}

/**
 * The scope chips the MCP tab can show: only the buckets that have rows.
 *
 * @param scope - the current scope filter, which may still be a remembered
 *   skills-tab value such as `builtin`; anything outside the MCP buckets is
 *   treated as `all`.
 * @returns the scale filter in MCP terms.
 */
export function mcpScopeOf(scope: import('../shared/types.js').ScopeFilter): 'all' | McpScope {
  return scope === 'global' || scope === 'workspace' ? scope : 'all'
}

/** The arguments a rename has to preserve: everything but the name. */
export function emptyDefinition(): McpDefinition {
  return {
    transport: 'stdio',
    command: '',
    args: [],
    env: [],
    cwd: '',
    toolLoading: 'eager',
  }
}

/** One editable key/value row, always at least one so the form shows a field. */
export function rowsOf(rows: readonly McpKeyValue[] | undefined): McpKeyValue[] {
  if (rows === undefined || rows.length === 0) return [{ key: '', value: '' }]
  return [...rows]
}

/** Drop empty rows before saving, so the document holds only what was meant. */
export function compactRows(rows: readonly McpKeyValue[]): McpKeyValue[] {
  return rows.filter((row) => row.key.trim() !== '')
}

/** Replace one row of a list. */
export function withRow(
  rows: readonly McpKeyValue[],
  index: number,
  patch: Partial<McpKeyValue>,
): McpKeyValue[] {
  return rows.map((row, at) => (at === index ? { ...row, ...patch } : row))
}

/** Append a blank row. */
export function addedRow(rows: readonly McpKeyValue[]): McpKeyValue[] {
  return [...rows, { key: '', value: '' }]
}

/** Remove one row, keeping at least one so the form never loses its field. */
export function removedRow(rows: readonly McpKeyValue[], index: number): McpKeyValue[] {
  const next = rows.filter((_row, at) => at !== index)
  return next.length === 0 ? [{ key: '', value: '' }] : next
}

/** A problem the form reports. */
export interface McpProblem {
  /** The field it belongs to, so the form can be scrolled there later. */
  readonly field: 'name' | 'command' | 'url' | 'env' | 'headers' | 'token'
  /** The translation key of the message. */
  readonly messageKey: string
}

/** The draft the form edits. */
export interface McpDraft {
  readonly name: string
  readonly description: string
  readonly definition: McpDefinition
  readonly env: readonly McpKeyValue[]
  readonly headers: readonly McpKeyValue[]
  readonly args: readonly string[]
}

/**
 * Validate one draft.
 *
 * Problems are collected rather than thrown one at a time: the form shows the
 * whole list after the user presses save, which is what the official connectors
 * dialog does, and a user who mistyped three fields should not have to press save
 * three times to learn that.
 *
 * @param draft - the draft to check.
 * @param taken - the names already in use, excluding this draft's own original.
 * @returns every problem, empty when the draft can be saved.
 */
export function validateMcpDraft(draft: McpDraft, taken: readonly string[]): McpProblem[] {
  const problems: McpProblem[] = []

  if (!isMcpName(draft.name)) {
    problems.push({ field: 'name', messageKey: 'mcp.form.problem.name' })
  } else if (draft.name.length > MCP_NAME_MAX) {
    problems.push({ field: 'name', messageKey: 'mcp.form.problem.name' })
  } else if (taken.some((name) => name.toLowerCase() === draft.name.toLowerCase())) {
    // The harness namespace is case-sensitive, but two names differing only in case
    // are indistinguishable to a user reading a list, so they are refused too.
    problems.push({ field: 'name', messageKey: 'mcp.form.problem.nameTaken' })
  }

  if (draft.definition.transport === 'stdio') {
    if ((draft.definition.command ?? '').trim() === '') {
      problems.push({ field: 'command', messageKey: 'mcp.form.problem.command' })
    }
  } else {
    const url = (draft.definition.url ?? '').trim()
    if (url === '') problems.push({ field: 'url', messageKey: 'mcp.form.problem.url' })
    else if (!isHttpUrl(url)) problems.push({ field: 'url', messageKey: 'mcp.form.problem.urlInvalid' })
    if (draft.definition.auth === 'token' && (draft.definition.tokenRef ?? '').trim() === '') {
      problems.push({ field: 'token', messageKey: 'mcp.form.problem.token' })
    }
  }

  for (const row of draft.env) {
    if (row.key.trim() === '' && row.value.trim() !== '') {
      problems.push({ field: 'env', messageKey: 'mcp.form.problem.rowKey' })
      break
    }
  }
  for (const row of draft.headers) {
    if (row.key.trim() === '' && row.value.trim() !== '') {
      problems.push({ field: 'headers', messageKey: 'mcp.form.problem.rowKey' })
      break
    }
  }

  return problems
}

/** Whether a string is an http(s) URL. */
export function isHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

/**
 * Assemble the definition the form's fields describe.
 *
 * Fields of the other transport are deliberately dropped: the store normalizes
 * them away anyway, and sending them would make a probe of an http definition
 * carry a stale command.
 *
 * @param draft - the draft.
 * @returns the definition to save or probe.
 */
export function definitionOf(draft: McpDraft): McpDefinition {
  const base = draft.definition.transport === 'stdio'
    ? {
        transport: 'stdio' as const,
        command: (draft.definition.command ?? '').trim(),
        args: draft.args.map((arg) => arg.trim()).filter((arg) => arg !== ''),
        env: compactRows(draft.env),
        cwd: (draft.definition.cwd ?? '').trim(),
        toolLoading: draft.definition.toolLoading ?? 'eager',
      }
    : {
        transport: 'streamable-http' as const,
        url: (draft.definition.url ?? '').trim(),
        headers: compactRows(draft.headers),
        auth: draft.definition.auth ?? 'none',
        ...((draft.definition.tokenRef ?? '').trim() !== ''
          ? { tokenRef: (draft.definition.tokenRef ?? '').trim() }
          : {}),
        ...((draft.definition.clientId ?? '').trim() !== ''
          ? { clientId: (draft.definition.clientId ?? '').trim() }
          : {}),
        ...((draft.definition.scope ?? '').trim() !== ''
          ? { scope: (draft.definition.scope ?? '').trim() }
          : {}),
        toolLoading: draft.definition.toolLoading ?? 'eager',
      }
  return base
}

/**
 * The draft a fresh form starts from.
 *
 * The scope is not part of the draft: it is decided by which button opened the
 * form, so a user cannot create a definition whose scope disagrees with the
 * picker they were looking at.
 *
 * @returns the empty draft.
 */
export function newDraft(): McpDraft {
  return {
    name: '',
    description: '',
    definition: emptyDefinition(),
    env: [{ key: '', value: '' }],
    headers: [{ key: '', value: '' }],
    args: [],
  }
}

/** The draft an existing row is edited from. */
export function draftOf(row: McpRow): McpDraft {
  return {
    name: row.name,
    description: row.description,
    definition: { ...row.definition },
    env: rowsOf(row.definition.env),
    headers: rowsOf(row.definition.headers),
    args: [...(row.definition.args ?? [])],
  }
}

/**
 * The tool names one server owns, or the prefix when it has none yet.
 *
 * Used by the card to show what the server contributes without paying a round
 * trip for the full list.
 *
 * @param row - the server.
 * @returns the tool names to show.
 */
export function toolSummaryOf(row: McpRow): string[] {
  if (row.runtime.tools.length > 0) return [...row.runtime.tools]
  return []
}

/** The state label a connection capsule shows. */
export function runtimeLabelKey(state: McpRuntimeState): MessageKey {
  switch (state) {
    case 'connected':
      return 'mcp.runtime.connected'
    case 'connecting':
      return 'mcp.runtime.connecting'
    case 'reconnecting':
      return 'mcp.runtime.reconnecting'
    case 'failed':
      return 'mcp.runtime.failed'
    case 'waiting':
      return 'mcp.runtime.waiting'
    case 'disabled':
      return 'mcp.runtime.disabled'
    default:
      return 'mcp.runtime.unknown'
  }
}

/** The tone a connection capsule uses. */
export function runtimeTone(state: McpRuntimeState): 'ok' | 'warn' | undefined {
  if (state === 'connected') return 'ok'
  if (state === 'failed' || state === 'waiting') return 'warn'
  return undefined
}

/** The tool prefix one server owns, for display. */
export function toolPrefixOf(row: McpRow): string {
  return mcpToolPrefix(row.name)
}
