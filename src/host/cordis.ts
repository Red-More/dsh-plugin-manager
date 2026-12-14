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
  readonly path: string
  readonly title: string
  /**
   * The registry's stable id for this workspace.
   *
   * Deleting and re-creating a workspace at the same path yields a new id, which
   * is the only reliable way to notice that a path was re-added rather than never
   * removed: a reconciliation pass that only ever sees the final state cannot
   * distinguish the two.
   */
  readonly id?: string | undefined
}

/** The workspace registry service (`ctx.workspaceRegistry`). */
export interface WorkspaceRegistryService {
  list(): readonly WorkspaceRecordLike[]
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
  readonly name?: string | undefined
  readonly config?: { readonly customSkillDirs?: unknown } | undefined
}

/** The Cordis loader service (`ctx.loader`). */
export interface LoaderService {
  entries(): readonly LoaderEntryLike[]
}

/** The subset of the Cordis context this plugin consumes. */
export interface HostContext {
  readonly skills: SkillsService
  readonly webServer: WebServerService
  readonly workspaceRegistry?: WorkspaceRegistryService | undefined
  readonly sessions?: SessionsService | undefined
  readonly logger?: { warn(...args: unknown[]): void } | undefined
  effect(body: () => () => void, label?: string): () => void
  get(name: string, strict?: boolean): unknown
  emit(event: string, ...args: unknown[]): unknown
  /**
   * Subscribe to one Cordis event.
   *
   * Optional because a minimal test composition may not implement it; the
   * disposer is returned the way Cordis' `on` does.
   */
  on?(event: string, listener: (...args: unknown[]) => void): () => void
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
