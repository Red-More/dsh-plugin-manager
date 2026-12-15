/**
 * Rules both halves must agree on for the MCP module.
 *
 * Everything the harness itself constrains is copied here rather than guessed:
 * the `serverName` grammar is the one `dsh-mcp-client` enforces, so a name the
 * form accepts is a name the runtime will accept.
 *
 * @module dsh-plugin-manager/shared/mcp-constants
 */

import type { McpTransport } from './mcp-types.js'

/**
 * A legal `serverName`.
 *
 * The harness pattern is `[A-Za-z0-9_-]{1,32}`. It is deliberately wider than the
 * skill grammar: a server name is a tool namespace, not a file name, and the
 * harness normalizes anything outside this set when it builds `mcp__<n>__<t>`.
 */
export const MCP_NAME_RE = /^[A-Za-z0-9_-]{1,32}$/

/** The longest `serverName` the harness accepts. */
export const MCP_NAME_MAX = 32

/** Every transport, in display order. */
export const MCP_TRANSPORTS: readonly McpTransport[] = ['stdio', 'streamable-http']

/** True when a value is a legal server name. */
export function isMcpName(value: unknown): value is string {
  return typeof value === 'string' && MCP_NAME_RE.test(value)
}

/**
 * The prefix a workspace override uses for a server.
 *
 * Overrides share one store with the skill module, so a server override has to be
 * unable to collide with a skill name. A skill name is kebab-case and therefore
 * never contains a colon, which makes `mcp:<name>` unambiguous. `resolve.ts` and
 * the catalog both build keys through {@link mcpOverrideKey} so the format has
 * exactly one definition.
 */
export const MCP_OVERRIDE_PREFIX = 'mcp:'

/** The override record name for one server. */
export function mcpOverrideKey(name: string): string {
  return `${MCP_OVERRIDE_PREFIX}${name}`
}

/** True when an override record name belongs to this module. */
export function isMcpOverrideKey(value: string): boolean {
  return value.startsWith(MCP_OVERRIDE_PREFIX)
}

/** The server name an override record refers to. */
export function mcpNameFromOverrideKey(value: string): string {
  return value.startsWith(MCP_OVERRIDE_PREFIX) ? value.slice(MCP_OVERRIDE_PREFIX.length) : value
}

/**
 * The credential reference name derived from a key/value row's key or a token name.
 *
 * The harness template grammar is `${credential:REF}` with REF matching
 * `[A-Za-z_][A-Za-z0-9_]*` (the same POSIX-identifier grammar the credentials
 * store uses for its refs), so a header name such as `x-api-key` or a name that
 * starts with a digit is not a legal reference name. Characters outside the
 * grammar become `_`, and a leading digit is prefixed with `MCP_`. This mirrors
 * what the official connectors do. Two different keys can normalize to the same
 * reference name, and credentials must be stored under the normalized name.
 *
 * @param key - the row key or token credential name.
 * @returns a reference name matching the harness grammar.
 */
export function credentialRefOf(key: string): string {
  let ref = key.replace(/[^A-Za-z0-9_]/g, '_')
  if (!/^[A-Za-z_]/.test(ref)) ref = `MCP_${ref}`
  return ref
}

/** File name of the durable MCP document, beside `overrides.json`. */
export const MCP_FILE_NAME = 'mcp.json'

/** Version of the on-disk MCP document. */
export const MCP_FORMAT_VERSION = 1

/** Documents larger than this are refused rather than parsed. */
export const MCP_FILE_MAX = 1024 * 1024

/** JSON body ceiling for a save call; a definition is small. */
export const MCP_BODY_MAX = 128 * 1024

/** Longest description the panel renders. */
export const MCP_DESCRIPTION_MAX = 400

/** Limits for a probe: how long it may take and how much it may report. */
export const MCP_PROBE_LIMITS = {
  /** Whole-probe budget in milliseconds. */
  timeoutMs: 20_000,
  /** Tool-list pages to read. */
  maxPages: 10,
  /** Tool names to report. */
  maxToolNames: 200,
} as const

/** Defaults a new definition starts from. */
export const MCP_DEFAULT_TOOL_LOADING = 'eager' as const

/**
 * The provider label the panel shows for a runtime-backed server.
 *
 * A custom MCP server is not provider-backed in the skill sense, but the row
 * needs a stable source label; the panel renders it as a tag.
 */
export const MCP_SOURCE_LABEL = 'mcp'

/**
 * How many environment variable names the form suggests.
 *
 * Only used for the placeholder; the form itself accepts any number of rows.
 */
export const MCP_ENV_EXAMPLES: readonly string[] = ['API_KEY', 'BASE_URL', 'LOG_LEVEL']

/** The tool-name prefix one server owns. */
export function mcpToolPrefix(name: string): string {
  return `mcp__${name}__`
}
