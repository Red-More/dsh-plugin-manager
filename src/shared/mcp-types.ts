/**
 * Contract types for the MCP half of the panel.
 *
 * The official Connectors bundle owns custom MCP servers: its `connectors`
 * Remote streams the server rows and is the only write path, and the official
 * MCP manager streams the runtime status and answers connection probes and
 * restarts. This module mirrors the parts of those official contracts the
 * browser half uses, locally, so the plugin has no build-time dependency on the
 * official packages and can still type-check against the shapes it calls.
 *
 * The JSON document a user edits is the official server row config: the entry
 * of one `@deepseek-ai/dsh-mcp-manager/server` row, including `serverName` and
 * excluding `enabled` (a row is switched on and off through the plugin manager,
 * not through its config).
 *
 * @module dsh-plugin-manager/shared/mcp-types
 */

import type { OverrideValue, RestorableInfo } from './types.js'

/** A JSON value as the official config records carry it. */
export type McpJsonValue =
  | string
  | number
  | boolean
  | null
  | readonly McpJsonValue[]
  | { readonly [key: string]: McpJsonValue }

/** One server row's config, as the official `CustomServerView.raw` exposes it. */
export type McpRawEntry = Readonly<Record<string, McpJsonValue>>

/** How the manager reaches a server. */
export type McpTransport = 'stdio' | 'streamable-http'

/** How a remote server authenticates. */
export type McpAuthKind = 'none' | 'token' | 'oauth'

/** One header or environment row of a draft; a secret row keeps its stored reference. */
export interface McpDraftRow {
  readonly key: string
  readonly value: string
  readonly secret: boolean
  readonly ref?: string | undefined
}

/** Every field the official form edits. */
export interface McpServerDraft {
  readonly name: string
  readonly transport: McpTransport
  readonly url: string
  readonly headers: readonly McpDraftRow[]
  readonly command: string
  readonly args: readonly string[]
  readonly env: readonly McpDraftRow[]
  readonly cwd: string
  readonly auth: McpAuthKind
  readonly token: string
  readonly tokenRef?: string | undefined
  readonly clientId: string
  readonly scope: string
}

/** A reason the official form refuses a draft. */
export type McpDraftProblem =
  | 'name-invalid'
  | 'name-taken'
  | 'url-invalid'
  | 'command-missing'
  | 'token-missing'
  | 'row-key-missing'
  | 'row-key-duplicate'
  | 'row-key-reserved'
  | 'row-secret-missing'
  | 'authorization-header'
  | 'name-oauth'

/** The entry to write plus the secret values to store under the references it uses. */
export interface McpDraftEntry {
  readonly entry: McpRawEntry
  readonly secrets: readonly { readonly ref: string; readonly value: string }[]
}

/** Whether one custom server row runs. */
export type McpCustomServerStatus =
  | { readonly state: 'on' | 'off' }
  | { readonly state: 'failed'; readonly error: string }

/** One custom MCP server row of the profile, as the official stream lists it. */
export type McpCustomServerView = McpCustomServerStatus & {
  /** The row id, which names the row in a change. */
  readonly id: string
  /** The server name, or the row id when the config carries no `serverName` string. */
  readonly name: string
  /**
   * The row's config, or undefined when the official form cannot edit it: no
   * `serverName` string, an unknown transport, or a `!!js` expression.
   */
  readonly raw?: McpRawEntry | undefined
  /** Whether a layer other than the profile patch adds the row (editable, not removable). */
  readonly inherited: boolean
}

/** The list the official `connectors` stream delivers. */
export type McpCustomServersList =
  | { readonly available: false }
  | {
    readonly available: true
    /** A digest of the listed rows, which a change must name. */
    readonly revision: string
    readonly servers: readonly McpCustomServerView[]
  }

/** Whether a saved server's connection is live. */
export type McpConnectionStatus =
  | { readonly state: 'closed'; readonly result: { readonly closeConfirmed: boolean; readonly cleanupError?: string | undefined } }
  | { readonly state: 'waiting-credentials'; readonly lastError: string }
  | {
    readonly state: 'waiting-authorization'
    readonly reason: 'expired' | 'missing' | 'rejected' | 'binding' | 'scope'
    readonly lastError: string
  }
  | { readonly state: 'connecting'; readonly attempt: number }
  | { readonly state: 'connected'; readonly toolCount: number; readonly connectedAt: number }
  | {
    readonly state: 'reconnecting'
    readonly attempt: number
    readonly maxAttempts: number
    readonly nextRetryAtMs: number
    readonly lastError: string
  }
  | {
    readonly state: 'failed'
    readonly reason: 'gave-up' | 'reconnect-disabled' | 'unclosed-generation'
    readonly lastError?: string | undefined
  }

/** The manager-owned conditions on top of a connection status. */
export type McpManagedServerStatus =
  | McpConnectionStatus
  | { readonly state: 'disabled' }
  | { readonly state: 'failed'; readonly reason: 'load'; readonly lastError: string }
  | {
    readonly state: 'failed'
    readonly reason: 'cleanup'
    readonly result: { readonly closeConfirmed: boolean; readonly cleanupError?: string | undefined }
  }

/** The latest explicit OAuth authorization attempt of one server. */
export interface McpAuthorizationAttempt {
  readonly id: string
  readonly phase: 'failed' | 'starting' | 'cancelled' | 'waiting-browser' | 'exchanging' | 'committing' | 'authorized'
  readonly authorizationUrl?: string | undefined
  readonly lastError?: string | undefined
}

/** One managed server as the official MCP manager lists it. */
export interface McpManagedServerView {
  readonly name: string
  readonly configured: boolean
  readonly status: McpManagedServerStatus
  readonly authorization?: McpAuthorizationAttempt | undefined
}

/** The outcome of probing one server. */
export type McpProbeResult =
  | {
    readonly ok: true
    readonly serverInfo?: { readonly name: string; readonly version: string } | undefined
    readonly toolNames: readonly string[]
    readonly truncated: boolean
    readonly durationMs: number
    readonly closeConfirmed: boolean
    readonly cleanupError?: string | undefined
  }
  | {
    readonly ok: false
    readonly stage: 'connect' | 'list'
    readonly message: string
    readonly durationMs: number
    readonly closeConfirmed: boolean
    readonly cleanupError?: string | undefined
  }

/** The latest connection test of one saved server. */
export type McpProbeState =
  | { readonly status: 'running' }
  | {
    readonly status: 'passed'
    readonly tools: number
    readonly truncated: boolean
    readonly serverInfo?: { readonly name: string; readonly version: string } | undefined
  }
  | { readonly status: 'failed'; readonly message: string }

/** The list the official `mcpManager` stream delivers. */
export type McpRuntimeList = readonly McpManagedServerView[]

/**
 * Why the host cannot enforce the workspace layer in sessions.
 *
 * `not-loaded` is the initial state before the host has inspected its
 * services; the rest name the missing seam. A composition without the tools
 * service or a working-directory service cannot truthfully apply a workspace
 * override to model-visible tools, and the panel disables the layer instead of
 * offering a switch that would do nothing.
 */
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
  /**
   * Call blocking works, but per-Agent visibility masks cannot enumerate the
   * MCP tools (for example a PTC-only root exposing only `run_code`).
   */
  readonly visibilityDegraded?: boolean | undefined
}

/** Feedback about a mount reconciliation driven by an external official switch change. */
export type McpMountNotice = 'official-toggle-adopted' | 'official-toggle-reverted'

/** The transient mount-reconciliation state of one server. */
export interface McpMountStatus {
  readonly mountPending?: boolean
  readonly mountError?: string
  readonly mountNotice?: McpMountNotice
}

/**
 * The Host's visibility state of one MCP server.
 *
 * The logical global switch is separate from the official row's mount bit:
 * the official row is kept enabled whenever the server must be mounted, which
 * includes a logically disabled server that some workspace enables.
 */
export interface McpServerVisibilityState {
  readonly name: string
  /** The logical global switch owned by this plugin. */
  readonly globalEnabled: boolean
  /** Whether the official row must be mounted right now. */
  readonly mountDesired: boolean
  /** Non-paused workspaces whose override is `enabled`. */
  readonly enabledWorkspaces: readonly string[]
  /** Known workspaces where the server's tools are visible under the current layers. */
  readonly visibleWorkspaces: readonly string[]
  /** The official row is being switched right now. */
  readonly mountPending?: boolean | undefined
  /** Why the last official mount switch failed, when it did. */
  readonly mountError?: string | undefined
  /** What the Host did after an external official-switch change. */
  readonly mountNotice?: McpMountNotice | undefined
}

/**
 * The host's view of the workspace layer for one workspace.
 *
 * This is the browser's only source for MCP overrides: the server rows and
 * their global state still arrive from the official Connectors stream, while
 * the overrides below come from this plugin's own route.
 */
export interface McpOverridesPayload {
  /** The workspace these overrides belong to, as resolved by the host. */
  readonly workspace: string
  /** The `mcp:<serverName>` records of this workspace, keyed by server name. */
  readonly overrides: Readonly<Record<string, Exclude<OverrideValue, 'default'>>>
  /** Whether a retired configuration is waiting for a restore answer. */
  readonly paused: boolean
  readonly restorable: RestorableInfo | null
  readonly enforcement: McpEnforcementStatus
  /** Per-server logical global state and mount need, keyed by server name. */
  readonly states: Readonly<Record<string, McpServerVisibilityState>>
  /** Overrides in this workspace for servers that no longer exist officially. */
  readonly orphans: readonly string[]
}

/** The outcome of writing or clearing one MCP workspace override. */
export interface McpSetOverrideResult {
  readonly ok: true
  readonly name: string
  readonly override: OverrideValue
  readonly workspace: string
}

/** The outcome of pruning `mcp:` overrides for servers that no longer exist. */
export interface McpPruneOverridesResult {
  readonly removed: number
}

/** The outcome of setting one server's logical global switch. */
export interface McpSetGlobalResult {
  readonly ok: true
  readonly name: string
  readonly globalEnabled: boolean
  readonly mountDesired: boolean
}
