/**
 * Making the MCP workspace layer real for the model.
 *
 * The official MCP manager owns server instances and registers their tools on
 * the global tool registry; it has no workspace dimension. The plugin adds the
 * workspace layer in two places:
 *
 * - **visibility** — each Agent gets a `tools.restrict({ deny })` mask on its
 *   own context (`agent.ctx`). Denied tools disappear from that Agent's
 *   model-visible tool list and from PTC program bindings. `deny` accepts names
 *   that have not been registered yet, and the mask is rebuilt whenever the
 *   tool registry or the Agent's workspace changes.
 * - **execution** — one global `tools.guard` rejects calls to a disabled
 *   server's tools (and to the shared MCP resource tools naming it). A guard is
 *   monotonic and runs after the regular pre-execute policy, so no later
 *   listener can turn the denial back into permission. It also covers tools a
 *   lazy (`on-demand`) server loaded into the Agent's own scope, which a
 *   restriction cannot hide once loaded.
 *
 * A workspace whose retired configuration is waiting for a restore answer has
 * its overrides paused: both layers behave as if no override existed, matching
 * the skill and rule modules.
 *
 * @module dsh-plugin-manager/host/mcp/enforcement
 */

import {
  mcpResourceServerArg,
  mcpServerOfTool,
  MCP_RESOURCE_TOOLS,
} from '../../shared/mcp-constants.js'
import { canonicalWorkspaceRootSync, type OverrideStore } from '../store/override-store.js'
import type { McpVisibility } from './visibility.js'

/** The narrow slice of the tools service this module calls. */
export interface McpToolsService {
  guard(guard: McpToolGuard): () => void
  getAll(scope?: unknown): readonly {
    readonly name: string
    /** Optional future registry metadata naming the MCP server that owns the tool. */
    readonly mcpServer?: unknown
    readonly mcpServerName?: unknown
  }[]
}

/** One `tools.restrict` filter. */
export interface McpToolRestriction {
  readonly allow?: readonly string[]
  readonly deny?: readonly string[]
}

/** The agent-scoped tools face (`agent.ctx.tools`). */
export interface McpAgentTools {
  restrict(filter: McpToolRestriction): () => void
}

/** One live Agent, narrowed to what this module reads. */
export interface McpAgent {
  readonly id?: unknown
  readonly session?: {
    readonly id?: unknown
    readonly header?: { readonly cwd?: string } | undefined
  } | undefined
  readonly ctx?: { readonly tools?: McpAgentTools | undefined } | undefined
}

/** The agents service (`ctx.agents`). */
export interface McpAgentsService {
  list(): readonly McpAgent[]
  get(id: unknown): McpAgent | undefined
}

/** The workspace registry (`ctx.workspaceRegistry`), membership lookup included. */
export interface McpWorkspaceRegistryLike {
  resolveBySession?(sessionId: unknown): { readonly defaultEnvironmentId?: string | undefined } | undefined
  list?(): readonly { readonly defaultEnvironmentId?: string | undefined }[]
  readonly environments?: { mainDirectory(id: string): string } | undefined
}

/** The working-directory service (`ctx.workingDirectory`). */
export interface McpWorkingDirectoryLike {
  get(session: unknown): string
}

/** A tool call as the guard sees it. */
export interface McpToolExecution {
  readonly name: string
  readonly agent?: McpAgent | undefined
  readonly arguments?: unknown
}

/** A structured denial. */
export interface McpGuardDenial {
  readonly reason: string
  readonly info?: { readonly name: string; readonly code: string; readonly reason?: string }
}

/** The monotonic guard signature. */
export type McpToolGuard = (execution: Readonly<McpToolExecution>) => string | McpGuardDenial | undefined

/** What the enforcement needs from the plugin entry. */
export interface McpEnforcementDeps {
  readonly store: OverrideStore
  /** The shared visibility model: logical global switch, overrides and pause. */
  readonly visibility: Pick<McpVisibility, 'isVisible' | 'serverNames'>
  readonly tools: McpToolsService
  readonly workingDirectory: McpWorkingDirectoryLike
  readonly agents?: McpAgentsService | undefined
  readonly workspaceRegistry?: McpWorkspaceRegistryLike | undefined
  /** Subscribe to a host event. */
  readonly on: (event: string, listener: (...args: unknown[]) => void) => () => void
  readonly warn: (message: unknown) => void
}

/** The handle the plugin owns. */
export interface McpEnforcementHandle {
  readonly dispose: () => void
  /** Recompute every Agent's mask after a tool, server or override change. */
  readonly syncAll: () => void
  /** Call blocking works but tools cannot be enumerated for visibility masks. */
  readonly visibilityDegraded: () => boolean
}

/** The code a denied call carries in its structured error info. */
export const MCP_DENIED_CODE = 'MCP_WORKSPACE_DISABLED'

/** Readable message from an unknown thrown value. */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Register the per-Agent visibility masks and the execution guard.
 *
 * @param deps - store, services, pause reader and event seam.
 * @returns the disposer and a resync entry point.
 */
export function createMcpEnforcement(deps: McpEnforcementDeps): McpEnforcementHandle {
  let disposed = false
  /** Depth of our own mask mutations, so their `tools/change` echo is ignored. */
  let applying = 0
  /** Last successful MCP tool name list; keeps a transient lookup failure from lifting masks. */
  let lastToolNames: readonly string[] = []
  /** Server names used to attribute a `mcp__...` name to its longest owner. */
  let lastServerNames: readonly string[] = []
  /** Registry-provided MCP owner metadata, when the runtime exposes it. */
  let lastOwnerByTool = new Map<string, string>()
  let degradedVisibility = false
  const masks = new Map<McpAgent, { readonly key: string; readonly lift: (() => void) | undefined }>()

  /** Every registered tool name, cached across transient registry failures. */
  const currentToolNames = (): readonly string[] => {
    try {
      const all = deps.tools.getAll()
      if (Array.isArray(all)) {
        const names: string[] = []
        const owners = new Map<string, string>()
        for (const tool of all) {
          const name = typeof tool?.name === 'string' ? tool.name : ''
          if (name === '') continue
          if (!name.startsWith('mcp__') && !MCP_RESOURCE_TOOLS.has(name)) continue
          names.push(name)
          const owner = tool.mcpServer
          const fallbackOwner = tool.mcpServerName
          if (typeof owner === 'string' && owner !== '') owners.set(name, owner)
          else if (typeof fallbackOwner === 'string' && fallbackOwner !== '') owners.set(name, fallbackOwner)
        }
        lastToolNames = names
        lastOwnerByTool = owners
        // A PTC-only root exposes just `run_code`; no MCP tool names can be
        // enumerated, so call blocking works but visibility masks stay empty.
        degradedVisibility = all.length === 1 && all[0]?.name === 'run_code' && deps.visibility.serverNames().length > 0
      }
    } catch {
      // Keep the previous observation: a transient unavailable root must not
      // lift the masks and reveal disabled tools for one step.
    }
    return lastToolNames
  }

  /** All server names that can own an `mcp__...` tool right now. */
  const refreshServerNames = (): readonly string[] => {
    try {
      lastServerNames = [...deps.visibility.serverNames()]
    } catch {
      // Keep the previous roster when the visibility helper is temporarily unavailable.
    }
    return lastServerNames
  }

  /**
   * The nearest tracked workspace root containing a directory.
   *
   * A subagent session is not attached to a workspace and may start in a
   * subdirectory of its parent's workspace; matching the longest ancestor root
   * keeps the parent workspace's overrides in force there too.
   */
  const nearestWorkspaceRoot = (directory: string): string | null => {
    const wanted = canonicalWorkspaceRootSync(directory)
    if (wanted === '') return null
    const matches: Array<{ readonly root: string; readonly length: number }> = []
    const consider = (root: unknown): void => {
      if (typeof root !== 'string' || root === '') return
      const key = canonicalWorkspaceRootSync(root)
      if (key === '') return
      if (wanted !== key && !wanted.startsWith(`${key}/`)) return
      matches.push({ root, length: key.length })
    }
    try {
      for (const record of deps.store.all()) consider(record.workspaceRoot)
      for (const root of deps.store.roots()) consider(root.root)
    } catch {
      // A missing override store leaves the exact directory answer below.
    }
    try {
      for (const workspace of deps.workspaceRegistry?.list?.() ?? []) {
        const environmentId = workspace.defaultEnvironmentId
        if (typeof environmentId !== 'string' || environmentId === '') continue
        try {
          consider(deps.workspaceRegistry?.environments?.mainDirectory(environmentId))
        } catch {
          // An environment that cannot be read names no directory to match.
        }
      }
    } catch {
      // The registry is optional; stored roots already cover saved overrides.
    }
    let best: { readonly root: string; readonly length: number } | undefined
    for (const match of matches) {
      if (best === undefined || match.length > best.length) best = match
    }
    return best?.root ?? null
  }

  /**
   * The workspace an Agent's Session belongs to.
   *
   * Workspace membership is the GUI's own record, so it survives a Session
   * moving into a subdirectory or a worktree of the workspace. A Session that
   * is not attached to a workspace yet (a fresh Session during creation, or a
   * subagent) falls back to its working directory, then its starting cwd, and
   * then to the nearest tracked ancestor workspace root.
   */
  const workspaceOf = (agent: McpAgent): string | null => {
    const session = agent.session
    if (session === undefined) return null
    const registry = deps.workspaceRegistry
    const sessionId = session.id ?? agent.id
    if (typeof registry?.resolveBySession === 'function' && sessionId !== undefined) {
      try {
        const workspace = registry.resolveBySession(sessionId)
        const environmentId = workspace?.defaultEnvironmentId
        if (typeof environmentId === 'string' && environmentId !== '') {
          try {
            const root = registry.environments?.mainDirectory(environmentId)
            if (typeof root === 'string' && root !== '') return root
          } catch {
            // Fall through to the directory readers.
          }
        }
      } catch {
        // Membership is best effort; the directory still identifies the session.
      }
    }
    try {
      const cwd = deps.workingDirectory.get(session)
      if (typeof cwd === 'string' && cwd !== '') return nearestWorkspaceRoot(cwd) ?? cwd
    } catch {
      // A composition without the service falls back to the session header.
    }
    const header = session.header?.cwd
    if (typeof header !== 'string' || header === '') return null
    return nearestWorkspaceRoot(header) ?? header
  }

  /** Build the denial for one server tool or resource call. */
  const denial = (toolName: string, server: string): McpGuardDenial => {
    const reason = `MCP server "${server}" is not visible in this workspace (dsh-plugin-manager).`
    return {
      reason,
      info: { name: toolName, code: MCP_DENIED_CODE, reason },
    }
  }

  /** Names to hide from one Agent, given the current tool and server lists. */
  const denyFor = (agent: McpAgent, toolNames: readonly string[]): string[] => {
    const workspaceRoot = workspaceOf(agent)
    if (workspaceRoot === null) return []
    const deny = new Set<string>()
    let anyVisibleServer = false
    for (const server of lastServerNames) {
      if (deps.visibility.isVisible(workspaceRoot, server)) {
        anyVisibleServer = true
        break
      }
    }
    for (const toolName of toolNames) {
      if (MCP_RESOURCE_TOOLS.has(toolName)) {
        // Shared resource tools take the server name as an argument; when no
        // known MCP server is visible here, hide them as well instead of
        // offering tools that can only fail.
        if (lastServerNames.length > 0 && !anyVisibleServer) deny.add(toolName)
        continue
      }
      const owner = lastOwnerByTool.get(toolName) ?? mcpServerOfTool(toolName, lastServerNames)
      if (owner !== null && !deps.visibility.isVisible(workspaceRoot, owner)) deny.add(toolName)
    }
    return [...deny].sort()
  }

  /** Replace one Agent's mask when its deny set actually changed. */
  const applyAgent = (agent: McpAgent, toolNames: readonly string[]): void => {
    const deny = denyFor(agent, toolNames)
    const key = deny.join('\u0000')
    const previous = masks.get(agent)
    if (previous !== undefined && previous.key === key) return

    applying += 1
    try {
      if (previous?.lift !== undefined) {
        try {
          previous.lift()
        } catch (error) {
          deps.warn(`skill-manager: lifting an MCP workspace mask failed: ${messageOf(error)}`)
        }
      }
      let lift: (() => void) | undefined
      if (deny.length > 0) {
        const holder = agent.ctx?.tools
        if (holder !== undefined && typeof holder.restrict === 'function') {
          try {
            lift = holder.restrict({ deny })
          } catch (error) {
            deps.warn(`skill-manager: restricting MCP tools for one agent failed: ${messageOf(error)}`)
          }
        }
      }
      if (deny.length === 0 && lift === undefined) masks.delete(agent)
      else masks.set(agent, { key, lift })
    } finally {
      applying -= 1
    }
  }

  /** Every Agent we have a mask for, plus every live Agent the registry knows. */
  const allAgents = (): McpAgent[] => {
    const found = new Set<McpAgent>(masks.keys())
    try {
      for (const agent of deps.agents?.list() ?? []) found.add(agent)
    } catch {
      // The event-maintained set still covers Agents created since activation.
    }
    return [...found]
  }

  const syncAll = (): void => {
    if (disposed) return
    refreshServerNames()
    const toolNames = currentToolNames()
    for (const agent of allAgents()) applyAgent(agent, toolNames)
  }

  const syncAgent = (agent: McpAgent): void => {
    if (disposed) return
    refreshServerNames()
    applyAgent(agent, currentToolNames())
  }

  const removeAgent = (agent: McpAgent): void => {
    const mask = masks.get(agent)
    masks.delete(agent)
    if (mask?.lift === undefined) return
    applying += 1
    try {
      mask.lift()
    } catch (error) {
      deps.warn(`skill-manager: lifting an MCP workspace mask failed: ${messageOf(error)}`)
    } finally {
      applying -= 1
    }
  }

  const guard: McpToolGuard = (exec) => {
    if (disposed) return undefined
    try {
      const agent = exec.agent
      if (agent === undefined) return undefined
      const workspaceRoot = workspaceOf(agent)
      if (workspaceRoot === null) return undefined
      if (MCP_RESOURCE_TOOLS.has(exec.name)) {
        const server = mcpResourceServerArg(exec.arguments)
        if (server !== null && !deps.visibility.isVisible(workspaceRoot, server)) return denial(exec.name, server)
        return undefined
      }
      const owner = lastOwnerByTool.get(exec.name) ?? mcpServerOfTool(exec.name, lastServerNames)
      if (owner !== null && !deps.visibility.isVisible(workspaceRoot, owner)) return denial(exec.name, owner)
      return undefined
    } catch (error) {
      // A guard must never fail a tool call for an unrelated server.
      deps.warn(`skill-manager: MCP workspace guard failed: ${messageOf(error)}`)
      return undefined
    }
  }

  const listeners: Array<() => void> = []
  const listen = (event: string, listener: (...args: unknown[]) => void): void => {
    try {
      const off = deps.on(event, listener)
      if (typeof off === 'function') listeners.push(off)
    } catch (error) {
      deps.warn(`skill-manager: cannot subscribe to '${event}' for MCP workspace enforcement: ${messageOf(error)}`)
    }
  }

  let disposeGuard: (() => void) | undefined
  try {
    disposeGuard = deps.tools.guard(guard)
  } catch (error) {
    throw new Error(`MCP workspace guard registration failed: ${messageOf(error)}`)
  }

  listen('agent/created', (payload) => {
    try {
      const agent = (payload as { readonly agent?: McpAgent } | undefined)?.agent
      if (agent !== undefined) syncAgent(agent)
    } catch (error) {
      deps.warn(`skill-manager: MCP workspace sync on agent creation failed: ${messageOf(error)}`)
    }
  })
  listen('agent/disposed', (payload) => {
    const agent = (payload as { readonly agent?: McpAgent } | undefined)?.agent
    if (agent !== undefined) removeAgent(agent)
  })
  listen('tools/change', () => {
    if (disposed || applying > 0) return
    try {
      syncAll()
    } catch (error) {
      deps.warn(`skill-manager: MCP workspace sync on tools/change failed: ${messageOf(error)}`)
    }
  })
  listen('mcp-manager/status', () => {
    if (disposed || applying > 0) return
    try {
      const before = lastServerNames.join('\u0000')
      refreshServerNames()
      if (lastServerNames.join('\u0000') === before) return
      syncAll()
    } catch (error) {
      deps.warn(`skill-manager: MCP workspace sync on mcp-manager/status failed: ${messageOf(error)}`)
    }
  })
  listen('domain/changed', (payload) => {
    if (disposed) return
    const domain = (payload as { readonly domain?: unknown } | undefined)?.domain
    if (domain !== 'workspace') return
    try {
      syncAll()
    } catch (error) {
      deps.warn(`skill-manager: MCP workspace sync on workspace change failed: ${messageOf(error)}`)
    }
  })
  listen('session/event', (session, event) => {
    if (disposed) return
    const type = (event as { readonly type?: unknown } | undefined)?.type
    if (type !== 'workspace-root/change') return
    try {
      const sessionId = (session as { readonly id?: unknown } | undefined)?.id
      const agent = sessionId === undefined ? undefined : deps.agents?.get(sessionId)
      if (agent !== undefined) syncAgent(agent)
      else syncAll()
    } catch (error) {
      deps.warn(`skill-manager: MCP workspace sync on directory change failed: ${messageOf(error)}`)
    }
  })

  // Existing Agents outlive the plugin across reloads, so adopt them now.
  syncAll()

  return {
    syncAll,
    visibilityDegraded: () => degradedVisibility,
    dispose: (): void => {
      if (disposed) return
      disposed = true
      for (const off of listeners.splice(0)) {
        try {
          off()
        } catch {
          // A listener already removed with its scope is fine.
        }
      }
      if (disposeGuard !== undefined) {
        try {
          disposeGuard()
        } catch {
          // Disposal of a failed registration is a no-op.
        }
        disposeGuard = undefined
      }
      for (const agent of [...masks.keys()]) removeAgent(agent)
      masks.clear()
    },
  }
}
