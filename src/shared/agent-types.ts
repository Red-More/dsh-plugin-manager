/**
 * Types shared by the Host half, the browser half and the tests for the agent
 * module.
 *
 * A card carries routing metadata only. Its prompt body is deliberately absent
 * from every list shape: the body must not cross the route boundary into the
 * panel's catalog, and it must never reach the main model's context.
 *
 * @module dsh-plugin-manager/shared/agent-types
 */

/**
 * Where one agent card came from.
 *
 * Ordered by `AGENT_SOURCE_RANK`, which is also the duplicate-name precedence:
 * a workspace card beats a global one, and the user's own DSH convention beats
 * a compatibility layer for another tool.
 */
export type AgentSource =
  | 'workspace-dsh'
  | 'workspace-agents'
  | 'workspace-claude'
  | 'custom'
  | 'global-dsh'
  | 'global-agents'
  | 'global-claude'

/** Precedence: a lower rank wins a duplicate name. Mirrors `SOURCE_RANK`. */
export const AGENT_SOURCE_RANK: Readonly<Record<AgentSource, number>> = {
  'workspace-dsh': 100,
  'workspace-agents': 200,
  'workspace-claude': 220,
  custom: 300,
  'global-dsh': 400,
  'global-agents': 500,
  'global-claude': 520,
}

/** Which bucket a source belongs to. */
export type AgentCategory = 'workspace' | 'global'

/** Which bucket each agent source belongs to. */
export const AGENT_SOURCE_CATEGORY: Readonly<Record<AgentSource, AgentCategory>> = {
  'workspace-dsh': 'workspace',
  'workspace-agents': 'workspace',
  'workspace-claude': 'workspace',
  custom: 'global',
  'global-dsh': 'global',
  'global-agents': 'global',
  'global-claude': 'global',
}

/** True when a value names a known agent source. */
export function isAgentSource(value: unknown): value is AgentSource {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(AGENT_SOURCE_RANK, value)
}

/**
 * A model route a card recommends.
 *
 * `provider` and `model` always travel together: `SubagentManager` validates the
 * pair through the live LLM adapter before creating a child, and a model alone
 * would be resolved against whichever provider the parent happened to use.
 */
export interface AgentModelRoute {
  readonly provider: string
  readonly model: string
}

/**
 * One agent card's metadata.
 *
 * Deliberately carries **no body**: this is the shape the model-facing catalog
 * and the list route hand around, and a body must never reach either.
 */
export interface AgentCard {
  readonly name: string
  /** When to use this role. The only prose the model sees — write it well. */
  readonly description: string
  /** Extra routing hint appended to the description in the catalog. */
  readonly whenToUse: string | null
  /** Recommended route, or null to follow the delegating agent. */
  readonly model: AgentModelRoute | null
  /** `tools:` — recorded only; nothing enforces or filters with it. */
  readonly tools: readonly string[]
  /** `disallowedTools:` — recorded only, and labelled "not enforced" in the UI. */
  readonly disallowedTools: readonly string[]
  /** `mcpServers:` — recorded only. */
  readonly mcpServers: readonly string[]
  /** Team cards only: member card names. Never their bodies. */
  readonly members: readonly string[]
  /** A team card coordinates members instead of doing the work itself. */
  readonly team: boolean
  /** Listed in the panel but absent from the catalog and undelegatable. */
  readonly disabled: boolean
  /**
   * The global layer: whether the card's own frontmatter allows it to be used.
   *
   * Mirrors the skill and MCP rows: the global switch is derived from the
   * card file (`disabled: true` turns it off), and the workspace layer is an
   * override recorded against one workspace in the shared override store.
   */
  readonly globalEnabled: boolean
  /** The workspace layer for the workspace being viewed. */
  readonly override: import('./types.js').OverrideValue
  /** What the model actually gets in this workspace. */
  readonly effectiveEnabled: boolean
  /** The workspace's configuration is paused awaiting a restore decision. */
  readonly paused?: boolean

  readonly path: string
  readonly dir: string | null
  readonly source: AgentSource
  readonly category: AgentCategory
  readonly rank: number
  readonly workspaceRoot: string | null
  /** The source that won this name; null when this row is the winner. */
  readonly shadowedBy: string | null
  /** The card file can be rewritten (a plain file in our own or the global home). */
  readonly bodyWritable: boolean
  /** Body size in bytes, for the panel's token estimate. */
  readonly bodyBytes: number
}

/** A card plus its prompt body, for preview and editing only. */
export interface AgentDetail extends AgentCard {
  readonly body: string
}

/** `GET /agents` response. */
export interface AgentsPayload {
  readonly workspace: string
  readonly cards: readonly AgentCard[]
  readonly warnings: readonly string[]
  /** Cards hidden behind a same-named winner, for the panel's notice. */
  readonly shadowedCount: number
  /** The same pending restore question the skills and MCP tabs show. */
  readonly restorable?: import('./types.js').RestorableInfo | null
  /** False when the composition has no subagent service, so delegation is off. */
  readonly delegationReady: boolean
  /**
   * Why delegation is off, when it is.
   *
   * "No subagents service" and "the tool failed to register" need different
   * fixes, and neither is visible from the browser otherwise.
   */
  readonly delegationNotes?: readonly string[]
}

/** `POST /agent-save` request body, as the panel sends it. */
export interface AgentSaveBody {
  readonly workspace?: string
  readonly name?: string
  readonly scope?: 'workspace' | 'global'
  readonly description?: string
  readonly whenToUse?: string
  readonly model?: string
  readonly team?: boolean
  readonly members?: string
  readonly body?: string
  /** The card file being edited; absent when creating a new card. */
  readonly existingPath?: string
}
