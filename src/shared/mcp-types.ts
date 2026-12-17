/**
 * Types shared by the MCP half of the panel.
 *
 * The MCP module manages **custom** MCP servers only: an official connector is
 * registered by its own Host row and never has a definition here, so nothing in
 * this file describes one. A custom server declared in the profile composition
 * (through the official MCP manager's server row or its `servers` dictionary)
 * is still a user custom server; it is listed read-only with `source: 'profile'`
 * because the profile composition owns its writes.
 *
 * Two layers decide whether a server reaches the model, and they mirror the
 * skill module exactly:
 *
 * - the **global layer** is the definition's own `enabled` flag;
 * - the **workspace layer** is an override recorded against one workspace.
 *
 * The two are resolved the same way `resolveEnablement` resolves a skill, which
 * is what makes the panel feel like the same product rather than a second one.
 *
 * @module dsh-plugin-manager/shared/mcp-types
 */

/** Which layer a definition belongs to. */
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
   * of the literal keeps a secret out of this plugin's document.
   */
  readonly secret?: boolean
}

/**
 * The connection definition of one server.
 *
 * Fields are optional by transport rather than unioned: the store keeps whatever
 * the user typed for the other transport so switching back and forth does not
 * silently discard a half-filled form.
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

/**
 * One stored definition, before enablement is layered on.
 *
 * `workspaceRoot` is canonical (see `canonicalWorkspaceRoot`) so two spellings of
 * the same directory address the same definition.
 */
export interface McpServerRecord {
  /** The `serverName`: the tool namespace, `mcp__<name>__<tool>`. */
  readonly name: string
  readonly definition: McpDefinition
  readonly description: string
  readonly scope: McpScope
  /** Canonical workspace path for a workspace definition; null for a global one. */
  readonly workspaceRoot: string | null
  /** The global layer: whether this definition is mounted at all. */
  readonly enabled: boolean
  readonly createdAt: number
  readonly updatedAt: number
}

/**
 * How a server is doing at runtime.
 *
 * Mirrors `McpConnectionStatus`, collapsed to what the panel shows. A server that
 * is not mounted (because its definition is off) reports `disabled` rather than a
 * connection state, which is why this is not simply the harness type.
 */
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
  /** How many tools the server currently offers. */
  readonly toolCount: number
  /** The last error the connection reported, when it has one. */
  readonly lastError: string | null
  /** The public tool names the server offers right now. */
  readonly tools: readonly string[]
}

/** Why a row reports a problem, as a translation key. */
export type McpDisabledReason =
  /** The server is on but its connection failed. */
  | 'failed'
  /** This workspace's configuration is paused awaiting a restore answer. */
  | 'paused'
  /** This composition has no MCP client host, so nothing here can run. */
  | 'unsupported'
  | null

/** One definition plus both enablement layers, as the browser consumes it. */
export interface McpRow {
  readonly name: string
  readonly description: string
  readonly definition: McpDefinition
  /**
   * Where the definition comes from.
   *
   * `own` rows are stored in this plugin's `mcp.json` and fully managed here.
   * `profile` rows are user-authored custom servers declared in the profile
   * composition (the official MCP manager's server rows or `servers` dictionary),
   * not official connector components. That composition owns their writes, so
   * this panel shows them read-only. An official connector itself is registered
   * by its own Host row at runtime and is never listed here.
   * Absent means `own` so older payloads keep working.
   */
  readonly source?: 'own' | 'profile'
  readonly scope: McpScope
  readonly workspaceRoot: string | null
  /** The global layer: the definition's own switch. */
  readonly globalEnabled: boolean
  /** The workspace layer for the workspace being viewed. */
  readonly override: 'default' | 'enabled' | 'disabled'
  /** What the model actually gets in this workspace. */
  readonly effectiveEnabled: boolean
  readonly runtime: McpRuntimeInfo
  readonly reason: McpDisabledReason
  /**
   * The definition exists but this workspace's configuration is paused, waiting
   * for a restore answer. Nothing here takes effect until that is answered.
   */
  readonly paused: boolean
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
  /** False when the runtime service is missing, so nothing can be mounted. */
  readonly available: boolean
  readonly workspace: string
  readonly workspaces: readonly import('./types.js').WorkspaceEntry[]
  readonly stats: McpStats
  readonly groups: readonly McpGroup[]
  readonly warnings: readonly string[]
  /** The same pending restore question the skills tab shows for this workspace. */
  readonly restorable: import('./types.js').RestorableInfo | null
}

/** `POST /mcp/save` request: create when `original` is absent, else update. */
export interface McpSaveBody {
  /** The previous name, when renaming an existing definition. */
  readonly original?: string
  readonly name: string
  readonly description: string
  readonly definition: McpDefinition
  readonly scope: McpScope
  /** Required for a workspace definition. */
  readonly workspace?: string
}

/** `POST /mcp/probe` request: test one definition without saving it. */
export interface McpProbeBody {
  readonly definition: McpDefinition
  /** The name the definition would use; needed because the probe reports it. */
  readonly name: string
}

/** `POST /mcp/probe` response. */
export interface McpProbePayload {
  readonly ok: boolean
  /** The stage that failed, when one did. */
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
