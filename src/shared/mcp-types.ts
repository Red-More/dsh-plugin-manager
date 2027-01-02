/**
 * Shared contract types for the self-owned MCP module.
 *
 * The plugin keeps its own repository of MCP server definitions and enables
 * them through two config files:
 *
 * - `<plugin state dir>/mcp.json` — global enablement. Its presence means every
 *   repository server is enabled for every workspace; deleting it disables all
 *   of them globally.
 * - `<workspace>/.agent/mcp.json` — workspace enablement. Its `mcpServers`
 *   entries enable those servers in that workspace only.
 *
 * A server is effective in a workspace when it is globally enabled OR listed in
 * that workspace's config file (union semantics). There is no hidden-server
 * list and no dependency on the official Connectors / MCP manager services.
 *
 * @module dsh-plugin-manager/shared/mcp-types
 */

/** Which layer a row is listed under in the panel. */
export type McpScope = 'global' | 'workspace'

/** The two transports the harness understands. */
export type McpTransport = 'stdio' | 'streamable-http'

/** One key/value row of a definition, as the form edits it. */
export interface McpKeyValue {
  readonly key: string
  readonly value: string
  /**
   * The value is a credential reference rather than a literal.
   *
   * The harness spells a reference `${credential:REF}`; storing the flag instead
   * of the literal keeps a secret out of the plugin's documents.
   */
  readonly secret?: boolean
}

/**
 * The connection definition of one server.
 *
 * Fields are optional by transport rather than unioned: the store keeps whatever
 * the user typed so switching transports does not silently discard fields.
 */
export interface McpDefinition {
  readonly transport: McpTransport
  /** `stdio`: the executable to spawn. */
  readonly command?: string
  /** `stdio`: its arguments, in order. */
  readonly args?: readonly string[]
  /** `stdio`: environment variables. */
  readonly env?: readonly McpKeyValue[]
  /** `stdio`: the working directory; empty means the host's own. */
  readonly cwd?: string
  /** `streamable-http`: the endpoint. */
  readonly url?: string
  /** `streamable-http`: request headers. */
  readonly headers?: readonly McpKeyValue[]
  /** `streamable-http`: how the request authenticates. */
  readonly auth?: McpAuthMode
  /** `streamable-http` with `token` auth: the credential reference holding it. */
  readonly tokenRef?: string
  /** `streamable-http` with `oauth` auth: the client id, when the server needs one. */
  readonly clientId?: string
  /** `streamable-http` with `oauth` auth: the requested scope. */
  readonly scope?: string
  /** How the harness lists tools: all eagerly, or behind a loader. */
  readonly toolLoading?: McpToolLoading
}

/** How a streamable-http server authenticates. */
export type McpAuthMode = 'none' | 'token' | 'oauth'

/** The two tool-loading policies the harness offers. */
export type McpToolLoading = 'eager' | 'on-demand'

/** One definition stored in the plugin's own repository. */
export interface McpServerRecord {
  /** The `serverName`: the tool namespace, `mcp__<name>__<tool>`. */
  readonly name: string
  readonly definition: McpDefinition
  readonly description: string
  readonly createdAt: number
  readonly updatedAt: number
}

/** One server found in an `mcpServers` config file. */
export interface McpConfigEntry {
  readonly name: string
  readonly definition: McpDefinition
}

/** One parsed config file (`mcp.json` / `.agent/mcp.json`). */
export interface McpConfigSnapshot {
  readonly exists: boolean
  readonly servers: Readonly<Record<string, McpDefinition>>
  readonly warnings: readonly string[]
  readonly error: string | null
}

/** How a server is doing at runtime. */
export type McpRuntimeState =
  | 'disabled'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'failed'
  | 'waiting'
  | 'unknown'

/** A live connection summary for one server. */
export interface McpRuntimeInfo {
  readonly state: McpRuntimeState
  readonly toolCount: number
  readonly lastError: string | null
  readonly tools: readonly string[]
}

/** Why a row reports a problem, as a translation key suffix. */
export type McpDisabledReason =
  | 'failed'
  | 'unsupported'
  | null

/** One definition plus the file-driven enablement layers, as the browser consumes it. */
export interface McpRow {
  readonly name: string
  readonly description: string
  readonly definition: McpDefinition
  /**
   * `repo` rows live in the plugin's repository and can be globally enabled.
   * `workspace` rows exist only in the current workspace's `.agent/mcp.json`.
   */
  readonly source: 'repo' | 'workspace'
  /** The group the row is listed under. */
  readonly scope: McpScope
  /** The workspace a workspace-only row came from; null for repository rows. */
  readonly workspaceRoot: string | null
  /** The global config file exists (all repository servers are globally enabled). */
  readonly globalEnabled: boolean
  /** The server is listed in this workspace's `.agent/mcp.json`. */
  readonly workspaceEnabled: boolean
  /** Kept for the shared split-button helpers: `enabled` when listed in this workspace. */
  readonly override: 'default' | 'enabled' | 'disabled'
  /** Whether the model gets this server in the workspace in view (union of both layers). */
  readonly effectiveEnabled: boolean
  readonly runtime: McpRuntimeInfo
  readonly reason: McpDisabledReason
  /** Kept false: the config-file layer has no restore-pause state. */
  readonly paused?: boolean
}

/** One group in the MCP catalog. */
export interface McpGroup {
  readonly scope: McpScope
  readonly label: { readonly zh: string; readonly en: string }
  readonly servers: readonly McpRow[]
}

/** Counters shown in the MCP header. */
export interface McpStats {
  readonly total: number
  readonly enabled: number
  readonly disabled: number
}

/** `GET /mcp/list` response. */
export interface McpListPayload {
  /** Whether the plugin can mount servers in this composition. */
  readonly available: boolean
  readonly workspace: string
  readonly workspaces: readonly import('./types.js').WorkspaceEntry[]
  readonly stats: McpStats
  readonly groups: readonly McpGroup[]
  readonly warnings: readonly string[]
  /** Whether the global config file exists. */
  readonly globalEnabled: boolean
  /** Whether this workspace's config file exists with at least one entry. */
  readonly workspaceEnabled: boolean
  readonly profile: McpPathsPayload
}

/** File paths and existence flags the panel can show. */
export interface McpPathsPayload {
  readonly repoFile: string
  readonly globalFile: string
  readonly globalFileExists: boolean
  readonly workspaceFile: string
  readonly workspaceFileExists: boolean
  readonly workspaceEntryCount: number
}

/** `POST /mcp/save` request: create when `original` is absent, else update. */
export interface McpSaveBody {
  /** The previous name, when renaming an existing definition. */
  readonly original?: string
  readonly name: string
  readonly description: string
  readonly definition: McpDefinition
  /**
   * Repository rows are the normal case. `workspace` saves only into the
   * workspace's `.agent/mcp.json` (for a workspace-only server).
   */
  readonly scope?: McpScope
  readonly workspace?: string
}

/** `POST /mcp/probe` request: test one definition without saving it. */
export interface McpProbeBody {
  readonly definition: McpDefinition
  readonly name: string
}

/** `POST /mcp/probe` response. */
export interface McpProbePayload {
  readonly ok: boolean
  readonly stage: 'validate' | 'connect' | 'list' | null
  readonly message: string
  readonly durationMs: number
  readonly toolNames: readonly string[]
  readonly truncated: boolean
  readonly serverInfo: { readonly name: string; readonly version: string } | null
}

/** What the runtime needs to know about one definition to mount it. */
export interface McpMountSpec {
  readonly name: string
  readonly definition: McpDefinition
}

/** How a workspace's config file changed. */
export interface McpWorkspaceChangeResult {
  readonly ok: true
  readonly workspace: string
  readonly name: string
  readonly enabled: boolean
  readonly fileExists: boolean
  readonly entries: number
}

/** `GET /mcp/config?workspace=` response: the raw config-file view. */
export interface McpConfigPayload {
  readonly workspace: string
  readonly repoFile: string
  readonly globalFile: string
  readonly workspaceFile: string
  readonly repository: readonly McpServerRecord[]
  readonly global: McpConfigSnapshot & { readonly path: string }
  readonly workspaceConfig: McpConfigSnapshot & { readonly path: string }
}

/** Why the host cannot enforce the workspace layer in sessions. */
export type McpEnforcementReason =
  | 'not-loaded'
  | 'no-tools'
  | 'no-working-directory'
  | 'no-events'
  | 'unsupported'

/** Whether the host can enforce the workspace layer right now. */
export interface McpEnforcementStatus {
  readonly available: boolean
  readonly reason: McpEnforcementReason | null
  /** Call blocking works but tools cannot be enumerated for visibility masks. */
  readonly visibilityDegraded?: boolean | undefined
}
