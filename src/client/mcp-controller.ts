/**
 * The browser controller for custom MCP servers.
 *
 * The official Connectors bundle owns the server rows: its `connectors` Remote
 * streams the row list and takes save, remove and switch calls, and the official
 * MCP manager's Remote streams runtime status and answers probe and restart
 * calls. This controller keeps one snapshot of those streams for our own MCP tab
 * and forwards each change to the official services, so the official page and
 * our page never hold separate copies of the data.
 *
 * Remote namespaces in DSH 0.4 are flat services (`remote:connectors`,
 * `remote:mcpManager`). This module never imports the official packages: the
 * caller injects the scoped service faces through {@link attachConnectors} and
 * {@link attachManager}, which keeps the controller testable with plain fakes.
 *
 * @module dsh-plugin-manager/client/mcp-controller
 */

import type {
  McpEnforcementStatus,
  McpCustomServerView,
  McpCustomServersList,
  McpManagedServerView,
  McpOverridesPayload,
  McpProbeResult,
  McpPruneOverridesResult,
  McpProbeState,
  McpServerVisibilityState,
  McpServerDraft,
} from '../shared/mcp-types.js'
import type { OverrideValue, RestorableInfo } from '../shared/types.js'

/** The shape of an official Remote result. */
export type McpRemoteResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: { readonly code?: string | undefined; readonly message: string } }

/** A failure shown above the MCP list. */
export interface McpSyncFailure {
  readonly kind: 'conflict' | 'refused' | 'error'
  readonly message: string
}

/** What the MCP panel and the module settings page render. */
export interface McpSyncState {
  /** List stream status; `unavailable` means the official connectors service cannot hold custom rows. */
  readonly status: 'idle' | 'loading' | 'ready' | 'error' | 'unavailable'
  /** The revision every change names. */
  readonly revision: string
  readonly servers: readonly McpCustomServerView[]
  /** A save is in flight. */
  readonly saving: boolean
  /** Any change (save, remove, switch) is in flight. */
  readonly busy: boolean
  readonly failure: McpSyncFailure | undefined
  readonly probes: Readonly<Record<string, McpProbeState>>
  /** Runtime status reported by the official MCP manager. */
  readonly runtime: readonly McpManagedServerView[]
  readonly runtimeStatus: 'idle' | 'loading' | 'ready' | 'error' | 'unavailable'
  readonly runtimeError: string | undefined
  readonly restarting: string | undefined
  /** Whether the connectors Remote has been injected. */
  readonly connectorsAttached: boolean
  /** Whether the MCP manager Remote has been injected. */
  readonly managerAttached: boolean
  /** The last list stream error. */
  readonly streamError: string | undefined
  /** The workspace the MCP layer is currently scoped to; empty before the picker settles. */
  readonly workspace: string
  /** The `mcp:<serverName>` overrides of that workspace. */
  readonly overrides: Readonly<Record<string, 'enabled' | 'disabled'>>
  /** Host-computed logical global state, mount need and visible workspaces per server. */
  readonly serverStates: Readonly<Record<string, McpServerVisibilityState>>
  /** Overrides in this workspace for servers that no longer exist officially. */
  readonly orphans: readonly string[]
  readonly overridesStatus: 'idle' | 'loading' | 'ready' | 'error'
  readonly overridesError: string | undefined
  /** A retired configuration is waiting for a restore decision. */
  readonly overridesPaused: boolean
  readonly restorable: RestorableInfo | null
  /** Whether the host can enforce the workspace layer in live sessions. */
  readonly enforcement: McpEnforcementStatus
  /** A workspace-override write is in flight. */
  readonly overridesBusy: boolean
}

/** The `connectors` Remote methods this controller uses. */
export interface McpConnectorsFace {
  readonly watchServers: (signal: AbortSignal) => AsyncIterable<McpCustomServersList>
  readonly saveServer: (draft: McpServerDraft, revision: string, id?: string) => Promise<McpRemoteResult<void>>
  readonly removeServer: (id: string, revision: string) => Promise<McpRemoteResult<void>>
  readonly setServerEnabled: (id: string, enabled: boolean, revision: string) => Promise<McpRemoteResult<void>>
}

/** The `mcpManager` Remote methods this controller uses. */
export interface McpManagerFace {
  readonly probe: (name: string, signal: AbortSignal) => Promise<McpRemoteResult<McpProbeResult>>
  readonly restart: (name: string) => Promise<McpRemoteResult<void>>
  readonly watch: (signal: AbortSignal) => AsyncIterable<readonly McpManagedServerView[]>
}

/**
 * The plugin's own routes for the MCP workspace layer.
 *
 * Kept separate from the official faces: the rows and their global switches
 * still come from the official Remotes, while these calls only read and write
 * the `mcp:<serverName>` records in the shared override store.
 */
export interface McpOverridesFace {
  readonly list: (workspace: string) => Promise<McpOverridesPayload>
  readonly set: (name: string, override: OverrideValue, workspace: string) => Promise<unknown>
  readonly setGlobal: (name: string, enabled: boolean) => Promise<unknown>
  readonly prune: (keep: readonly string[]) => Promise<McpPruneOverridesResult>
}

/** One item of a remote stream, matching the gateway's `RemoteStream`. */
export interface McpStreamItem<T> {
  readonly value: T
  accept(): void
}

/** The subset of the gateway's `RemoteStream` this controller consumes. */
export interface McpRemoteStream<T> extends AsyncIterable<McpStreamItem<T>> {
  restart(): void
  dispose(): Promise<void>
}

/** The `$stream` factory of the `remote` service. */
export interface McpStreamSource {
  $stream<Item>(options: {
    readonly name: string
    readonly open: (signal: AbortSignal) => AsyncIterable<Item>
    readonly ended: (accepted: boolean) => Error
  }): McpRemoteStream<Item>
}

/** The outcome of a save/remove/switch call. */
export type McpActionResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly kind: 'conflict' | 'refused' | 'error' | 'unavailable'; readonly message: string }

/** The initial snapshot (also used by components when no controller is supplied). */
export const EMPTY_MCP_SYNC_STATE: McpSyncState = {
  status: 'idle',
  revision: '',
  servers: [],
  saving: false,
  busy: false,
  failure: undefined,
  probes: {},
  runtime: [],
  runtimeStatus: 'idle',
  runtimeError: undefined,
  restarting: undefined,
  connectorsAttached: false,
  managerAttached: false,
  streamError: undefined,
  workspace: '',
  overrides: {},
  serverStates: {},
  orphans: [],
  overridesStatus: 'idle',
  overridesError: undefined,
  overridesPaused: false,
  restorable: null,
  enforcement: { available: false, reason: 'not-loaded' },
  overridesBusy: false,
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function codeOf(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) return undefined
  const code = (error as { code?: unknown }).code
  return typeof code === 'string' ? code : undefined
}

/**
 * A minimal stream used when a caller provides no gateway stream factory.
 * It still reopens on `restart` and honours `dispose`, which keeps controller
 * tests and shells without `$stream` faithful to the same contract.
 */
function fallbackStream<T>(options: {
  readonly name: string
  readonly open: (signal: AbortSignal) => AsyncIterable<T>
  readonly ended: (accepted: boolean) => Error
}): McpRemoteStream<T> {
  let disposed = false
  let restartPending = false
  let generationAbort: AbortController | undefined
  let iterator: AsyncGenerator<McpStreamItem<T>> | undefined

  const read = async function* (): AsyncGenerator<McpStreamItem<T>> {
    while (!disposed) {
      restartPending = false
      const abort = new AbortController()
      generationAbort = abort
      const signal = abort.signal
      let accepted = false
      try {
        for await (const value of options.open(signal)) {
          if (disposed) return
          yield {
            value,
            accept: () => {
              accepted = true
            },
          }
        }
        if (disposed) return
        if (restartPending) continue
        throw options.ended(accepted)
      } catch (error) {
        if (disposed) return
        if (restartPending) continue
        throw error
      } finally {
        generationAbort = undefined
      }
    }
  }

  return {
    restart: () => {
      if (disposed) return
      restartPending = true
      generationAbort?.abort(new Error(`${options.name} generation restarted`))
    },
    dispose: async () => {
      if (disposed) return
      disposed = true
      generationAbort?.abort(new Error(`${options.name} disposed`))
      try {
        await iterator?.return(undefined)
      } catch {
        // The disposed stream has no consumer left.
      }
    },
    [Symbol.asyncIterator]: () => {
      if (iterator !== undefined) throw new Error(`${options.name} already has a consumer`)
      iterator = read()
      return iterator
    },
  }
}

/**
 * Follows the official custom-server list and runtime status, and forwards
 * changes to the official services.
 */
export class McpSyncController {
  private snapshot: McpSyncState = EMPTY_MCP_SYNC_STATE
  private readonly listeners = new Set<() => void>()
  private connectors: McpConnectorsFace | undefined
  private manager: McpManagerFace | undefined
  private streamSource: McpStreamSource | undefined
  private connectorsStream: McpRemoteStream<McpCustomServersList> | undefined
  private runtimeStream: McpRemoteStream<readonly McpManagedServerView[]> | undefined
  private connectorsEpoch = 0
  private runtimeEpoch = 0
  private overridesEpoch = 0
  private overridesFace: McpOverridesFace | undefined
  private wanted = false
  private disposed = false
  private readonly probing = new Map<string, AbortController>()

  /** Subscribe to snapshot changes; suitable for `useSyncExternalStore`. */
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /** The latest snapshot; stable until a change is applied. */
  getSnapshot = (): McpSyncState => this.snapshot

  /**
   * Bind the official `connectors` Remote and the `remote` service that owns
   * `$stream`. Safe to call again when the service restarts.
   *
   * @returns a disposer that unbinds only this attachment.
   */
  attachConnectors(connectors: McpConnectorsFace, streamSource?: McpStreamSource): () => void {
    if (this.disposed) return () => undefined
    this.connectors = connectors
    if (streamSource !== undefined) this.streamSource = streamSource
    this.patch({ connectorsAttached: true, status: this.snapshot.status === 'unavailable' ? 'idle' : this.snapshot.status })
    if (this.wanted) this.followConnectors()
    else if (this.snapshot.status === 'unavailable' || this.snapshot.status === 'error') {
      this.patch({ status: 'idle', streamError: undefined })
    }
    return () => {
      if (this.connectors !== connectors) return
      this.detachConnectors()
    }
  }

  /**
   * Bind the official `mcpManager` Remote.
   *
   * @returns a disposer that unbinds only this attachment.
   */
  attachManager(manager: McpManagerFace, streamSource?: McpStreamSource): () => void {
    if (this.disposed) return () => undefined
    this.manager = manager
    if (streamSource !== undefined) this.streamSource = streamSource
    this.patch({ managerAttached: true })
    if (this.wanted) this.followRuntime()
    return () => {
      if (this.manager !== manager) return
      this.detachManager()
    }
  }

  /**
   * Bind this plugin's own workspace-override routes.
   *
   * The official Connectors Remotes never carry workspace state; the layer is
   * read from and written through these host routes. Attaching after a list is
   * already ready still prunes overrides for servers that vanished while the
   * page was closed.
   *
   * @returns a disposer that unbinds only this attachment.
   */
  attachOverrides(face: McpOverridesFace): () => void {
    if (this.disposed) return () => undefined
    this.overridesFace = face
    if (this.snapshot.workspace !== '') void this.loadOverrides()
    return () => {
      if (this.overridesFace !== face) return
      this.overridesFace = undefined
      this.overridesEpoch++
      this.patch({
        overrides: {},
        serverStates: {},
        orphans: [],
        overridesStatus: 'idle',
        overridesError: undefined,
        overridesPaused: false,
        restorable: null,
        enforcement: { available: false, reason: 'not-loaded' },
      })
    }
  }

  /**
   * Scope the workspace layer to the workspace the top picker is on.
   *
   * Switching workspace drops the previous workspace's overrides in the same
   * commit and reads the new workspace's records asynchronously.
   */
  setWorkspace(workspace: string): void {
    if (this.disposed) return
    if (this.snapshot.workspace === workspace) {
      if (workspace !== '' && (this.snapshot.overridesStatus === 'idle' || this.snapshot.overridesStatus === 'error')) {
        void this.loadOverrides()
      }
      return
    }
    this.overridesEpoch++
    this.patch({
      workspace,
      overrides: {},
      overridesStatus: workspace === '' ? 'idle' : 'loading',
      overridesError: undefined,
      overridesPaused: false,
      restorable: null,
      orphans: [],
    })
    if (workspace !== '') void this.loadOverrides()
  }

  /** Re-read the current workspace's overrides on demand. */
  async reloadOverrides(): Promise<void> {
    return this.loadOverrides()
  }

  private async loadOverrides(): Promise<void> {
    const workspace = this.snapshot.workspace
    if (workspace === '' || this.disposed) return
    const face = this.overridesFace
    if (face === undefined) {
      this.patch({ overridesStatus: 'error', overridesError: 'The workspace override service is unavailable.' })
      return
    }
    const epoch = ++this.overridesEpoch
    this.patch({ overridesStatus: 'loading', overridesError: undefined })
    try {
      const payload = await face.list(workspace)
      if (this.disposed || epoch !== this.overridesEpoch || this.snapshot.workspace !== workspace) return
      this.patch({
        overridesStatus: 'ready',
        overrides: { ...payload.overrides },
        serverStates: { ...(payload.states ?? {}) },
        orphans: [...(payload.orphans ?? [])],
        overridesPaused: payload.paused === true,
        restorable: payload.restorable ?? null,
        enforcement: payload.enforcement ?? { available: false, reason: 'unsupported' },
        overridesError: undefined,
      })
    } catch (error) {
      if (this.disposed || epoch !== this.overridesEpoch || this.snapshot.workspace !== workspace) return
      this.patch({ overridesStatus: 'error', overridesError: messageOf(error) })
    }
  }

  /**
   * Write or clear one `mcp:<serverName>` override for the current workspace.
   *
   * The server's global switch still goes through `setEnabled`; this call only
   * changes the workspace layer. The snapshot is patched optimistically and
   * then re-read so paused/enforcement state stays authoritative.
   */
  async setOverride(
    name: string,
    override: OverrideValue,
    workspace: string = this.snapshot.workspace,
  ): Promise<McpActionResult> {
    const face = this.overridesFace
    if (face === undefined || workspace === '') {
      const result: McpActionResult = {
        ok: false,
        kind: 'unavailable',
        message: 'Workspace overrides are unavailable for this workspace.',
      }
      this.patch({ failure: { kind: 'error', message: result.message } })
      return result
    }
    this.patch({ overridesBusy: true, failure: undefined })
    try {
      await face.set(name, override, workspace)
      if (!this.disposed && this.snapshot.workspace === workspace) {
        const overrides = { ...this.snapshot.overrides }
        if (override === 'default') delete overrides[name]
        else overrides[name] = override
        this.patch({ overrides })
        void this.loadOverrides()
      }
      return { ok: true }
    } catch (error) {
      const message = messageOf(error)
      if (!this.disposed) this.patch({ failure: { kind: 'refused', message } })
      return { ok: false, kind: 'refused', message }
    } finally {
      if (!this.disposed) this.patch({ overridesBusy: false })
    }
  }

  /**
   * Set the logical global switch of one server.
   *
   * The Host stores the switch and adjusts the official row's mount bit so the
   * server stays mounted whenever the logical global state or a workspace
   * enable needs an instance. The snapshot reloads the resulting per-server
   * state afterwards.
   */
  async setGlobal(name: string, enabled: boolean): Promise<McpActionResult> {
    const face = this.overridesFace
    if (face === undefined) {
      const result: McpActionResult = {
        ok: false,
        kind: 'unavailable',
        message: 'The workspace override service is unavailable.',
      }
      this.patch({ failure: { kind: 'error', message: result.message } })
      return result
    }
    this.patch({ overridesBusy: true, failure: undefined })
    try {
      await face.setGlobal(name, enabled)
      if (!this.disposed) {
        const current = this.snapshot.serverStates[name]
        if (current !== undefined) {
          this.patch({
            serverStates: { ...this.snapshot.serverStates, [name]: { ...current, globalEnabled: enabled } },
          })
        }
        void this.loadOverrides()
      }
      return { ok: true }
    } catch (error) {
      const message = messageOf(error)
      if (!this.disposed) this.patch({ failure: { kind: 'refused', message } })
      return { ok: false, kind: 'refused', message }
    } finally {
      if (!this.disposed) this.patch({ overridesBusy: false })
    }
  }

  /** Remove orphan overrides for the servers named in `keep`. */
  async pruneOrphans(keep: readonly string[]): Promise<McpActionResult> {
    const face = this.overridesFace
    if (face === undefined) {
      const result: McpActionResult = {
        ok: false,
        kind: 'unavailable',
        message: 'The workspace override service is unavailable.',
      }
      this.patch({ failure: { kind: 'error', message: result.message } })
      return result
    }
    this.patch({ overridesBusy: true, failure: undefined })
    try {
      await face.prune(keep)
      if (!this.disposed) await this.loadOverrides()
      return { ok: true }
    } catch (error) {
      const message = messageOf(error)
      if (!this.disposed) this.patch({ failure: { kind: 'refused', message } })
      return { ok: false, kind: 'refused', message }
    } finally {
      if (!this.disposed) this.patch({ overridesBusy: false })
    }
  }

  /**
   * Start following the official stream the first time the panel asks; a
   * controller with no attached connectors reports `unavailable`.
   */
  ensure(): void {
    this.wanted = true
    if (!this.connectors) {
      this.patch({ status: 'unavailable', streamError: undefined })
    } else {
      if (this.snapshot.status === 'idle') this.followConnectors()
      if (this.manager) {
        if (this.snapshot.runtimeStatus === 'idle' || this.snapshot.runtimeStatus === 'unavailable') {
          this.followRuntime()
        }
      } else if (this.snapshot.runtimeStatus !== 'unavailable') {
        this.patch({ runtimeStatus: 'unavailable', runtimeError: undefined })
      }
    }
    if (
      this.overridesFace !== undefined
      && this.snapshot.workspace !== ''
      && this.snapshot.overridesStatus !== 'loading'
    ) {
      void this.loadOverrides()
    }
  }

  /** Reopen a failed stream; a healthy stream is left alone. */
  retry(): void {
    if (!this.connectors) {
      this.patch({ status: 'unavailable', streamError: undefined })
      return
    }
    if (this.snapshot.status === 'error') this.followConnectors()
    if (this.manager && this.snapshot.runtimeStatus === 'error') this.followRuntime()
  }

  /**
   * Re-read both lists now. The server rows are re-read by restarting the
   * stream; if it had failed, it is opened again.
   */
  refresh(): void {
    this.patch({ failure: undefined })
    if (this.overridesFace !== undefined && this.snapshot.workspace !== '') void this.loadOverrides()
    if (!this.connectors) return
    if (this.snapshot.status === 'error' || this.snapshot.status === 'idle') {
      this.followConnectors()
    } else {
      try {
        this.connectorsStream?.restart()
      } catch {
        this.followConnectors()
      }
    }
    if (this.manager) {
      if (this.snapshot.runtimeStatus === 'error' || this.snapshot.runtimeStatus === 'idle') {
        this.followRuntime()
      } else {
        try {
          this.runtimeStream?.restart()
        } catch {
          this.followRuntime()
        }
      }
    }
  }

  /**
   * Save a new server or replace the row `id`. The revision is read from the
   * latest list snapshot; a conflict reopens the stream and reports the failure.
   */
  async save(draft: McpServerDraft, id?: string): Promise<McpActionResult> {
    if (!this.connectors) {
      return this.unavailableResult()
    }
    this.patch({ saving: true, busy: true, failure: undefined })
    try {
      const answer = await this.callConnectors(() => this.connectors!.saveServer(draft, this.snapshot.revision, id))
      return answer
    } finally {
      if (!this.disposed) this.patch({ saving: false, busy: false })
    }
  }

  /** Remove the row `id` through the official service. */
  async remove(id: string): Promise<McpActionResult> {
    if (!this.connectors) return this.unavailableResult()
    this.patch({ busy: true, failure: undefined })
    try {
      return await this.callConnectors(() => this.connectors!.removeServer(id, this.snapshot.revision))
    } finally {
      if (!this.disposed) this.patch({ busy: false })
    }
  }

  /** Switch the row `id` on or off through the official plugin manager. */
  async setEnabled(id: string, enabled: boolean): Promise<McpActionResult> {
    if (!this.connectors) return this.unavailableResult()
    this.patch({ busy: true, failure: undefined })
    try {
      return await this.callConnectors(() => this.connectors!.setServerEnabled(id, enabled, this.snapshot.revision))
    } finally {
      if (!this.disposed) this.patch({ busy: false })
    }
  }

  /** Probe the saved server `name`; a second probe cancels the first. */
  async probe(name: string): Promise<void> {
    if (!this.manager) {
      this.patchProbe(name, { status: 'failed', message: 'The official MCP manager is unavailable.' })
      return
    }
    this.probing.get(name)?.abort()
    const controller = new AbortController()
    this.probing.set(name, controller)
    this.patchProbe(name, { status: 'running' })
    try {
      const answer = await this.manager.probe(name, controller.signal)
      if (this.disposed || this.probing.get(name) !== controller) return
      this.probing.delete(name)
      if (!answer.ok) {
        this.patchProbe(name, { status: 'failed', message: answer.error.message })
        return
      }
      const result = answer.value
      this.patchProbe(name, result.ok
        ? {
          status: 'passed',
          tools: result.toolNames.length,
          truncated: result.truncated,
          ...(result.serverInfo === undefined ? {} : { serverInfo: result.serverInfo }),
        }
        : { status: 'failed', message: result.message })
    } catch (error) {
      if (this.disposed || this.probing.get(name) !== controller) return
      this.probing.delete(name)
      this.patchProbe(name, { status: 'failed', message: messageOf(error) })
    }
  }

  /** Restart the saved server `name` through the official MCP manager. */
  async restart(name: string): Promise<McpActionResult> {
    if (!this.manager) {
      const result: McpActionResult = { ok: false, kind: 'unavailable', message: 'The official MCP manager is unavailable.' }
      this.patch({ failure: { kind: 'error', message: result.message } })
      return result
    }
    this.patch({ restarting: name, failure: undefined })
    try {
      const answer = await this.callManager(() => this.manager!.restart(name))
      if (answer.ok) return { ok: true }
      const failure: McpSyncFailure = {
        kind: answer.kind === 'unavailable' ? 'error' : answer.kind === 'conflict' ? 'conflict' : 'refused',
        message: answer.message,
      }
      this.patch({ failure })
      return answer
    } finally {
      if (!this.disposed) this.patch({ restarting: undefined })
    }
  }

  /** Dismiss the failure notice above the MCP list. */
  dismissFailure(): void {
    this.patch({ failure: undefined })
  }

  /** Stop all streams and probes; later service answers report nothing. */
  async dispose(): Promise<void> {
    this.disposed = true
    this.wanted = false
    for (const controller of this.probing.values()) controller.abort()
    this.probing.clear()
    const streams = [this.connectorsStream, this.runtimeStream]
    this.connectorsStream = undefined
    this.runtimeStream = undefined
    await Promise.all(streams.map(async (stream) => {
      try {
        await stream?.dispose()
      } catch {
        // Disposal of an already-failed stream is best effort.
      }
    }))
  }

  private patch(change: Partial<McpSyncState>): void {
    if (this.disposed) return
    this.snapshot = { ...this.snapshot, ...change }
    for (const listener of [...this.listeners]) listener()
  }

  private patchProbe(name: string, probe: McpProbeState): void {
    this.patch({ probes: { ...this.snapshot.probes, [name]: probe } })
  }

  private unavailableResult(): McpActionResult {
    const result: McpActionResult = {
      ok: false,
      kind: 'unavailable',
      message: 'The official connectors service is unavailable; enable the official Connectors plugin and retry.',
    }
    this.patch({ failure: { kind: 'error', message: result.message } })
    return result
  }

  private detachConnectors(): void {
    this.connectors = undefined
    this.connectorsEpoch++
    const stream = this.connectorsStream
    this.connectorsStream = undefined
    if (stream !== undefined) {
      void stream.dispose().catch(() => undefined)
    }
    for (const controller of this.probing.values()) controller.abort()
    this.probing.clear()
    this.patch({
      connectorsAttached: false,
      status: 'idle',
      revision: '',
      servers: [],
      probes: {},
      streamError: undefined,
    })
    if (this.wanted) this.patch({ status: 'unavailable' })
  }

  private detachManager(): void {
    this.manager = undefined
    this.runtimeEpoch++
    const stream = this.runtimeStream
    this.runtimeStream = undefined
    if (stream !== undefined) {
      void stream.dispose().catch(() => undefined)
    }
    for (const controller of this.probing.values()) controller.abort()
    this.probing.clear()
    this.patch({
      managerAttached: false,
      runtime: [],
      runtimeStatus: 'unavailable',
      runtimeError: undefined,
      restarting: undefined,
      probes: {},
    })
  }

  private makeStream<T>(name: string, open: (signal: AbortSignal) => AsyncIterable<T>): McpRemoteStream<T> {
    const options = {
      name,
      open,
      ended: () => new Error(`${name} stream ended`),
    }
    const source = this.streamSource
    if (source !== undefined && typeof source.$stream === 'function') {
      try {
        return source.$stream<T>(options)
      } catch {
        // Fall through to the minimal stream when the gateway has no answer channel.
      }
    }
    return fallbackStream(options)
  }

  private followConnectors(): void {
    const connectors = this.connectors
    if (!connectors || this.disposed) return
    const epoch = ++this.connectorsEpoch
    const previous = this.connectorsStream
    if (previous !== undefined) {
      void previous.dispose().catch(() => undefined)
    }
    this.connectorsStream = undefined
    this.patch({ status: 'loading', streamError: undefined })
    let stream: McpRemoteStream<McpCustomServersList>
    try {
      stream = this.makeStream<McpCustomServersList>('Custom MCP servers', (signal) => connectors.watchServers(signal))
    } catch (error) {
      if (epoch === this.connectorsEpoch) this.patch({ status: 'error', streamError: messageOf(error) })
      return
    }
    this.connectorsStream = stream
    void this.observeConnectors(stream, epoch)
  }

  private async observeConnectors(stream: McpRemoteStream<McpCustomServersList>, epoch: number): Promise<void> {
    try {
      for await (const item of stream) {
        if (this.disposed || epoch !== this.connectorsEpoch) return
        const list = item.value
        if (list.available) {
          this.patch({ status: 'ready', revision: list.revision, servers: list.servers, streamError: undefined })
        } else {
          this.patch({ status: 'unavailable', revision: '', servers: [], streamError: undefined })
        }
        item.accept()
      }
      if (!this.disposed && epoch === this.connectorsEpoch) {
        this.patch({ status: 'error', streamError: 'Custom MCP servers stream ended' })
      }
    } catch (error) {
      if (this.disposed || epoch !== this.connectorsEpoch) return
      this.patch({ status: 'error', streamError: messageOf(error) })
    }
  }

  private followRuntime(): void {
    const manager = this.manager
    if (!manager || this.disposed) return
    const epoch = ++this.runtimeEpoch
    const previous = this.runtimeStream
    if (previous !== undefined) {
      void previous.dispose().catch(() => undefined)
    }
    this.runtimeStream = undefined
    this.patch({ runtimeStatus: 'loading', runtimeError: undefined })
    let stream: McpRemoteStream<readonly McpManagedServerView[]>
    try {
      stream = this.makeStream<readonly McpManagedServerView[]>('MCP runtime', (signal) => manager.watch(signal))
    } catch (error) {
      if (epoch === this.runtimeEpoch) this.patch({ runtimeStatus: 'error', runtimeError: messageOf(error) })
      return
    }
    this.runtimeStream = stream
    void this.observeRuntime(stream, epoch)
  }

  private async observeRuntime(stream: McpRemoteStream<readonly McpManagedServerView[]>, epoch: number): Promise<void> {
    try {
      for await (const item of stream) {
        if (this.disposed || epoch !== this.runtimeEpoch) return
        this.patch({ runtimeStatus: 'ready', runtime: item.value, runtimeError: undefined })
        item.accept()
      }
      if (!this.disposed && epoch === this.runtimeEpoch) {
        this.patch({ runtimeStatus: 'error', runtimeError: 'MCP runtime stream ended' })
      }
    } catch (error) {
      if (this.disposed || epoch !== this.runtimeEpoch) return
      this.patch({ runtimeStatus: 'error', runtimeError: messageOf(error) })
    }
  }

  private async callConnectors<T>(call: () => Promise<McpRemoteResult<T>>): Promise<McpActionResult> {
    try {
      const answer = await call()
      return this.normalizeAnswer(answer)
    } catch (error) {
      return this.failFromThrown(error)
    }
  }

  private async callManager<T>(call: () => Promise<McpRemoteResult<T>>): Promise<McpActionResult> {
    try {
      const answer = await call()
      return this.normalizeAnswer(answer)
    } catch (error) {
      return this.failFromThrown(error)
    }
  }

  private normalizeAnswer<T>(answer: McpRemoteResult<T>): McpActionResult {
    if (answer.ok) return { ok: true }
    const conflict = answer.error.code === 'connectors/conflict'
    const kind: McpSyncFailure['kind'] = conflict ? 'conflict' : 'refused'
    if (!this.disposed) {
      this.patch({ failure: { kind, message: answer.error.message } })
      if (conflict) this.restartList()
    }
    return { ok: false, kind, message: answer.error.message }
  }

  private failFromThrown(error: unknown): McpActionResult {
    const conflict = codeOf(error) === 'connectors/conflict'
    const message = messageOf(error)
    if (!this.disposed) {
      this.patch({ failure: { kind: conflict ? 'conflict' : 'error', message } })
      if (conflict) this.restartList()
    }
    return { ok: false, kind: conflict ? 'conflict' : 'error', message }
  }

  private restartList(): void {
    if (this.snapshot.status === 'loading' || this.snapshot.status === 'idle') return
    try {
      this.connectorsStream?.restart()
    } catch {
      this.followConnectors()
    }
  }

}
