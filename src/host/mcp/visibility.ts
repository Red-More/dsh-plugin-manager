/**
 * MCP visibility: the logical global switch, workspace overrides and the
 * workspaces where a server is visible.
 *
 * The semantic model intentionally differs from the official row switch:
 *
 * - the **logical global switch** (`mcp-global.json`) decides every workspace
 *   without an override;
 * - a workspace `disabled` override hides the server there;
 * - a workspace `enabled` override shows it there even when the logical global
 *   switch is off — the Host keeps the official row mounted for that workspace
 *   and hides the tools everywhere else;
 * - `mountDesired` is true when the logical global switch is on or at least one
 *   non-paused workspace enables the server.
 *
 * `visibleWorkspaces` is the maintained visible-workspace set for one server:
 * every known workspace minus disabled overrides when the global switch is on,
 * or exactly the workspaces whose override enables it when the global switch
 * is off.
 *
 * @module dsh-plugin-manager/host/mcp/visibility
 */

import type { McpServerVisibilityState } from '../../shared/mcp-types.js'
import { isMcpServerName, mcpOverrideKey } from '../../shared/mcp-constants.js'
import type { OverrideValue } from '../../shared/types.js'
import { canonicalWorkspaceRootSync, type OverrideStore } from '../store/override-store.js'
import type { McpGlobalStore } from '../store/mcp-global-store.js'

/** What the visibility helper reads from its host. */
export interface McpVisibilityDeps {
  readonly overrides: OverrideStore
  readonly globals: McpGlobalStore
  /** Whether a workspace's overrides are paused pending a restore answer. */
  readonly paused: (workspaceRoot: string) => boolean
  /** The official row's enabled state, when the manager lists it. */
  readonly officialEnabled: (name: string) => boolean | undefined
  /** Server names the official manager knows; undefined when the manager is unavailable. */
  readonly serverNames: () => readonly string[] | undefined
  /** Workspace roots known to the GUI (registry). */
  readonly knownWorkspaces: () => readonly string[]
}

/** One workspace override of one server. */
interface OverrideEntry {
  readonly root: string
  readonly value: 'enabled' | 'disabled'
}

/** The visibility surface the routes and enforcement share. */
export interface McpVisibility {
  /** Every MCP server name this plugin may have state for. */
  serverNames(): readonly string[]
  /** Remove logical global records for servers the manager no longer knows and no override mentions. */
  cleanupGlobals(): Promise<void>
  /** Record the official state as the initial logical global state when none is stored. */
  ensureGlobal(name: string): Promise<void>
  /** Clean stale globals and initialize the logical state for every known server. */
  ensureKnownServers(): Promise<void>
  /** Set one server's logical global switch. */
  setGlobal(name: string, enabled: boolean): Promise<void>
  /** Forget one server's logical global switch (its official row was removed). */
  removeGlobal(name: string): Promise<void>
  /** The logical global switch: stored value, else the official state, else true. */
  globalEnabled(name: string): boolean
  /** Whether the official row must be mounted right now. */
  mountDesired(name: string): boolean
  /** Non-paused workspaces whose override enables the server. */
  enabledWorkspaces(name: string): readonly string[]
  /** Known workspaces currently allowed to see the server. */
  visibleWorkspaces(name: string): readonly string[]
  /** The raw workspace override of one workspace. */
  workspaceOverride(workspaceRoot: string, name: string): OverrideValue
  /** Whether the server's tools are visible to a Session in that workspace. */
  isVisible(workspaceRoot: string, name: string): boolean
  /** Visibility states for the named servers (defaults to all known servers). */
  states(names?: readonly string[]): Record<string, McpServerVisibilityState>
}

/** Group every valid `mcp:<server>` override by server name in one pass. */
function collectOverrides(store: OverrideStore): Map<string, OverrideEntry[]> {
  const grouped = new Map<string, OverrideEntry[]>()
  for (const record of store.all()) {
    if (!record.name.startsWith('mcp:')) continue
    const server = record.name.slice('mcp:'.length)
    if (!isMcpServerName(server)) continue
    const list = grouped.get(server)
    const entry: OverrideEntry = { root: record.workspaceRoot, value: record.value }
    if (list === undefined) grouped.set(server, [entry])
    else list.push(entry)
  }
  return grouped
}

/** Compare canonical roots without duplicates, keeping the first spelling. */
function uniqueRoots(roots: readonly string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const root of roots) {
    if (typeof root !== 'string' || root === '') continue
    const key = canonicalWorkspaceRootSync(root)
    if (key === '' || seen.has(key)) continue
    seen.add(key)
    out.push(root)
  }
  return out
}

/**
 * Create the visibility helper.
 *
 * @param deps - stores, pause reader, official-state lookup and workspace lists.
 * @returns the visibility surface.
 */
export function createMcpVisibility(deps: McpVisibilityDeps): McpVisibility {
  const managerNames = (): readonly string[] | undefined => {
    try {
      return deps.serverNames()
    } catch {
      return undefined
    }
  }

  const serverNames = (): string[] => {
    const names = new Set<string>()
    for (const name of managerNames() ?? []) {
      if (isMcpServerName(name)) names.add(name)
    }
    try {
      for (const record of deps.overrides.all()) {
        if (!record.name.startsWith('mcp:')) continue
        const name = record.name.slice('mcp:'.length)
        if (isMcpServerName(name)) names.add(name)
      }
    } catch {
      // An unavailable override store contributes no names.
    }
    for (const name of deps.globals.names()) {
      if (isMcpServerName(name)) names.add(name)
    }
    return [...names]
  }

  const globalEnabled = (name: string): boolean => {
    const stored = deps.globals.get(name)
    if (stored !== undefined) return stored
    return deps.officialEnabled(name) ?? true
  }

  const ensureGlobal = async (name: string): Promise<void> => {
    if (deps.globals.get(name) !== undefined) return
    const official = deps.officialEnabled(name)
    if (official === undefined) return
    await deps.globals.ensure(name, official)
  }

  const cleanupGlobals = async (): Promise<void> => {
    const managers = managerNames()
    // Without a readable manager list there is no proof a stored record is stale.
    if (managers === undefined) return
    const known = new Set<string>()
    for (const name of managers) if (isMcpServerName(name)) known.add(name)
    try {
      for (const name of collectOverrides(deps.overrides).keys()) known.add(name)
    } catch {
      // Keep every stored record when the override store cannot be read.
      return
    }
    for (const name of deps.globals.names()) {
      if (known.has(name)) continue
      await deps.globals.remove(name)
    }
  }

  const workspaceOverride = (workspaceRoot: string, name: string): OverrideValue =>
    deps.overrides.get(workspaceRoot, mcpOverrideKey(name)) ?? 'default'

  const isVisible = (workspaceRoot: string, name: string): boolean => {
    const global = globalEnabled(name)
    if (deps.paused(workspaceRoot)) return global
    const override = workspaceOverride(workspaceRoot, name)
    if (override === 'enabled') return true
    if (override === 'disabled') return false
    return global
  }

  /** Compute the visibility state of one server from already grouped overrides. */
  const stateOf = (name: string, entries: readonly OverrideEntry[], knownRoots: readonly string[]): McpServerVisibilityState => {
    const global = globalEnabled(name)
    const overrideByKey = new Map<string, OverrideEntry>()
    const candidateRoots: string[] = [...knownRoots]
    const enabledRoots: string[] = []
    for (const entry of entries) {
      const key = canonicalWorkspaceRootSync(entry.root)
      if (key === '') continue
      overrideByKey.set(key, entry)
      candidateRoots.push(entry.root)
      if (entry.value === 'enabled' && !deps.paused(entry.root)) {
        const duplicate = enabledRoots.some((root) => canonicalWorkspaceRootSync(root) === key)
        if (!duplicate) enabledRoots.push(entry.root)
      }
    }

    const visibleWorkspaces: string[] = []
    for (const root of uniqueRoots(candidateRoots)) {
      const key = canonicalWorkspaceRootSync(root)
      let visible: boolean
      if (deps.paused(root)) {
        visible = global
      } else {
        const override = overrideByKey.get(key)?.value
        visible = override === 'enabled' ? true : override === 'disabled' ? false : global
      }
      if (visible) visibleWorkspaces.push(root)
    }

    return {
      name,
      globalEnabled: global,
      mountDesired: global || enabledRoots.length > 0,
      enabledWorkspaces: enabledRoots,
      visibleWorkspaces,
    }
  }

  const states = (names?: readonly string[]): Record<string, McpServerVisibilityState> => {
    const grouped = collectOverrides(deps.overrides)
    let selected: readonly string[]
    if (names !== undefined) {
      selected = names
    } else {
      const all = new Set<string>()
      for (const name of managerNames() ?? []) if (isMcpServerName(name)) all.add(name)
      for (const name of grouped.keys()) all.add(name)
      for (const name of deps.globals.names()) if (isMcpServerName(name)) all.add(name)
      selected = [...all]
    }
    let knownRoots: readonly string[]
    try {
      knownRoots = uniqueRoots(deps.knownWorkspaces())
    } catch {
      knownRoots = []
    }
    const out: Record<string, McpServerVisibilityState> = {}
    for (const name of selected) {
      if (!isMcpServerName(name)) continue
      out[name] = stateOf(name, grouped.get(name) ?? [], knownRoots)
    }
    return out
  }

  const enabledWorkspacesFor = (name: string): readonly string[] => {
    const entries = collectOverrides(deps.overrides).get(name) ?? []
    const roots = entries
      .filter((entry) => entry.value === 'enabled' && !deps.paused(entry.root))
      .map((entry) => entry.root)
    return uniqueRoots(roots)
  }

  const visibleWorkspacesFor = (name: string): readonly string[] => {
    let knownRoots: readonly string[]
    try {
      knownRoots = uniqueRoots(deps.knownWorkspaces())
    } catch {
      knownRoots = []
    }
    return stateOf(name, collectOverrides(deps.overrides).get(name) ?? [], knownRoots).visibleWorkspaces
  }

  return {
    serverNames,
    cleanupGlobals,
    ensureGlobal,
    async ensureKnownServers(): Promise<void> {
      await cleanupGlobals()
      for (const name of serverNames()) await ensureGlobal(name)
    },
    setGlobal: (name, enabled) => deps.globals.set(name, enabled),
    removeGlobal: (name) => deps.globals.remove(name),
    globalEnabled,
    mountDesired: (name) => globalEnabled(name) || enabledWorkspacesFor(name).length > 0,
    enabledWorkspaces: enabledWorkspacesFor,
    visibleWorkspaces: visibleWorkspacesFor,
    workspaceOverride,
    isVisible,
    states,
  }
}
