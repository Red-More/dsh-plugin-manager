/**
 * Rules both halves must agree on for the agent module.
 *
 * Kept apart from the skill and MCP constants so the three modules can evolve
 * without reading each other's files: an agent card is a markdown role file,
 * not a skill or an MCP server, and its grammar and limits have their own home.
 *
 * @module dsh-plugin-manager/shared/agent-constants
 */

/** A kebab-case agent card identity, the same grammar skills use. */
export const AGENT_NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/** True when `value` is a legal agent card name. */
export function isAgentName(value: unknown): value is string {
  return typeof value === 'string' && AGENT_NAME_RE.test(value)
}

/** The instruction file name inside a bundle-style agent directory. */
export const AGENT_FILE = 'AGENT.md'

/** Maximum prompt-body bytes an agent editor may submit. */
export const AGENT_BODY_MAX = 64 * 1024

/** Default ceiling on the model-facing agent catalog, in characters. */
export const AGENTS_PROMPT_MAX_CHARS = 4000

/**
 * Maximum characters of a card description that reach the model.
 *
 * The catalog is a fixed cost paid on every request, so one runaway description
 * must not crowd out the other cards. The panel still shows the full text.
 */
export const AGENT_ROUTING_DESCRIPTION_MAX = 160

/** The name the delegation tool registers under. */
export const DELEGATE_TOOL_NAME = 'delegate_agent'
