/**
 * Making custom MCP definitions real for the model.
 *
 * ## Why this module exists
 *
 * The harness mounts every MCP server into the **global** tool layer: a mounted
 * instance registers through `ctx.tools.register` from a fiber whose scope label
 * is its owner's, and the owner here is a process-wide singleton. That is exactly
 * why official DSH MCP is global-only. A workspace layer therefore cannot be
 * expressed by mounting differently — it has to be expressed by **hiding**.
 *
 * So this module does three things:
 *
 * 1. mounts every definition that is switched on globally, once;
 * 2. for each live agent, denies the tool names of servers that must not be
 *    visible in that agent's workspace, through `agent.ctx.tools.restrict`;
 * 3. guards execution as a second line of defence.
 *
 * Step 2 is what makes the workspace layer real: a denied name is removed from
 * `ctx.tools.getAll(agent)`, so `ToolStep.capture` never declares it and the model
 * does not see it at all — it is not merely refused at call time. The harness also
 * stops rendering that tool's guidance text, which matters for `on-demand`
 * servers whose catalog entry is a prompt section.
 *
 * ## What is verified, and what is a limit
 *
 * Verified against the running installation's sources:
 *
 * - `mcpClientHost.mount` registers into the global layer (`mcp-client/host.ts`,
 *   `status.ts`, `tools/status` registration path);
 * - `tools.restrict({ deny })` removes inherited entries from a scoped view and
 *   accepts names that do not exist yet (`dsh-tools` `restrict`/`admits`);
 * - `agent.ctx` is a real per-agent scope, and `agent/created` fires before the
 *   first prompt is assembled.
 *
 * Limits this module lives with, and states in its own UI copy:
 *
 * - a server mounted only for one workspace still runs as a process: the harness
 *   offers no per-scope mount point. "Workspace-scoped" means *visible only
 *   there*, not *connected only there*. Its tools are **not** declared to models in
 *   other workspaces, because declarations are captured per step from
 *   `getAll(agent)` and a denied name is absent from that list;
 * - a restriction applied between two steps of one turn takes effect at the next
 *   step: `ToolStep.capture` runs in `preStep`, and every step of a turn captures
 *   again. What does *not* change mid-turn is the already-declared surface, which
 *   is why the harness also emits `tool-addition` / `tool-removal` developer
 *   messages when the declared set differs from the previous request's header.
 *
 * @module dsh-plugin-manager/host/mcp/runtime
 */

import {
  MCP_PROBE_LIMITS,
  mcpToolPrefix,
} from '../../shared/mcp-constants.js'
import type {
  McpDefinition,
  McpKeyValue,
  McpRuntimeInfo,
  McpRuntimeState,
  McpServerRecord,
} from '../../shared/mcp-types.js'
import { emptyRuntime, runtimeInfoOf, runtimeStateOf } from './resolve.js'
import { canonicalWorkspaceRootSync } from '../store/override-store.js'

/** One mounted server instance, as this module uses it. */
interface MountedInstance {
  readonly ready: Promise<unknown>
  dispose(): Promise<unknown>
}

/** The runtime config a mount takes, already validated by the host. */
type MountConfig = unknown

/** The slice of `ctx.mcpClientHost` this module consumes. */
export interface McpClientHostFace {
  validate(input: unknown, path: readonly string[]): MountConfig
  mount(config: MountConfig): MountedInstance
  probe(config: MountConfig, options?: Record<string, unknown>): Promise<unknown>
}

/** The slice of `ctx.tools` this module consumes. */
export interface ToolsFace {
  getAll(scope?: object): readonly { readonly name: string }[]
  restrict?(filter: { readonly allow?: readonly string[]; readonly deny?: readonly string[] }): () => void
  guard?(guard: (exec: { readonly name: string; readonly agent?: { readonly id: unknown } }) => unknown): () => void
}

/** The slice of `ctx.agents` this module consumes. */
export interface AgentsFace {
  list(): readonly AgentLike[]
  get(id: unknown): AgentLike | undefined
}

/** One live agent, narrowed to what visibility needs. */
export interface AgentLike {
  readonly id: unknown
  readonly session?: { readonly header?: { readonly cwd?: string } | undefined } | undefined
  readonly ctx?: { readonly tools?: ToolsFace | undefined } | undefined
}

/** The slice of `ctx.workingDirectory` this module consumes. */
export interface WorkingDirectoryFace {
  get(session: unknown): string
}

/** The slice of a session this module reads. */
interface SessionLike {
  readonly id?: unknown
  readonly header?: { readonly cwd?: string | undefined } | undefined
}

/** Everything the runtime needs from its host. */
export interface McpRuntimeDeps {
  /** The MCP client host; absent in a composition that cannot mount servers. */
  readonly clientHost: McpClientHostFace | undefined
  readonly tools?: ToolsFace | undefined
  readonly agents?: AgentsFace | undefined
  readonly sessions?: { list(): readonly SessionLike[] } | undefined
  readonly workingDirectory?: WorkingDirectoryFace | undefined
  /** Definitions to consider, read at reconcile time. */
  readonly definitions: () => readonly McpServerRecord[]
  /** Resolve whether one server is visible in one workspace. */
  readonly visibleIn: (record: McpServerRecord, workspaceRoot: string) => boolean
  /**
   * Whether a definition has to be mounted even though its global switch is off.
   *
   * A workspace override can turn a globally-off server on for that workspace, and
   * there is no per-workspace mount point to use instead, so the server still has
   * to run. The host answers this because only it sees every workspace.
   */
  readonly forcedAnywhere: (record: McpServerRecord) => boolean
  /** A workspace's configuration is paused, so nothing here applies. */
  readonly paused: (workspaceRoot: string) => boolean
  /** Whether the runtime can mount at all. */
  readonly warn: (message: unknown) => void
  /** Called when a mounted server's connection state changes. */
  readonly onStateChange?: (() => void) | undefined
}

/** What the panel and the routes ask the runtime. */
export interface McpRuntime {
  /** Whether mounting is possible in this composition. */
  available(): boolean
  /** The runtime summary of one server. */
  info(name: string): McpRuntimeInfo
  /** Re-mount and re-restrict so the runtime matches the definitions. */
  reconcile(): Promise<void>
  /** Re-mount one server, e.g. after an edit. */
  restart(name: string): Promise<void>
  /** Test one definition without mounting it. */
  probe(name: string, definition: McpDefinition): Promise<{
    readonly ok: boolean
    readonly stage: 'validate' | 'connect' | 'list' | null
    readonly message: string
    readonly durationMs: number
    readonly toolNames: readonly string[]
    readonly truncated: boolean
    readonly serverInfo: { readonly name: string; readonly version: string } | null
  }>
  /** Recompute the per-agent restrictions. */
  refreshVisibility(): void
  /** Tear everything down. */
  dispose(): void
}

/** Readable message from an unknown thrown value. */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * A disposer that does nothing.
 *
 * Used as the placeholder recorded before `tools.restrict` runs: the notification
 * it emits re-enters this plugin, and that nested pass must find the agent already
 * accounted for. The real disposer replaces it in the same synchronous step.
 */
function noop(): void {
  // Intentionally empty.
}

/**
 * Whether two name sets are identical.
 *
 * Used to decide whether an installed restriction still describes the truth:
 * re-installing an unchanged one would emit `tools/change` for no reason, and this
 * plugin listens for that event.
 *
 * @param a - the installed set.
 * @param b - the set the current state resolves to.
 * @returns whether they hold the same names.
 */
function sameSet(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size !== b.size) return false
  for (const name of a) if (!b.has(name)) return false
  return true
}

/**
 * The credential reference name derived from a key/value row's key.
 *
 * The harness template grammar is `${credential:REF}` with
 * `REF` matching `[A-Za-z_][A-Za-z0-9_]*`; a row key like `x-api-key` is a fine
 * header name but not a legal reference name. It is normalized the same way the
 * official connectors do, so whatever the form accepted resolves to a token the
 * harness can expand.
 *
 * @param key - the row key.
 * @returns a reference name matching the harness grammar.
 */
export function credentialRefOf(key: string): string {
  let ref = key.replace(/[^A-Za-z0-9_]/g, '_')
  if (!/^[A-Za-z_]/.test(ref)) ref = `MCP_${ref}`
  return ref
}

/**
 * Build the credential reference for one field.
 *
 * A secret row is a **reference**, never a literal value: the harness resolves
 * `${credential:REF}` itself, and storing a value would both contradict the form's
 * promise and leave a plain-text secret in `mcp.json`. So a secret row always
 * becomes the reference; if it somehow carried a value, that value is not used.
 *
 * @param row - one key/value row.
 * @returns the config value: a credential reference for a secret, else the literal.
 */
function valueOf(row: McpKeyValue): string {
  if (row.secret === true) return `\${credential:${credentialRefOf(row.key)}}`
  return row.value
}

/** Turn key/value rows into the map the config expects. */
function mapOf(rows: readonly McpKeyValue[] | undefined): Record<string, string> {
  const result: Record<string, string> = {}
  for (const row of rows ?? []) {
    if (row.key === '') continue
    result[row.key] = valueOf(row)
  }
  return result
}

/**
 * Build the config one definition becomes.
 *
 * The fields are exactly the ones `dsh-mcp-client` accepts; anything else would be
 * refused by `validate` and turn into a failed mount with a confusing message.
 *
 * @param name - the server name, which is also the tool namespace.
 * @param definition - the stored connection definition.
 * @returns the config to validate.
 */
export function configOf(name: string, definition: McpDefinition): Record<string, unknown> {
  const common: Record<string, unknown> = {
    serverName: name,
    toolLoading: definition.toolLoading ?? 'eager',
    // A managed server that fails to start must not take down the composition:
    // it reports `failed` and the panel shows why.
    failOnStartupError: false,
    // The harness expands `${credential:REF}` only when this is on. A secret row
    // and a token reference are template tokens by construction, so without this
    // the raw placeholder would be sent to the server instead of the resolved
    // credential. The official manager sets it for the same reason.
    expandTemplates: true,
  }

  if (definition.transport === 'stdio') {
    return {
      ...common,
      transport: 'stdio',
      command: definition.command ?? '',
      args: [...(definition.args ?? [])],
      env: mapOf(definition.env),
      ...(typeof definition.cwd === 'string' && definition.cwd !== '' ? { cwd: definition.cwd } : {}),
    }
  }

  const headers = mapOf(definition.headers)
  if (definition.auth === 'token' && typeof definition.tokenRef === 'string' && definition.tokenRef !== '') {
    // Same reference grammar as a secret row; the credential name is normalized so
    // the token is always expandable.
    headers['Authorization'] = `Bearer \${credential:${credentialRefOf(definition.tokenRef)}}`
  }
  if (definition.auth === 'oauth') {
    return {
      ...common,
      transport: 'streamable-http',
      url: definition.url ?? '',
      headers,
      oauth: {
        credentialKey: `mcp-client/${name}`,
        ...(typeof definition.clientId === 'string' && definition.clientId !== ''
          ? { clientId: definition.clientId }
          : {}),
        ...(typeof definition.scope === 'string' && definition.scope !== '' ? { scope: definition.scope } : {}),
      },
    }
  }
  return {
    ...common,
    transport: 'streamable-http',
    url: definition.url ?? '',
    headers,
  }
}

/**
 * Create the runtime.
 *
 * @param deps - the client host, the agent readers and the definition source.
 * @returns the runtime surface.
 */
export function createMcpRuntime(deps: McpRuntimeDeps): McpRuntime {
  /** Mounted instances, keyed by server name. */
  const mounted = new Map<string, MountedInstance>()
  /** The last status each mounted server reported. */
  const statuses = new Map<string, unknown>()
  /**
   * Servers that were asked to mount and could not.
   *
   * Kept apart from `mounted` on purpose: a definition that `validate` refused
   * never becomes an instance, and reporting it as `disabled` would tell the user
   * "this is switched off" when the truth is "this is broken". The card needs the
   * failure and its reason.
   */
  const failures = new Map<string, string>()
  /**
   * The restriction installed on each agent, with the deny set it encodes.
   *
   * The set is kept so an unchanged pass can skip re-installing: `tools.restrict`
   * emits `tools/change`, and this plugin listens for that event, so rebuilding on
   * every pass would re-enter itself forever.
   */
  const restrictions = new Map<AgentLike, { readonly deny: ReadonlySet<string>; readonly dispose: () => void }>()
  /** The tool names each mounted server currently offers. */
  const toolNames = new Map<string, string[]>()
  /** Serializes reconcile passes so a burst of edits cannot interleave. */
  let queue: Promise<void> = Promise.resolve()
  let disposed = false
  let guardInstalled = false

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
      // A failed server reports the failure even though no instance exists.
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
      // Left empty; the next pass will fill it once the registry is readable.
    }
    toolNames.set(name, collected)
  }

  /** Unmount one server. */
  const unmount = async (name: string): Promise<void> => {
    // A definition may have failed to validate, in which case there is no instance
    // but there is a recorded failure to clear.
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

  /**
   * Mount one server.
   *
   * `validate` runs first so a definition the harness would reject becomes a
   * reported error on this row instead of an exception that escapes the pass and
   * leaves the rest of the roster unmounted.
   */
  const mountOne = async (record: McpServerRecord): Promise<void> => {
    const clientHost = deps.clientHost
    if (clientHost === undefined) return
    try {
      const config = clientHost.validate(configOf(record.name, record.definition), ['mcp', record.name])
      const instance = clientHost.mount(config)
      mounted.set(record.name, instance)
      failures.delete(record.name)
      // Awaiting readiness is what lets the panel report a real state; a failure
      // here is a failed server, not a failed pass.
      try {
        const handle = await instance.ready
        statuses.set(record.name, readStatus(handle))
        rememberTools(record.name)
        if (typeof handle === 'object' && handle !== null) {
          const onChange = (handle as { onChange?: unknown }).onChange
          if (typeof onChange === 'function') {
            ;(onChange as (callback: () => void) => unknown).call(handle, () => {
              statuses.set(record.name, readStatus(handle))
              rememberTools(record.name)
              deps.onStateChange?.()
            })
          }
        }
      } catch (error) {
        statuses.set(record.name, { state: 'failed', reason: 'load', lastError: messageOf(error) })
      }
    } catch (error) {
      // No instance exists, so the failure is recorded separately: `info` reports
      // it as `failed` with its reason rather than as a switched-off server.
      failures.set(record.name, messageOf(error))
      deps.warn(`mcp: cannot mount '${record.name}': ${messageOf(error)}`)
    }
  }

  /** Read the status a readiness handle exposes. */
  const readStatus = (handle: unknown): unknown => {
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
   * The definitions that must be mounted at all.
   *
   * A definition is mounted when it is globally on, or when any workspace turns it
   * on through an override. The second case is what lets a workspace-scoped server
   * exist, because there is no per-workspace mount point to use instead.
   */
  const mountSet = (): McpServerRecord[] => {
    const wanted: McpServerRecord[] = []
    for (const record of deps.definitions()) {
      if (record.enabled || deps.forcedAnywhere(record)) wanted.push(record)
    }
    return wanted
  }

  /**
   * The server names one agent must not see.
   *
   * Two rules meet here, and they pull in opposite directions:
   *
   * - a workspace whose configuration is **paused** must see nothing from this
   *   module, because the user has not yet said whether to restore it. Applying the
   *   old overrides would answer that question for them, so every mounted name is
   *   denied rather than none;
   * - an agent whose directory cannot be read keeps every name, because hiding tools
   *   from an agent we cannot place would break a session that has every right to
   *   them.
   *
   * @param agent - the agent to evaluate.
   * @returns the tool names to deny, empty when nothing is hidden.
   */
  const deniedFor = (agent: AgentLike): string[] => {
    const cwd = workspaceOf(agent)
    if (cwd === null) return []
    if (deps.paused(cwd)) {
      const all: string[] = []
      for (const [name] of mounted) all.push(...namesOf(name))
      return all
    }
    const denied: string[] = []
    for (const record of deps.definitions()) {
      // A definition that failed to validate has no tools to deny; a mounted one
      // that this workspace cannot see contributes all of its names.
      if (!mounted.has(record.name)) continue
      if (deps.visibleIn(record, cwd)) continue
      denied.push(...namesOf(record.name))
    }
    return denied
  }

  /**
   * The workspace one agent is working in, when it is known.
   *
   * Two shapes reach this function and they are not interchangeable: the agent
   * service hands back a full `AgentLike` (which carries `session`), while a tool
   * execution carries only `{ id }`. A guard that assumed the richer shape would
   * silently resolve nothing and stop protecting anything, so the lookup falls back
   * through the live agent roster and the session list.
   *
   * @param agent - whichever shape the caller has.
   * @returns the directory, or null when it cannot be placed.
   */
  const workspaceOf = (agent: AgentLike): string | null => {
    const headerCwd = agent.session?.header?.cwd
    if (typeof headerCwd === 'string' && headerCwd !== '') return headerCwd

    // A bare `{ id }` from a tool execution: ask the roster for the full agent.
    let session: unknown = agent.session
    if (session === undefined) {
      try {
        const live = deps.agents?.get(agent.id)
        if (live !== undefined) {
          const liveCwd = live.session?.header?.cwd
          if (typeof liveCwd === 'string' && liveCwd !== '') return liveCwd
          session = live.session
        }
      } catch {
        // A composition without a readable roster falls through to the registry.
      }
    }
    // Last resort: the session store, which every composition with sessions has.
    if (session === undefined) {
      try {
        for (const candidate of deps.sessions?.list() ?? []) {
          if (candidate.id !== agent.id) continue
          const cwd = candidate.header?.cwd
          if (typeof cwd === 'string' && cwd !== '') return cwd
        }
      } catch {
        // Nothing to place the agent with.
      }
    }

    try {
      const resolved = deps.workingDirectory?.get(session)
      if (typeof resolved === 'string' && resolved !== '') return resolved
    } catch {
      // A composition without a working directory cannot place the agent.
    }
    return null
  }

  /**
   * Apply or lift the restriction of one agent.
   *
   * The installed deny set is remembered so an unchanged set is left alone. That is
   * not an optimization: `tools.restrict` — and its disposer — emit `tools/change`
   * synchronously, and this plugin listens for `tools/change` to re-apply
   * visibility, so rebuilding unconditionally would re-enter itself on every pass
   * and never settle.
   *
   * @param agent - the agent to sync.
   */
  const syncAgent = (agent: AgentLike): void => {
    const tools = agent.ctx?.tools
    const deny = deniedFor(agent)
    const existing = restrictions.get(agent)
    const next = new Set(deny)

    // Same installed set: nothing to do, and rebuilding would cost an event storm.
    if (existing !== undefined && sameSet(existing.deny, next)) return

    if (deny.length === 0) {
      if (existing !== undefined) {
        restrictions.delete(agent)
        try {
          existing.dispose()
        } catch {
          // Disposing a restriction is idempotent enough.
        }
      }
      return
    }
    // A restriction is immutable once installed, so a changed deny set replaces it
    // rather than mutating it.
    if (existing !== undefined) {
      restrictions.delete(agent)
      try {
        existing.dispose()
      } catch {
        // Replaced below.
      }
    }
    if (tools === undefined || typeof tools.restrict !== 'function') return
    try {
      // The bookkeeping is installed *before* the call, because `restrict` emits
      // `tools/change` synchronously and this plugin's listener re-enters
      // `refreshVisibility`. Recording afterwards would let the nested pass see
      // "nothing installed" and install again, recursing until the stack dies.
      // The placeholder dispose is replaced with the real one immediately after.
      let dispose: () => void = noop
      restrictions.set(agent, { deny: next, dispose: () => dispose() })
      dispose = tools.restrict({ deny })
      restrictions.set(agent, { deny: next, dispose })
    } catch (error) {
      restrictions.delete(agent)
      deps.warn(`mcp: cannot restrict an agent: ${messageOf(error)}`)
    }
  }

  /** Install the execution guard once, as a second line of defence. */
  const installGuard = (): void => {
    if (guardInstalled) return
    const tools = deps.tools
    if (tools === undefined || typeof tools.guard !== 'function') return
    try {
      tools.guard((exec) => {
        const agent = exec.agent
        if (agent === undefined) return undefined
        const name = serverOf(exec.name)
        if (name === null) return undefined
        const record = deps.definitions().find((entry) => entry.name === name)
        if (record === undefined) return undefined
        // A tool execution carries only `{ id }`; `workspaceOf` resolves it through
        // the roster or the session store.
        const cwd = workspaceOf({ id: agent.id })
        if (cwd === null) {
          // Unplaceable agents are allowed: hiding tools from an agent we cannot
          // locate would break a session that has every right to them.
          return undefined
        }
        if (deps.paused(cwd)) {
          return `MCP server '${name}' cannot run here: this workspace's configuration is waiting for a restore decision.`
        }
        if (deps.visibleIn(record, cwd)) return undefined
        return `MCP server '${name}' is not enabled in this workspace.`
      })
      guardInstalled = true
    } catch (error) {
      deps.warn(`mcp: cannot install the execution guard: ${messageOf(error)}`)
    }
  }

  /** The server name behind a tool name, using the definitions as the index. */
  const serverOf = (toolName: string): string | null => {
    for (const record of deps.definitions()) {
      if (toolName.startsWith(mcpToolPrefix(record.name))) return record.name
    }
    return null
  }

  /** One reconcile pass. */
  const reconcileOnce = async (): Promise<void> => {
    if (disposed) return
    installGuard()

    const wanted = mountSet()
    const wantedNames = new Set(wanted.map((record) => record.name))
    for (const name of [...mounted.keys()]) {
      if (wantedNames.has(name)) continue
      await unmount(name)
    }

    for (const record of wanted) {
      const existing = mounted.get(record.name)
      if (existing !== undefined) {
        // A definition edited in place keeps its mount: the connection config did
        // not change, so remounting would only cost a reconnect. `restart` is the
        // deliberate way to force one.
        continue
      }
      await mountOne(record)
    }

    refreshVisibility()
  }

  /** Recompute every agent's restriction. */
  const refreshVisibility = (): void => {
    let live: readonly AgentLike[] = []
    try {
      live = deps.agents?.list() ?? []
    } catch (error) {
      deps.warn(`mcp: cannot list agents: ${messageOf(error)}`)
    }
    const current = new Set(live)
    // An agent that went away must have its restriction disposed, not merely
    // forgotten: dropping the bookkeeping alone would leak an installed deny list,
    // and a session that later resumes under the same id would find its tools gone
    // with nothing left to lift them.
    for (const agent of [...restrictions.keys()]) {
      if (current.has(agent)) continue
      const installed = restrictions.get(agent)
      restrictions.delete(agent)
      if (installed === undefined) continue
      try {
        installed.dispose()
      } catch {
        // Disposing a lifted restriction is harmless.
      }
    }
    // Snapshot first: `syncAgent` installs a restriction, which emits
    // `tools/change`, whose listener calls back into this function. Iterating the
    // live array while that happens would let a re-entrant pass see a partially
    // synced roster.
    for (const agent of [...live]) syncAgent(agent)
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

  /** One restart, invoked inside {@link runQueued}. */
  const restartNow = async (name: string): Promise<void> => {
    if (disposed) return
    installGuard()
    await unmount(name)
    const record = deps.definitions().find((entry) => entry.name === name)
    // Only a definition that belongs in the mount set gets remounted: restarting a
    // switched-off server (or a workspace definition from another workspace) must
    // not start it just because its row was reconnected.
    if (record === undefined || !mountSet().some((entry) => entry.name === name)) {
      refreshVisibility()
      return
    }
    await mountOne(record)
    refreshVisibility()
  }

  return {
    available,

    info,

    async reconcile(): Promise<void> {
      await runQueued(reconcileOnce)
    },

    async restart(name: string): Promise<void> {
      // Restart shares the reconcile queue: an unmount followed by a mount must
      // never interleave with a full pass, or a concurrent reconnect/list could
      // double-mount, leak an instance, or leave the server unmounted at the end.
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
      let config: MountConfig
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

    refreshVisibility,

    dispose(): void {
      disposed = true
      for (const [agent, installed] of restrictions) {
        restrictions.delete(agent)
        try {
          installed.dispose()
        } catch {
          // Best effort on shutdown.
        }
      }
      for (const instance of mounted.values()) {
        try {
          void instance.dispose()
        } catch {
          // Best effort on shutdown.
        }
      }
      mounted.clear()
      statuses.clear()
      toolNames.clear()
    },
  }
}

/** Re-export for the routes, which report the same states. */
export { runtimeStateOf }

/**
 * The visibility rule, shared by the catalog and the runtime.
 *
 * Three things decide whether one definition reaches the model in one workspace,
 * and they are checked in this order because each can veto independently:
 *
 * 1. **ownership** — a workspace definition belongs to exactly one workspace, so
 *    another workspace must never see it even where the layers would say yes. This
 *    is checked first: skipping it let a workspace-owned server's tools leak into
 *    every other workspace, because neither the global switch nor a (missing)
 *    override said "no".
 * 2. **pause** — a workspace whose old configuration is awaiting a restore answer
 *    must see nothing from this module.
 * 3. **layers** — a `disabled` override wins, then an `enabled` one, then the
 *    definition's own global switch.
 *
 * @param record - the definition.
 * @param workspaceRoot - the workspace being asked about; ownership is compared
 *   against it.
 * @param override - the workspace override, or undefined.
 * @param paused - whether the workspace's configuration is paused.
 * @returns whether the model sees this server there.
 */
export function visibleOf(
  record: McpServerRecord,
  workspaceRoot: string,
  override: 'enabled' | 'disabled' | undefined,
  paused: boolean,
): boolean {
  // Ownership first: no override or global flag can make another workspace's
  // definition visible. Both sides are canonicalized the same way, so a symlink
  // or junction spelling of the owning directory is recognized as its own
  // workspace rather than read as a different one.
  if (record.scope === 'workspace') {
    if (record.workspaceRoot === null) return false
    if (canonicalWorkspaceRootSync(record.workspaceRoot) !== canonicalWorkspaceRootSync(workspaceRoot)) return false
  }
  if (paused) return false
  if (override === 'disabled') return false
  if (override === 'enabled') return true
  return record.enabled
}

/** The state a mounted server reports, for the routes. */
export function stateOf(info: McpRuntimeInfo): McpRuntimeState {
  return info.state
}
