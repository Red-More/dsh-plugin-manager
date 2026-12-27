/**
 * Host entry point: narrow types for the Cordis context this plugin uses.
 *
 * The plugin only touches a handful of services, and naming them here keeps the
 * rest of the Host code free of `any` while staying honest about the fact that
 * these are runtime lookups the harness does not export types for.
 *
 * @module dsh-plugin-manager/host/cordis
 */

/** A skill provider registered with the registry. */
export interface RegisteredSkillProvider {
  readonly name: string
  list(options: { readonly cwd?: string; readonly signal?: AbortSignal }): Promise<readonly unknown[]>
  get(candidate: unknown, options: { readonly cwd?: string; readonly signal?: AbortSignal }): Promise<unknown>
}

/** The registration control handed to a provider factory. */
export interface ProviderControl {
  readonly signal: AbortSignal
  readonly invalidate: () => void
}

/** One skill summary the registry returns. */
export interface RegistrySkillSummary {
  readonly name: string
  readonly description: string
  readonly whenToUse?: string | undefined
  readonly path?: string | undefined
  readonly provider: string
  readonly source: string
  readonly invocation: { readonly modelInvocable: boolean; readonly userInvocable: boolean }
  readonly resourceBase?:
    | { readonly kind: 'directory'; readonly path: string }
    | { readonly kind: 'url'; readonly url: string }
    | { readonly kind: 'opaque'; readonly description: string }
    | undefined
}

/** The skill registry service (`ctx.skills`). */
export interface SkillsService {
  registerProvider(create: (control: ProviderControl) => RegisteredSkillProvider): () => void
  snapshot(options: { readonly cwd?: string }): Promise<{
    readonly skills: readonly RegistrySkillSummary[]
    readonly complete: boolean
  }>
}

/** One registered HTTP route. */
export interface WebServerRoute {
  readonly kind: 'exact' | 'prefix'
  readonly path: string
  readonly auth: 'anonymous'
  handler(request: import('node:http').IncomingMessage, response: import('node:http').ServerResponse): Promise<void>
}

/** The HTTP server service (`ctx.webServer`). */
export interface WebServerService {
  register(route: WebServerRoute): () => void
}

/** A workspace record from the registry. */
export interface WorkspaceRecordLike {
  /**
   * The workspace's stable id.
   *
   * Deleting and re-creating a workspace at the same path yields a new id, which
   * is the only reliable way to notice that a path was re-added rather than never
   * removed: a reconciliation pass that only ever sees the final state cannot
   * distinguish the two.
   */
  readonly id?: string | undefined
  readonly title: string
  /**
   * The environment the workspace owns and its new Sessions start in.
   *
   * Since DSH 0.4.0 a workspace no longer stores a directory: `Workspace.path` is
   * gone and the main directory is read from the environment store below.
   */
  readonly defaultEnvironmentId?: string | undefined
}

/** The environment store (`ctx.workspaceRegistry.environments`). */
export interface WorkspaceEnvironmentStoreLike {
  /**
   * Read the main directory of an environment.
   * @throws when no environment record has the id.
   */
  mainDirectory(id: string): string
}

/** The workspace registry service (`ctx.workspaceRegistry`). */
export interface WorkspaceRegistryService {
  list(): readonly WorkspaceRecordLike[]
  readonly environments?: WorkspaceEnvironmentStoreLike | undefined
}

/** A live session, only the part this plugin reads. */
export interface SessionLike {
  readonly header?:
    | {
        readonly cwd?: string | undefined
        /** Unix epoch milliseconds the session was created at. */
        readonly createdAt?: number | undefined
      }
    | undefined
}

/** The session store service (`ctx.sessions`). */
export interface SessionsService {
  list(): readonly SessionLike[]
}

/** A loader entry, for reading another row's config. */
export interface LoaderEntryLike {
  readonly id?: string | undefined
  readonly name?: string | undefined
  readonly disabled?: boolean | undefined
  readonly config?: Record<string, unknown> | undefined
  readonly options?: {
    readonly id?: string | undefined
    readonly name?: string | undefined
    readonly config?: unknown
    readonly disabled?: unknown
  } | undefined
}

/** The Cordis loader service (`ctx.loader`). */
export interface LoaderService {
  entries(): Iterable<LoaderEntryLike>
}

/** One row from the configuration editor's `configuration()` read. */
export interface ConfigEditorRowLike {
  readonly entry: LoaderEntryLike
}

/** The configuration editor (`ctx.configEditor`), read for profile rows. */
export interface ConfigEditorService {
  configuration(): readonly ConfigEditorRowLike[]
}

/** One mounted MCP server instance, as the client host hands it back. */
export interface McpServerInstanceLike {
  readonly ready: Promise<unknown>
  dispose(): Promise<unknown>
}

/**
 * The MCP client host (`ctx.mcpClientHost`).
 *
 * It is a process-wide singleton owned by the official MCP row, so this plugin
 * reuses it rather than creating one: a second host would collide on the
 * `serverName` namespace, which is global. `validate` refuses a config an instance
 * would refuse at startup, which is what makes a bad definition a reported row
 * error instead of a thrown mount.
 */
export interface McpClientHostService {
  validate(input: unknown, path: readonly string[]): unknown
  mount(config: unknown): McpServerInstanceLike
  probe(config: unknown, options?: Record<string, unknown>): Promise<unknown>
}

/** One server view from the official MCP manager (`ctx.mcpManager.list()`). */
export interface McpManagedServerViewLike {
  readonly name: string
  readonly configured?: boolean | undefined
  readonly status?: unknown
}

/**
 * The official MCP manager (`ctx.mcpManager`).
 *
 * This plugin does not mount through it; it only reads the manager's live
 * status for servers the user configured in the official plugin, so the MCP
 * tab can report the same connection state the official Connectors page does.
 */
export interface McpManagerService {
  list(): readonly McpManagedServerViewLike[]
}

/** One tool the registry can list. */
export interface ToolEntryLike {
  readonly name: string
}

/**
 * The tool registry (`ctx.tools`).
 *
 * `getAll` without a scope lists the global layer, which is where a mounted MCP
 * server registers. `restrict` is only legal on a scoped context (an agent), and
 * is what makes the workspace layer a real visibility boundary rather than a call
 * -time refusal.
 */
export interface ToolsService {
  getAll(scope?: object): readonly ToolEntryLike[]
  /** Register one tool in this context's scope; absence means no tool registration. */
  register?(tool: unknown): () => void
  restrict?(filter: { readonly allow?: readonly string[]; readonly deny?: readonly string[] }): () => void
  guard?(
    guard: (exec: {
      readonly name: string
      readonly agent?: { readonly id: unknown } | undefined
    }) => string | undefined,
  ): () => void
}

/** One live agent, narrowed to what the MCP runtime reads. */
export interface AgentLike {
  readonly id: unknown
  readonly session?: { readonly header?: { readonly cwd?: string } | undefined } | undefined
  readonly ctx?: { readonly tools?: ToolsService | undefined } | undefined
}

/** The agent service (`ctx.agents`). */
export interface AgentsService {
  list(): readonly AgentLike[]
  get(id: unknown): AgentLike | undefined
}

/** The working-directory service (`ctx.workingDirectory`). */
export interface WorkingDirectoryService {
  get(session: unknown): string
}

/** One live agent as the rules module sees it. */
export interface RuleAgentLike {
  readonly session: { readonly header?: { readonly cwd?: string | undefined } | undefined }
}

/** The subset of the Cordis context this plugin consumes. */
export interface HostContext {
  readonly skills: SkillsService
  readonly webServer: WebServerService
  readonly workspaceRegistry?: WorkspaceRegistryService | undefined
  readonly sessions?: SessionsService | undefined
  /** Live agents, for per-agent registrations. */
  readonly agents?: AgentsService | undefined
  readonly logger?: { warn(...args: unknown[]): void } | undefined
  effect(body: () => () => void, label?: string): () => void
  get(name: string, strict?: boolean): unknown
  emit(event: string, ...args: unknown[]): unknown
  /**
   * Subscribe to one Cordis event.
   *
   * Optional because a minimal test composition may not implement it; the
   * disposer is returned the way Cordis' `on` does.
   * `prepend` runs the listener before the ones registered earlier, which is how
   * a context that must be applied to every admitted step stays independent of
   * plugin load order.
   */
  on?(event: string, listener: (...args: unknown[]) => void, options?: { prepend?: boolean }): () => void
  /**
   * Run a callback once every named service is available.
   *
   * This is `ctx.plugin({ inject, apply })` shortened. Optional because a
   * minimal test composition need not implement it; a plugin row that requires
   * it already declares `inject` on the module.
   */
  inject?(deps: readonly string[], apply: (context: HostContext) => void): unknown
}

/** Read the loader service when it is mounted. */
export function getLoader(context: HostContext): LoaderService | undefined {
  try {
    const loader = context.get('loader', false)
    if (typeof loader === 'object' && loader !== null && typeof (loader as LoaderService).entries === 'function') {
      return loader as LoaderService
    }
  } catch {
    // A composition without the loader simply has no extra rows to read.
  }
  return undefined
}

/** Read the configuration editor when it is mounted. */
export function getConfigEditor(context: HostContext): ConfigEditorService | undefined {
  return optionalService<ConfigEditorService>(context, 'configEditor', (service) => {
    return typeof (service as Partial<ConfigEditorService>).configuration === 'function'
  })
}

/** Look one optional service up, tolerating a composition that lacks it. */
export function optionalService<T>(context: HostContext, name: string, probe: (value: object) => boolean): T | undefined {
  try {
    const service = context.get(name, false)
    if (typeof service === 'object' && service !== null && probe(service)) return service as T
  } catch {
    // An absent service is a composition choice, not an error.
  }
  return undefined
}

/**
 * The system prompt service (`ctx.systemPrompt`), read for its runtime-context
 * API only.
 *
 * This plugin never registers a prompt section: a section would extend the
 * official system prompt, and the catalog of user-authored roles is injected
 * context, not an instruction. `context()` is the harness-owned path that
 * frames a contribution in `<system-reminder>`.
 */
export interface PromptAgentFace {
  readonly session: { readonly header: { readonly delegationDepth?: number } }
}

/** The parts of the assembly context a runtime context may read. */
export interface PromptAssemblyContext {
  readonly agent?: PromptAgentFace | undefined
  readonly session?: unknown
}

/** One runtime-context registration, as the host registry accepts it. */
export interface PromptContextRegistration {
  readonly name: string
  readonly order: number
  readonly text: string | ((context: PromptAssemblyContext) => string)
  readonly interpolate?: boolean
  readonly required?: boolean
}

export interface SystemPromptService {
  context(context: PromptContextRegistration): () => void
  getContextOrder(name: string): number
}

/** Read the system prompt service when it is mounted, for its context API. */
export function getSystemPrompt(context: HostContext): SystemPromptService | undefined {
  return optionalService<SystemPromptService>(context, 'systemPrompt', (service) => {
    const face = service as Partial<SystemPromptService>
    return typeof face.context === 'function' && typeof face.getContextOrder === 'function'
  })
}

/** Read the MCP client host when it is mounted. */
export function getMcpClientHost(context: HostContext): McpClientHostService | undefined {
  return optionalService<McpClientHostService>(context, 'mcpClientHost', (service) => {
    const face = service as Partial<McpClientHostService>
    return typeof face.mount === 'function' && typeof face.validate === 'function'
  })
}

/** Read the official MCP manager when it is mounted. */
export function getMcpManager(context: HostContext): McpManagerService | undefined {
  return optionalService<McpManagerService>(context, 'mcpManager', (service) => {
    return typeof (service as Partial<McpManagerService>).list === 'function'
  })
}

/** Read the tool registry when it is mounted. */
export function getTools(context: HostContext): ToolsService | undefined {
  return optionalService<ToolsService>(context, 'tools', (service) => {
    return typeof (service as Partial<ToolsService>).getAll === 'function'
  })
}

/** Read the agent service when it is mounted. */
export function getAgents(context: HostContext): AgentsService | undefined {
  return optionalService<AgentsService>(context, 'agents', (service) => {
    return typeof (service as Partial<AgentsService>).list === 'function'
  })
}

/** Read the working-directory service when it is mounted. */
export function getWorkingDirectory(context: HostContext): WorkingDirectoryService | undefined {
  return optionalService<WorkingDirectoryService>(context, 'workingDirectory', (service) => {
    return typeof (service as Partial<WorkingDirectoryService>).get === 'function'
  })
}
