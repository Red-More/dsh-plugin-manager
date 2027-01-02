/**
 * Mounting the plugin's own MCP definitions.
 *
 * The runtime uses DSH's low-level `mcpClientHost` (the same client bridge the
 * harness uses), never the official `mcpManager` or `connectors` services. It
 * mounts exactly the union of servers that the plugin's own config files enable:
 * the global file's whole repository, plus any server listed in a known
 * workspace's `.agent/mcp.json`. It never writes an official profile row.
 *
 * @module dsh-plugin-manager/host/mcp/runtime
 */

import { MCP_PROBE_LIMITS, mcpToolPrefix } from '../../shared/mcp-constants.js'
import type {
  McpDefinition,
  McpMountSpec,
  McpProbePayload,
  McpRuntimeInfo,
  McpRuntimeState,
} from '../../shared/mcp-types.js'
import { entryFromDefinition } from './definition.js'

/** One mounted server instance, as the client host hands it back. */
export interface McpServerInstanceLike {
  readonly ready: Promise<unknown>
  dispose(): Promise<unknown>
}

/** The slice of `ctx.mcpClientHost` this module consumes. */
export interface McpClientHostFace {
  validate(input: unknown, path: readonly string[]): unknown
  mount(config: unknown): McpServerInstanceLike
  probe(config: unknown, options?: Record<string, unknown>): Promise<unknown>
}

/** The slice of `ctx.tools` this module consumes. */
export interface McpToolsFace {
  getAll(scope?: unknown): readonly { readonly name: string; readonly mcpServer?: unknown; readonly mcpServerName?: unknown }[]
}

/** What the runtime needs from the plugin entry. */
export interface McpRuntimeDeps {
  readonly clientHost: McpClientHostFace | undefined
  readonly tools?: McpToolsFace | undefined
  /** Every server that should currently exist somewhere. */
  readonly definitions: () => readonly McpMountSpec[]
  readonly warn: (message: unknown) => void
  /** Called when a mounted server's state or tools changed. */
  readonly onStateChange?: (() => void) | undefined
}

/** What the panel and routes ask the runtime. */
export interface McpRuntime {
  available(): boolean
  info(name: string): McpRuntimeInfo
  /** Mount/unmount so the live instances match {@link McpRuntimeDeps.definitions}. */
  reconcile(): Promise<void>
  /** Reconnect one enabled server (after an edit or explicit reconnect). */
  restart(name: string): Promise<void>
  /** Test one definition without mounting it. */
  probe(name: string, definition: McpDefinition): Promise<McpProbePayload>
  dispose(): void
}

/** Readable message from an unknown thrown value. */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** The harness config for one definition. */
export function configOf(name: string, definition: McpDefinition): Record<string, unknown> {
  return {
    serverName: name,
    toolLoading: definition.toolLoading ?? 'eager',
    failOnStartupError: false,
    // Secrets are written as `${credential:REF}`; the client resolves them only
    // when this switch is on. The official manager turns it on for the same reason.
    expandTemplates: true,
    ...entryFromDefinition(name, definition),
  }
}

/** Collapse a harness connection status into the panel state. */
export function runtimeStateOf(status: unknown): McpRuntimeState {
  if (typeof status !== 'object' || status === null) return 'unknown'
  switch ((status as { state?: unknown }).state) {
    case 'connected': return 'connected'
    case 'connecting': return 'connecting'
    case 'reconnecting': return 'reconnecting'
    case 'failed': return 'failed'
    case 'waiting-credentials':
    case 'waiting-authorization': return 'waiting'
    case 'closed':
    case 'disabled': return 'disabled'
    default: return 'unknown'
  }
}

/** The runtime summary of one server. */
export function runtimeInfoOf(status: unknown, tools: readonly string[]): McpRuntimeInfo {
  const state = runtimeStateOf(status)
  const count = typeof (status as { toolCount?: unknown } | null)?.toolCount === 'number'
    ? (status as { toolCount: number }).toolCount
    : tools.length
  const lastError = typeof (status as { lastError?: unknown } | null)?.lastError === 'string'
    ? (status as { lastError: string }).lastError
    : null
  return { state, toolCount: count, lastError, tools: [...tools] }
}

/** An empty runtime summary. */
export function emptyRuntime(state: McpRuntimeState = 'disabled'): McpRuntimeInfo {
  return { state, toolCount: 0, lastError: null, tools: [] }
}

/** Read the status a readiness handle exposes. */
function readStatus(handle: unknown): unknown {
  if (typeof handle !== 'object' || handle === null) return { state: 'unknown' }
  const current = (handle as { current?: unknown }).current
  if (typeof current !== 'function') return { state: 'unknown' }
  try {
    return (current as () => unknown).call(handle)
  } catch {
    return { state: 'unknown' }
  }
}

/**
 * Create the runtime.
 *
 * @param deps - client host, tool registry, definition source and hooks.
 * @returns the runtime surface.
 */
export function createMcpRuntime(deps: McpRuntimeDeps): McpRuntime {
  /** Mounted instances, keyed by server name. */
  const mounted = new Map<string, McpServerInstanceLike>()
  /** The last status each mounted server reported. */
  const statuses = new Map<string, unknown>()
  /** Servers that were asked to mount and could not. */
  const failures = new Map<string, string>()
  /** The tool names each mounted server currently offers. */
  const toolNames = new Map<string, string[]>()
  /** Serializes reconcile passes so a burst of edits cannot interleave. */
  let queue: Promise<void> = Promise.resolve()
  let disposed = false

  const available = (): boolean => deps.clientHost !== undefined

  /** The tool names currently registered for one server. */
  const namesOf = (name: string): string[] => {
    const collected = new Set<string>(toolNames.get(name) ?? [])
    try {
      const prefix = mcpToolPrefix(name)
      for (const entry of deps.tools?.getAll() ?? []) {
        if (entry.name.startsWith(prefix)) collected.add(entry.name)
      }
    } catch {
      // A composition without a readable registry still knows what it mounted.
    }
    return [...collected]
  }

  const info = (name: string): McpRuntimeInfo => {
    const failure = failures.get(name)
    if (failure !== undefined) {
      return { state: 'failed', toolCount: 0, lastError: failure, tools: [] }
    }
    if (!mounted.has(name)) return emptyRuntime('disabled')
    return runtimeInfoOf(statuses.get(name), namesOf(name))
  }

  /** Record the public tool names one instance registered. */
  const rememberTools = (name: string): void => {
    const prefix = mcpToolPrefix(name)
    const collected: string[] = []
    try {
      for (const entry of deps.tools?.getAll() ?? []) {
        if (entry.name.startsWith(prefix)) collected.push(entry.name)
      }
    } catch {
      // Left empty; the next pass fills it once the registry is readable.
    }
    toolNames.set(name, collected)
  }

  /** Unmount one server. */
  const unmount = async (name: string): Promise<void> => {
    failures.delete(name)
    const instance = mounted.get(name)
    if (instance === undefined) return
    mounted.delete(name)
    statuses.delete(name)
    toolNames.delete(name)
    try {
      await instance.dispose()
    } catch (error) {
      deps.warn(`mcp: cannot dispose '${name}': ${messageOf(error)}`)
    }
  }

  /** Mount one server. */
  const mountOne = async (spec: McpMountSpec): Promise<void> => {
    const clientHost = deps.clientHost
    if (clientHost === undefined) return
    try {
      const config = clientHost.validate(configOf(spec.name, spec.definition), ['mcp', spec.name])
      const instance = clientHost.mount(config)
      mounted.set(spec.name, instance)
      failures.delete(spec.name)
      try {
        const handle = await instance.ready
        statuses.set(spec.name, readStatus(handle))
        rememberTools(spec.name)
        if (typeof handle === 'object' && handle !== null) {
          const onChange = (handle as { onChange?: unknown }).onChange
          if (typeof onChange === 'function') {
            ;(onChange as (callback: () => void) => unknown).call(handle, () => {
              statuses.set(spec.name, readStatus(handle))
              rememberTools(spec.name)
              deps.onStateChange?.()
            })
          }
        }
      } catch (error) {
        statuses.set(spec.name, { state: 'failed', reason: 'load', lastError: messageOf(error) })
      }
    } catch (error) {
      failures.set(spec.name, messageOf(error))
      deps.warn(`mcp: cannot mount '${spec.name}': ${messageOf(error)}`)
    }
  }

  /** One reconcile pass. */
  const reconcileOnce = async (): Promise<void> => {
    if (disposed) return
    const wanted = deps.definitions()
    const wantedNames = new Set(wanted.map((spec) => spec.name))
    for (const name of [...mounted.keys()]) {
      if (wantedNames.has(name)) continue
      await unmount(name)
    }
    for (const spec of wanted) {
      if (mounted.has(spec.name)) continue
      await mountOne(spec)
    }
    deps.onStateChange?.()
  }

  /** Run one async task inside the serialized reconcile chain. */
  const runQueued = async (task: () => Promise<void>): Promise<void> => {
    const next = queue.then(task, task)
    queue = next.then(
      () => undefined,
      () => undefined,
    )
    await next
  }

  /** One restart, invoked inside the queue. */
  const restartNow = async (name: string): Promise<void> => {
    if (disposed) return
    await unmount(name)
    const spec = deps.definitions().find((entry) => entry.name === name)
    if (spec !== undefined) await mountOne(spec)
    deps.onStateChange?.()
  }

  return {
    available,

    info,

    async reconcile(): Promise<void> {
      await runQueued(reconcileOnce)
    },

    async restart(name: string): Promise<void> {
      await runQueued(() => restartNow(name))
    },

    async probe(name, definition) {
      const clientHost = deps.clientHost
      if (clientHost === undefined) {
        return {
          ok: false,
          stage: 'validate',
          message: 'this composition cannot mount MCP servers',
          durationMs: 0,
          toolNames: [],
          truncated: false,
          serverInfo: null,
        }
      }
      const startedAt = Date.now()
      let config: unknown
      try {
        config = clientHost.validate(configOf(name, definition), ['mcp', name])
      } catch (error) {
        return {
          ok: false,
          stage: 'validate',
          message: messageOf(error),
          durationMs: Date.now() - startedAt,
          toolNames: [],
          truncated: false,
          serverInfo: null,
        }
      }
      try {
        const result = (await clientHost.probe(config, {
          timeoutMs: MCP_PROBE_LIMITS.timeoutMs,
          maxPages: MCP_PROBE_LIMITS.maxPages,
          maxToolNames: MCP_PROBE_LIMITS.maxToolNames,
        })) as Record<string, unknown>
        const ok = result['ok'] === true
        const serverInfoRaw = result['serverInfo']
        return {
          ok,
          stage: ok ? null : ((result['stage'] as 'connect' | 'list' | undefined) ?? 'connect'),
          message: typeof result['message'] === 'string' ? result['message'] : ok ? '' : 'probe failed',
          durationMs: typeof result['durationMs'] === 'number' ? result['durationMs'] : Date.now() - startedAt,
          toolNames: Array.isArray(result['toolNames']) ? (result['toolNames'] as string[]) : [],
          truncated: result['truncated'] === true,
          serverInfo:
            typeof serverInfoRaw === 'object' && serverInfoRaw !== null
              ? {
                  name: String((serverInfoRaw as Record<string, unknown>)['name'] ?? ''),
                  version: String((serverInfoRaw as Record<string, unknown>)['version'] ?? ''),
                }
              : null,
        }
      } catch (error) {
        return {
          ok: false,
          stage: 'connect',
          message: messageOf(error),
          durationMs: Date.now() - startedAt,
          toolNames: [],
          truncated: false,
          serverInfo: null,
        }
      }
    },

    dispose(): void {
      if (disposed) return
      disposed = true
      for (const instance of mounted.values()) {
        try {
          void instance.dispose()
        } catch {
          // Best effort on shutdown.
        }
      }
      mounted.clear()
      statuses.clear()
      failures.clear()
      toolNames.clear()
    },
  }
}
