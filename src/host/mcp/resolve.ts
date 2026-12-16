/**
 * Combining the two enablement layers for one MCP server.
 *
 * This module is pure: given a definition, the override recorded for the
 * workspace in view and the runtime info, it says what the model actually gets
 * and which controls are honest to offer. It mirrors `enablement/resolve.ts` for
 * skills on purpose, including the four-cell state matrix, so the panel's split
 * button behaves identically in both modules.
 *
 * The one place the two modules differ is what "enabled" costs. A skill is a file
 * the registry reads; an MCP server is a process or an HTTP endpoint that has to
 * be mounted. So a server can be *enabled* and still be unusable because the
 * runtime never mounted it, and that is reported as a reason rather than hidden.
 *
 * @module dsh-plugin-manager/host/mcp/resolve
 */

import { mcpToolPrefix } from '../../shared/mcp-constants.js'
import type {
  McpDisabledReason,
  McpDefinition,
  McpRow,
  McpRuntimeInfo,
  McpRuntimeState,
  McpScope,
  McpServerRecord,
} from '../../shared/mcp-types.js'
/** What a row resolves to before it is assembled. */
export interface ResolvedMcp {
  readonly override: 'default' | 'enabled' | 'disabled'
  readonly effectiveEnabled: boolean
  readonly globalEnabled: boolean
  readonly reason: McpDisabledReason
  readonly paused: boolean
}

/** The input one row needs resolved. */
export interface ResolveMcpInput {
  readonly record: McpServerRecord
  /** The override recorded for the workspace in view, when one is. */
  readonly override: 'enabled' | 'disabled' | undefined
  /** Whether this workspace's configuration is paused awaiting a restore answer. */
  readonly paused: boolean
}

/**
 * Resolve the effective state of one server.
 *
 * Rules, matching the skill module:
 * - no override → the global layer decides;
 * - override `disabled` → off in this workspace only;
 * - override `enabled` → on in this workspace only.
 *
 * A paused workspace resolves as if no override existed: showing a switch as
 * flipped while the user has not decided whether to restore the configuration
 * would answer the question for them.
 *
 * @param input - the definition, the override and the pause state.
 * @returns the resolved layers.
 */
export function resolveMcpEnablement(input: ResolveMcpInput): ResolvedMcp {
  const override = input.paused ? 'default' : input.override ?? 'default'
  const globalEnabled = input.record.enabled
  const effectiveEnabled =
    override === 'enabled' ? true : override === 'disabled' ? false : globalEnabled

  // Both layers are always writable for an MCP server: the global switch flips the
  // definition itself, and the workspace switch records an override. Unlike a
  // provider-backed skill there is no "no body to serve" case, so the only
  // unavailable-direction reason comes from the runtime (see
  // {@link mcpDisabledReasonOf}). Nothing is set here.
  return { override, effectiveEnabled, globalEnabled, reason: null, paused: input.paused }
}

/**
 * Collapse a harness connection status into the state the panel shows.
 *
 * @param status - the raw status object, which this module never constructs.
 * @returns the display state.
 */
export function runtimeStateOf(status: unknown): McpRuntimeState {
  if (typeof status !== 'object' || status === null) return 'unknown'
  const state = (status as { state?: unknown }).state
  switch (state) {
    case 'connected':
      return 'connected'
    case 'connecting':
      return 'connecting'
    case 'reconnecting':
      return 'reconnecting'
    case 'failed':
      return 'failed'
    case 'closed':
    case 'disabled':
      return 'disabled'
    case 'waiting-credentials':
    case 'waiting-authorization':
      return 'waiting'
    default:
      return 'unknown'
  }
}

/** An empty runtime summary, for a server that is not mounted. */
export function emptyRuntime(state: McpRuntimeState = 'disabled'): McpRuntimeInfo {
  return { state, toolCount: 0, lastError: null, tools: [] }
}

/**
 * Assemble the runtime summary a row shows.
 *
 * @param status - the harness status, when the server is mounted.
 * @param tools - the public tool names currently registered for it.
 * @returns the summary.
 */
export function runtimeInfoOf(status: unknown, tools: readonly string[]): McpRuntimeInfo {
  const state = runtimeStateOf(status)
  const toolCount = typeof (status as { toolCount?: unknown } | null)?.toolCount === 'number'
    ? ((status as { toolCount: number }).toolCount)
    : tools.length
  const lastError = typeof (status as { lastError?: unknown } | null)?.lastError === 'string'
    ? ((status as { lastError: string }).lastError)
    : null
  return { state, toolCount, lastError, tools: [...tools] }
}

/**
 * Explain why a row cannot be turned on, as a translation key.
 *
 * A server is different from a skill here: both layers are always writable, so a
 * refusal is never "this row cannot be switched". What can be wrong is the
 * runtime, and that is reported separately so the split button stays enabled
 * (switching a failed server off is a legitimate thing to want).
 *
 * @param resolved - the resolved layers.
 * @param runtime - what the runtime reports.
 * @param available - whether this composition can mount servers at all.
 * @returns the reason, or null.
 */
export function mcpDisabledReasonOf(
  resolved: ResolvedMcp,
  runtime: McpRuntimeInfo,
  available: boolean,
): McpDisabledReason {
  if (!available) return 'unsupported'
  if (resolved.paused) return 'paused'
  if (resolved.effectiveEnabled && runtime.state === 'failed') return 'failed'
  return null
}

/**
 * Assemble one row for the catalog.
 *
 * @param record - the stored definition.
 * @param resolved - the resolved enablement.
 * @param runtime - what the runtime reports.
 * @param available - whether this composition can mount servers at all.
 * @returns the row the browser consumes.
 */
export function decorateMcpRow(
  record: McpServerRecord,
  resolved: ResolvedMcp,
  runtime: McpRuntimeInfo,
  available: boolean,
  source: 'own' | 'official' = 'own',
): McpRow {
  return {
    name: record.name,
    description: record.description,
    definition: record.definition,
    source,
    scope: record.scope,
    workspaceRoot: record.workspaceRoot,
    globalEnabled: resolved.globalEnabled,
    override: resolved.override,
    effectiveEnabled: resolved.effectiveEnabled,
    runtime,
    reason: mcpDisabledReasonOf(resolved, runtime, available),
    paused: resolved.paused,
  }
}

/**
 * The definitions visible in one workspace.
 *
 * A workspace definition shadows nothing: names are globally unique, so a
 * workspace simply contributes its own definitions to the list and sees every
 * global one alongside them, exactly like the skill catalog shows a workspace
 * bucket beside the global bucket.
 *
 * @param globals - every global definition.
 * @param locals - the definitions owned by the workspace in view.
 * @returns the definitions to show, global first.
 */
export function definitionsFor(
  globals: readonly McpServerRecord[],
  locals: readonly McpServerRecord[],
): McpServerRecord[] {
  const merged: McpServerRecord[] = [...globals]
  const present = new Set(merged.map((record) => record.name))
  for (const record of locals) {
    if (present.has(record.name)) continue
    merged.push(record)
  }
  return merged
}

/**
 * Group display labels, kept beside the grouping rule so a new bucket cannot be
 * added without one.
 */
export const MCP_SCOPE_LABELS: Readonly<Record<McpScope, { readonly zh: string; readonly en: string }>> = {
  global: { zh: '全局 MCP', en: 'Global MCP' },
  workspace: { zh: '当前工作区 MCP', en: 'Workspace MCP' },
}

/**
 * The server name behind one public tool name.
 *
 * The harness builds `mcp__<serverName>__<tool>` and normalizes anything outside
 * `[A-Za-z0-9_-]`. Recovering the name from a tool is only used to attribute a
 * registration to a definition, so the prefix check is enough.
 *
 * @param toolName - a public tool name.
 * @param names - the server names worth testing.
 * @returns the matching server name, or null.
 */
export function serverOfTool(toolName: string, names: readonly string[]): string | null {
  for (const name of names) {
    if (toolName.startsWith(mcpToolPrefix(name))) return name
  }
  return null
}

/** Whether a definition has every field its transport needs. */
export function definitionComplete(definition: McpDefinition): boolean {
  if (definition.transport === 'stdio') {
    return typeof definition.command === 'string' && definition.command.trim() !== ''
  }
  return typeof definition.url === 'string' && definition.url.trim() !== ''
}
