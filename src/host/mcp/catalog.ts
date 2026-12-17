/**
 * Assembling the MCP catalog payload the browser renders.
 *
 * Everything the MCP tab needs for one workspace is built here in one pass: the
 * definitions that apply, both enablement layers resolved, the runtime state of
 * each and the counters. Keeping it in one module is what stops the header
 * statistics from disagreeing with the rows beneath them.
 *
 * @module dsh-plugin-manager/host/mcp/catalog
 */

import { mcpOverrideKey } from '../../shared/mcp-constants.js'
import type { McpGroup, McpListPayload, McpRow, McpScope, McpServerRecord, McpStats } from '../../shared/mcp-types.js'
import type { RestorableInfo, WorkspaceEntry } from '../../shared/types.js'
import { canonicalWorkspaceRoot, type OverrideStore } from '../store/override-store.js'
import type { McpRuntime } from './runtime.js'
import { MCP_SCOPE_LABELS, decorateMcpRow, definitionsFor, resolveMcpEnablement } from './resolve.js'
import type { ProfileMcpRow } from './profile.js'
import type { McpStore } from './store.js'

/** Everything the catalog needs from its host. */
export interface McpCatalogDeps {
  readonly store: McpStore
  /** The shared override store, read for the workspace layer. */
  readonly overrides: OverrideStore
  readonly runtime: McpRuntime
  /**
   * Custom servers declared in the profile composition, read-only here.
   *
   * They live in the profile composition rather than in this plugin's `mcp.json`;
   * the composition (official MCP manager) owns their writes. They are custom
   * servers, not official connector components, so they are merged with
   * `source: 'profile'` rather than `source: 'official'`. Without them the list
   * is empty for a user who only configured servers through profile rows or the
   * official Connectors page.
   */
  readonly profile?: (() => readonly ProfileMcpRow[]) | undefined
  /** Whether this workspace's configuration is paused pending a restore answer. */
  readonly paused: (workspaceRoot: string) => boolean
  /** The restore question for a workspace, when one is pending. */
  readonly restorable: (workspaceRoot: string) => RestorableInfo | null
  /** The workspace rows for the picker, mirroring the skills tab. */
  readonly workspaces: (activeRoot: string) => Promise<WorkspaceEntry[]>
  /** Whether the MCP module is switched on in settings. */
  readonly enabled?: (() => boolean) | undefined
}

/** The catalog builder bound to one host context. */
export interface McpCatalog {
  build(workspaceRoot: string): Promise<McpListPayload>
  /** Resolve one row by name against the workspace in view. */
  find(workspaceRoot: string, name: string): Promise<McpRow | undefined>
}

/**
 * Whether a definition may appear at all in one workspace.
 *
 * A workspace definition belongs to exactly one workspace, so another workspace
 * must not list it: advertising a server that can never be visible there would
 * make the split button promise a switch that does nothing.
 *
 * @param record - the definition.
 * @param scope - the canonical workspace in view.
 * @returns whether the row belongs in this workspace's list.
 */
export function belongsTo(record: McpServerRecord, scope: string): boolean {
  if (record.scope !== 'workspace') return true
  return record.workspaceRoot === scope
}

/**
 * Count the rows that are actually usable.
 *
 * "Enabled" counts the effective layer, not the stored switch: a server this
 * workspace turned off is off here whatever its global flag says.
 *
 * @param groups - the assembled groups.
 * @returns the counters.
 */
export function statsOf(groups: readonly McpGroup[]): McpStats {
  let total = 0
  let enabled = 0
  for (const group of groups) {
    for (const row of group.servers) {
      total += 1
      if (row.effectiveEnabled) enabled += 1
    }
  }
  return { total, enabled, disabled: total - enabled }
}

/**
 * Group rows by the layer they belong to, preserving the display order.
 *
 * @param rows - the assembled rows.
 * @returns the two buckets.
 */
export function rowsByScope(rows: readonly McpRow[]): Record<McpScope, McpRow[]> {
  const global: McpRow[] = []
  const workspace: McpRow[] = []
  for (const row of rows) {
    if (row.scope === 'workspace') workspace.push(row)
    else global.push(row)
  }
  return { global, workspace }
}

/**
 * Create the catalog builder.
 *
 * @param deps - the definition store, the override store and the runtime.
 * @returns the builder the routes call.
 */
export function createMcpCatalog(deps: McpCatalogDeps): McpCatalog {
  const build = async (workspaceRoot: string): Promise<McpListPayload> => {
    const warnings: string[] = []
    // A module switched off in settings still answers the route (the settings
    // page may call it), but exposes no servers so nothing can be acted on.
    if (deps.enabled !== undefined && !deps.enabled()) {
      return {
        available: false,
        workspace: workspaceRoot,
        workspaces: await deps.workspaces(workspaceRoot),
        stats: { total: 0, enabled: 0, disabled: 0 },
        groups: [],
        warnings: ['the MCP module is disabled in settings'],
        restorable: null,
      }
    }
    // Override keys are canonical, so a workspace reached through a symlink reads
    // and writes the same records as its target.
    const scope = await canonicalWorkspaceRoot(workspaceRoot)
    const paused = deps.paused(scope)

    const records = definitionsFor(deps.store.globals(), deps.store.forWorkspace(scope))
    const available = deps.runtime.available()

    const rows: McpRow[] = []
    // Only definitions in view can shadow an official row: a workspace-scoped
    // definition of another workspace is not listed here and does not own the
    // name in this workspace's view.
    const names = new Set(records.map((record) => record.name))
    for (const record of records) {
      if (!belongsTo(record, scope)) continue
      const override = paused ? undefined : deps.overrides.get(scope, mcpOverrideKey(record.name))
      const resolved = resolveMcpEnablement({ record, override, paused })
      rows.push(decorateMcpRow(record, resolved, deps.runtime.info(record.name), available))
    }

    let profile: readonly ProfileMcpRow[] = []
    try {
      profile = deps.profile?.() ?? []
    } catch (error) {
      warnings.push(`cannot read profile MCP configuration: ${error instanceof Error ? error.message : String(error)}`)
    }
    for (const entry of profile) {
      // This plugin's own definition wins if both sources somehow carry one name.
      if (names.has(entry.record.name)) continue
      const resolved = resolveMcpEnablement({
        record: entry.record,
        override: undefined,
        // Pausing only covers this plugin's workspace configuration; an official
        // server keeps running and is reported as the official manager sees it.
        paused: false,
      })
      // These are custom profile rows, not official connectors. The MCP manager
      // owns mounting them; this plugin's own client host being absent must not
      // label them unsupported.
      rows.push(decorateMcpRow(entry.record, resolved, entry.runtime, true, 'profile'))
    }

    if (!available) {
      warnings.push('this composition cannot mount MCP servers, so nothing here can run')
    }
    const failed = rows.filter((row) => row.reason === 'failed')
    if (failed.length > 0) {
      warnings.push(`${failed.length} server(s) failed to start; open the row for the reason`)
    }

    const buckets = rowsByScope(rows)
    const groups: McpGroup[] = []
    for (const bucket of ['global', 'workspace'] as const) {
      const servers = buckets[bucket]
      if (servers.length === 0) continue
      groups.push({ scope: bucket, label: MCP_SCOPE_LABELS[bucket], servers })
    }

    return {
      available,
      workspace: workspaceRoot,
      workspaces: await deps.workspaces(workspaceRoot),
      stats: statsOf(groups),
      groups,
      warnings,
      restorable: deps.restorable(scope),
    }
  }

  const find = async (workspaceRoot: string, name: string): Promise<McpRow | undefined> => {
    const payload = await build(workspaceRoot)
    for (const group of payload.groups) {
      for (const row of group.servers) {
        if (row.name === name) return row
      }
    }
    return undefined
  }

  return { build, find }
}
