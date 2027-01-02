/**
 * The plugin's self-owned MCP manager: repository + config files + runtime.
 *
 * It connects three independent pieces without touching any official MCP
 * configuration:
 *
 * - {@link McpRepository} stores the definitions;
 * - {@link McpConfigFiles} stores enablement as files (`mcp.json` globally,
 *   `.agent/mcp.json` per workspace);
 * - {@link McpRuntime} mounts the union of what those files enable.
 *
 * Global enable injects the whole repository into the global file; global
 * disable deletes it. Workspace enable adds the corresponding entry to that
 * workspace's `.agent/mcp.json`; disabling removes the entry (and deletes the
 * file once empty). A server is visible in a workspace when either layer lists
 * it — there is no hidden-server list.
 *
 * @module dsh-plugin-manager/host/mcp/manager
 */

import { existsSync, readFileSync, statSync } from 'node:fs'
import { MCP_FILE_MAX, isMcpName } from '../../shared/mcp-constants.js'
import type {
  McpConfigEntry,
  McpConfigPayload,
  McpConfigSnapshot,
  McpDefinition,
  McpGroup,
  McpListPayload,
  McpPathsPayload,
  McpRow,
  McpRuntimeInfo,
  McpServerRecord,
  McpStats,
  McpWorkspaceChangeResult,
} from '../../shared/mcp-types.js'
import { canonicalWorkspaceRootSync } from '../store/override-store.js'
import {
  McpConfigFiles,
  globalConfigPath,
  repositoryPath,
  workspaceConfigPath,
  type McpWorkspaceRemoval,
  type McpWorkspaceWrite,
} from './config-files.js'
import { emptyConfigSnapshot, parseConfigText } from './definition.js'
import { McpRepository } from './repository.js'
import { emptyRuntime, type McpRuntime } from './runtime.js'

/** Readable message from an unknown thrown value. */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** Deduplicate roots by their canonical spelling, preserving the first spelling. */
function uniqueRoots(roots: readonly string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const root of roots) {
    if (typeof root !== 'string' || root === '') continue
    try {
      const key = canonicalWorkspaceRootSync(root)
      if (key === '' || seen.has(key)) continue
      seen.add(key)
      out.push(root)
    } catch {
      // An unreadable root names no config file.
    }
  }
  return out
}

/** What the manager reads from the host. */
export interface McpManagerDeps {
  readonly stateDir: string
  readonly runtime: McpRuntime
  /** Registered workspace roots (registry + live sessions). */
  readonly workspaceRoots: () => readonly string[]
  /** Whether the MCP module is switched on in the plugin's settings. */
  readonly enabled: () => boolean
  /** Called after a config change so live Agents re-sync their masks. */
  readonly onChanged?: (() => void) | undefined
  readonly warn: (message: unknown) => void
}

/** The outcome of a repository save. */
export type McpManagerSaveResult =
  | { readonly ok: true; readonly name: string }
  | { readonly ok: false; readonly error: string }

/** The manager surface used by routes and the host wiring. */
export interface McpManager {
  readonly repository: McpRepository
  readonly files: McpConfigFiles
  readonly repoFile: string
  readonly globalFile: string
  /** Note a workspace the user is acting on so its config file is tracked. */
  noteWorkspace(root: string): void
  /** Re-read the repository/global/workspace files into the caches. */
  refresh(): Promise<void>
  /** Refresh, then make the runtime and enforcement match the files. */
  reconcile(): Promise<void>
  /** Whether the global config file currently enables everything. */
  globalEnabled(): boolean
  /** Whether a server is enabled in a workspace (union of both layers). */
  isVisible(workspaceRoot: string, name: string): boolean
  /** Every server name that may own a tool. */
  serverNames(): readonly string[]
  /** The global and workspace config snapshots (parsed). */
  snapshots(): { readonly global: McpConfigSnapshot; readonly workspaceCache: ReadonlyMap<string, McpConfigSnapshot> }
  /** List the panel payload for one workspace. */
  list(workspaceRoot: string): Promise<McpListPayload>
  /** Create or update one repository definition (or one workspace-only entry). */
  save(request: {
    readonly original?: string
    readonly name: string
    readonly description: string
    readonly definition: McpDefinition
    readonly scope?: 'global' | 'workspace'
    readonly workspace?: string
  }): Promise<McpManagerSaveResult>
  /** Remove one repository server (and its workspace entries) or one workspace-only entry. */
  remove(name: string, workspace?: string): Promise<{ readonly ok: boolean; readonly removed: boolean; readonly error?: string }>
  /** Global enable (write all repository definitions) / disable (delete the file). */
  setGlobal(enabled: boolean): Promise<{ readonly enabled: boolean; readonly servers: number }>
  /** Workspace enable/disable one server. */
  setWorkspace(workspace: string, name: string, enabled: boolean): Promise<{
    readonly workspace: string
    readonly name: string
    readonly enabled: boolean
    readonly fileExists: boolean
    readonly entries: number
  }>
  /** Delete a workspace's `.agent/mcp.json`. */
  clearWorkspace(workspace: string): Promise<{ readonly workspace: string; readonly deleted: boolean }>
  /** File paths and existence flags for the panel. */
  paths(workspace: string): McpPathsPayload
  /** Raw config view (repository + both files) for diagnostics. */
  config(workspace: string): Promise<McpConfigPayload>
  /** Runtime info of one server. */
  runtimeInfo(name: string): McpRuntimeInfo
  /** Runtime availability. */
  runtimeAvailable(): boolean
  /** Probe one definition without saving it. */
  probe(name: string, definition: McpDefinition): Promise<import('../../shared/mcp-types.js').McpProbePayload>
  /** Restart one enabled server. */
  reconnect(name: string): Promise<void>
  /** Live config entries known to be enabled somewhere. */
  mountedSpecs(): readonly McpConfigEntry[]
}

/**
 * Create the manager.
 *
 * @param deps - state directory, runtime, workspace roots and hooks.
 */
export function createMcpManager(deps: McpManagerDeps): McpManager {
  const repository = new McpRepository({ filePath: repositoryPath(deps.stateDir) })
  const files = new McpConfigFiles({ globalFile: globalConfigPath(deps.stateDir) })
  const repoFile = repositoryPath(deps.stateDir)
  const globalFile = globalConfigPath(deps.stateDir)

  let ready = false
  let globalSnapshot: McpConfigSnapshot = emptyConfigSnapshot()
  const workspaceSnapshots = new Map<string, McpConfigSnapshot>()
  const workspaceSpellings = new Map<string, string>()
  const touchedRoots = new Set<string>()

  const rootKey = (root: string): string => canonicalWorkspaceRootSync(root)

  const registerRoot = (root: string): string | null => {
    try {
      const key = rootKey(root)
      if (key === '') return null
      if (!workspaceSpellings.has(key)) workspaceSpellings.set(key, root)
      return key
    } catch {
      return null
    }
  }

  const knownRoots = (): string[] => {
    const all = [...deps.workspaceRoots(), ...touchedRoots]
    const roots = uniqueRoots(all)
    for (const root of roots) registerRoot(root)
    return roots
  }

  /** Read the global and every known workspace file into the caches. */
  const refreshNow = async (): Promise<void> => {
    await repository.load()
    // The global file is a projection of the whole repository: when it exists,
    // make sure every repository definition is present (and no stale ones remain).
    for (const root of knownRoots()) {
      const key = registerRoot(root)
      if (key === null) continue
      try {
        workspaceSnapshots.set(key, await files.readWorkspace(root))
      } catch (error) {
        deps.warn(`mcp: cannot read workspace config at '${root}': ${messageOf(error)}`)
      }
    }
    const before = await files.readGlobal()
    if (before.exists && before.error === null) {
      try {
        await files.syncGlobal(repository.definitions())
      } catch (error) {
        deps.warn(`mcp: cannot sync global config: ${messageOf(error)}`)
      }
    }
    globalSnapshot = before.exists && before.error === null
      ? await files.readGlobal()
      : before
    ready = true
  }

  const ensureReady = (): void => {
    if (ready) return
    // Synchronous fallback used by the enforcement guard before host startup
    // finished refreshing: read the files directly so no disabled tool leaks.
    try {
      const exists = existsSync(globalFile)
      if (exists) {
        const info = statSync(globalFile)
        if (info.size <= MCP_FILE_MAX) {
          const parsed = parseConfigText(readFileSync(globalFile, 'utf8'))
          globalSnapshot = { exists: true, servers: parsed.servers, warnings: parsed.warnings, error: null }
        } else {
          globalSnapshot = { ...emptyConfigSnapshot(), exists: true, error: 'file is too large' }
        }
      } else {
        globalSnapshot = emptyConfigSnapshot()
      }
    } catch (error) {
      globalSnapshot = { ...emptyConfigSnapshot(), exists: true, error: messageOf(error) }
    }
    for (const root of knownRoots()) {
      const key = registerRoot(root)
      if (key === null) continue
      const servers: Record<string, McpDefinition> = {}
      try {
        const filePath = workspaceConfigPath(root)
        const info = existsSync(filePath) ? statSync(filePath) : undefined
        if (info !== undefined && info.size <= MCP_FILE_MAX) {
          const parsed = parseConfigText(readFileSync(filePath, 'utf8'))
          for (const [name, definition] of Object.entries(parsed.servers)) servers[name] = definition
          workspaceSnapshots.set(key, { exists: true, servers, warnings: parsed.warnings, error: null })
        } else {
          workspaceSnapshots.set(key, info === undefined ? emptyConfigSnapshot() : { ...emptyConfigSnapshot(), exists: true, error: 'file is too large' })
        }
      } catch {
        workspaceSnapshots.set(key, { ...emptyConfigSnapshot(), exists: existsSync(workspaceConfigPath(root)), error: 'invalid config' })
      }
    }
    ready = true
  }

  const globalServers = (): Record<string, McpDefinition> =>
    globalSnapshot.exists && globalSnapshot.error === null ? { ...globalSnapshot.servers } : {}

  const workspaceServers = (root: string): Record<string, McpDefinition> => {
    const key = registerRoot(root)
    if (key === null) return {}
    if (!ready) ensureReady()
    const snapshot = workspaceSnapshots.get(key)
    if (snapshot === undefined || snapshot.error !== null) return {}
    return { ...snapshot.servers }
  }

  const noteWorkspace = (root: string): void => {
    touchedRoots.add(root)
    registerRoot(root)
  }

  const isVisible = (workspaceRoot: string, name: string): boolean => {
    if (!deps.enabled()) return false
    if (!isMcpName(name)) return false
    if (!ready) ensureReady()
    if (Object.prototype.hasOwnProperty.call(globalServers(), name)) return true
    return Object.prototype.hasOwnProperty.call(workspaceServers(workspaceRoot), name)
  }

  const serverNames = (): string[] => {
    if (!deps.enabled()) return []
    const names = new Set<string>()
    for (const name of Object.keys(globalServers())) names.add(name)
    workspaceNames().forEach((name) => names.add(name))
    for (const record of repository.all()) names.add(record.name)
    return [...names]
  }

  const workspaceNames = (): string[] => {
    if (!ready) ensureReady()
    const names: string[] = []
    for (const root of knownRoots()) {
      for (const name of Object.keys(workspaceServers(root))) names.push(name)
    }
    return names
  }

  /** Re-read all files, then bring the runtime in line. */
  const reconcile = async (): Promise<void> => {
    await refreshNow()
    try {
      await deps.runtime.reconcile()
    } catch (error) {
      deps.warn(`mcp: runtime reconcile failed: ${messageOf(error)}`)
    }
    deps.onChanged?.()
  }

  /** Every definition that must be mounted right now: global ∪ workspace files. */
  const mountedSpecs = (): McpConfigEntry[] => {
    if (!deps.enabled()) return []
    if (!ready) ensureReady()
    const wanted = new Map<string, McpDefinition>()
    for (const [name, definition] of Object.entries(globalServers())) wanted.set(name, definition)
    for (const root of knownRoots()) {
      for (const [name, definition] of Object.entries(workspaceServers(root))) {
        if (!wanted.has(name)) wanted.set(name, definition)
      }
    }
    return [...wanted.entries()].map(([name, definition]) => ({ name, definition }))
  }

  /** Sync the global file and every workspace file after a repository change. */
  const syncFilesAfterRepoChange = async (
    change: { readonly kind: 'save'; readonly original?: string; readonly name: string; readonly definition: McpDefinition }
      | { readonly kind: 'remove'; readonly name: string },
  ): Promise<void> => {
    if (globalSnapshot.exists && globalSnapshot.error === null) {
      try {
        await files.syncGlobal(repository.definitions())
      } catch (error) {
        deps.warn(`mcp: cannot sync global config: ${messageOf(error)}`)
      }
    }
    for (const root of knownRoots()) {
      try {
        if (change.kind === 'remove') {
          await files.rewriteWorkspace(root, (servers) => servers.delete(change.name))
        } else if (change.original !== undefined && change.original !== change.name) {
          await files.rewriteWorkspace(root, (servers) => {
            if (!servers.has(change.original!)) return false
            servers.delete(change.original!)
            servers.set(change.name, change.definition)
            return true
          })
        } else {
          await files.rewriteWorkspace(root, (servers) => {
            if (!servers.has(change.name)) return false
            servers.set(change.name, change.definition)
            return true
          })
        }
      } catch (error) {
        deps.warn(`mcp: cannot update workspace config at '${root}': ${messageOf(error)}`)
      }
    }
  }

  const save: McpManager['save'] = async (request) => {
    await repository.load()
    if (request.scope === 'workspace') {
      const workspace = request.workspace ?? ''
      if (workspace === '') return { ok: false, error: 'a workspace-scoped entry needs a workspace' }
      noteWorkspace(workspace)
      try {
        if (request.original !== undefined && request.original !== request.name) {
          await files.rewriteWorkspace(workspace, (servers) => {
            if (!servers.has(request.original!)) return false
            servers.delete(request.original!)
            return true
          })
        }
        await files.enableWorkspace(workspace, request.name, request.definition)
      } catch (error) {
        return { ok: false, error: messageOf(error) }
      }
      await reconcile()
      return { ok: true, name: request.name }
    }
    const result = await repository.save(request)
    if (!result.ok) return { ok: false, error: result.error }
    await syncFilesAfterRepoChange({
      kind: 'save',
      ...(request.original === undefined ? {} : { original: request.original }),
      name: result.record.name,
      definition: result.record.definition,
    })
    await reconcile()
    return { ok: true, name: result.record.name }
  }

  const remove: McpManager['remove'] = async (name, workspace) => {
    await repository.load()
    if (repository.has(name)) {
      const removed = await repository.remove(name)
      if (!removed) return { ok: false, removed: false, error: 'no such MCP server' }
      await syncFilesAfterRepoChange({ kind: 'remove', name })
      await reconcile()
      return { ok: true, removed: true }
    }
    if (workspace !== undefined && workspace !== '') {
      noteWorkspace(workspace)
      try {
        const result = await files.disableWorkspace(workspace, name)
        await reconcile()
        return { ok: true, removed: result.removed }
      } catch (error) {
        return { ok: false, removed: false, error: messageOf(error) }
      }
    }
    return { ok: false, removed: false, error: 'no such MCP server' }
  }

  const setGlobal = async (enabled: boolean): Promise<{ readonly enabled: boolean; readonly servers: number }> => {
    await repository.load()
    if (enabled) {
      const count = await files.enableGlobal(repository.definitions())
      await reconcile()
      return { enabled: true, servers: count }
    }
    await files.disableGlobal()
    await reconcile()
    return { enabled: false, servers: 0 }
  }

  const setWorkspace: McpManager['setWorkspace'] = async (workspace, name, enabled) => {
    if (!isMcpName(name)) throw new Error('name must be a valid MCP server name')
    await repository.load()
    noteWorkspace(workspace)
    if (enabled) {
      let definition = repository.get(name)?.definition
      if (definition === undefined) {
        const snapshot = await files.readWorkspace(workspace)
        if (snapshot.exists && snapshot.error !== null) throw new Error(`cannot read workspace config: ${snapshot.error}`)
        definition = snapshot.servers[name]
      }
      if (definition === undefined) throw new Error(`no such MCP server: ${name}`)
      await files.enableWorkspace(workspace, name, definition)
    } else {
      await files.disableWorkspace(workspace, name)
    }
    await reconcile()
    const snapshot = await files.readWorkspace(workspace)
    return {
      workspace,
      name,
      enabled,
      fileExists: snapshot.exists,
      entries: Object.keys(snapshot.servers).length,
    }
  }

  const clearWorkspace: McpManager['clearWorkspace'] = async (workspace) => {
    noteWorkspace(workspace)
    const deleted = await files.clearWorkspace(workspace)
    await reconcile()
    return { workspace, deleted }
  }

  const paths = (workspace: string): McpPathsPayload => {
    const snapshot = workspaceSnapshots.get(registerRoot(workspace) ?? '')
    return {
      repoFile,
      globalFile,
      globalFileExists: globalSnapshot.exists,
      workspaceFile: workspaceConfigPath(workspace),
      workspaceFileExists: snapshot?.exists === true,
      workspaceEntryCount: snapshot === undefined ? 0 : Object.keys(snapshot.servers).length,
    }
  }

  const list = async (workspaceRoot: string): Promise<McpListPayload> => {
    noteWorkspace(workspaceRoot)
    await reconcile()
    const root = workspaceRoot
    const wsSnapshot = workspaceSnapshots.get(registerRoot(root) ?? '')
    const wsServers = workspaceServers(root)
    const globalOn = globalSnapshot.exists && globalSnapshot.error === null
    const warnings: string[] = []
    if (globalSnapshot.error !== null) warnings.push(`global mcp.json: ${globalSnapshot.error}`)
    for (const warning of globalSnapshot.warnings) warnings.push(`global mcp.json: ${warning}`)
    if (wsSnapshot?.error !== null && wsSnapshot?.error !== undefined) warnings.push(`workspace mcp.json: ${wsSnapshot.error}`)
    for (const warning of wsSnapshot?.warnings ?? []) warnings.push(`workspace mcp.json: ${warning}`)

    const runtimeAvailable = deps.runtime.available()
    const rowOf = (
      name: string,
      definition: McpDefinition,
      description: string,
      source: 'repo' | 'workspace',
    ): McpRow => {
      const workspaceEnabled = Object.prototype.hasOwnProperty.call(wsServers, name)
      const effectiveEnabled = globalOn || workspaceEnabled
      const runtime = deps.runtime.info(name)
      const reason = !runtimeAvailable
        ? 'unsupported'
        : effectiveEnabled && runtime.state === 'failed'
          ? 'failed'
          : null
      return {
        name,
        description,
        definition,
        source,
        scope: source === 'repo' ? 'global' : 'workspace',
        workspaceRoot: source === 'workspace' ? root : null,
        globalEnabled: globalOn,
        workspaceEnabled,
        override: workspaceEnabled ? 'enabled' : 'default',
        effectiveEnabled,
        runtime,
        reason,
      }
    }

    const repoRows: McpRow[] = repository.all().map((record) =>
      rowOf(record.name, record.definition, record.description, 'repo'),
    )
    const repoNames = new Set(repoRows.map((row) => row.name))
    const workspaceRows: McpRow[] = Object.entries(wsServers)
      .filter(([name]) => !repoNames.has(name))
      .map(([name, definition]) => rowOf(name, definition, '', 'workspace'))

    const groups: McpGroup[] = []
    if (repoRows.length > 0) {
      groups.push({
        scope: 'global',
        label: { zh: '自有仓库', en: 'Repository' },
        servers: repoRows,
      })
    }
    if (workspaceRows.length > 0) {
      groups.push({
        scope: 'workspace',
        label: { zh: '仅当前工作区', en: 'This workspace only' },
        servers: workspaceRows,
      })
    }
    let enabled = 0
    const total = repoRows.length + workspaceRows.length
    for (const row of [...repoRows, ...workspaceRows]) if (row.effectiveEnabled) enabled += 1
    const stats: McpStats = { total, enabled, disabled: total - enabled }
    const workspaces: McpListPayload['workspaces'] = []

    return {
      available: runtimeAvailable,
      workspace: root,
      workspaces,
      stats,
      groups,
      warnings,
      globalEnabled: globalOn,
      workspaceEnabled: Object.keys(wsServers).length > 0,
      profile: paths(root),
    }
  }

  const config = async (workspace: string): Promise<McpConfigPayload> => {
    noteWorkspace(workspace)
    await refreshNow()
    const wsSnapshot = workspaceSnapshots.get(registerRoot(workspace) ?? '') ?? emptyConfigSnapshot()
    return {
      workspace,
      repoFile,
      globalFile,
      workspaceFile: workspaceConfigPath(workspace),
      repository: repository.all(),
      global: { ...globalSnapshot, path: globalFile },
      workspaceConfig: { ...wsSnapshot, path: workspaceConfigPath(workspace) },
    }
  }

  return {
    repository,
    files,
    repoFile,
    globalFile,
    noteWorkspace,
    refresh: refreshNow,
    reconcile,
    globalEnabled: () => globalSnapshot.exists && globalSnapshot.error === null,
    isVisible,
    serverNames,
    snapshots: () => ({ global: globalSnapshot, workspaceCache: workspaceSnapshots }),
    list,
    save,
    remove,
    setGlobal,
    setWorkspace,
    clearWorkspace,
    paths,
    config,
    runtimeInfo: (name) => deps.runtime.info(name),
    runtimeAvailable: () => deps.runtime.available(),
    probe: (name, definition) => deps.runtime.probe(name, definition),
    reconnect: (name) => deps.runtime.restart(name),
    mountedSpecs,
  }
}
